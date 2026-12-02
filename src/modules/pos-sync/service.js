import { withTransaction } from '../../db/tx.js';
import { AppError, ValidationError } from '../../lib/errors.js';
import { validate } from '../../lib/validate.js';
import { canTransition } from '../serial/stateMachine.js';
import * as serialRepo from '../serial/repo.js';
import * as inventoryRepo from '../inventory/repo.js';
import * as repo from './repo.js';
import { transactionSchema } from './schemas.js';

async function tryFastSale(client, items, storeCode, id) {
  await repo.fastSavepoint(client, 'start');
  for (const item of items) {
    if (await repo.available(client, item.sku, storeCode) < item.qty
      || !await repo.sellAvailable(client, item.sku, storeCode, item.qty, id)) {
      // Rollback releases every inventory lock acquired after the savepoint before locking orders.
      await repo.fastSavepoint(client, 'rollback');
      await repo.fastSavepoint(client, 'release');
      return false;
    }
  }
  await repo.fastSavepoint(client, 'release');
  return true;
}

async function cancelVictim(client, victim, result) {
  const refundRequired = victim.status === 'PAID';
  const changed = await inventoryRepo.changeOrderStatus(client, victim.id, [victim.status], 'CANCELLED_STOCK_CONFLICT', refundRequired);
  if (!changed) throw new Error('Locked candidate changed unexpectedly.');
  // A cancelled multi-item order must release all its items to preserve I2.
  for (const item of victim.items) {
    if (!await inventoryRepo.moveStock(client, 'RELEASE', {
      ...item, locationCode: victim.locationCode, refType: 'ORDER', refId: victim.id,
    })) throw new Error('Reservation ledger is inconsistent.');
  }
  victim.cancelled = true;
  result.conflicts.push({ orderId: victim.id, previousStatus: victim.status,
    action: 'CANCELLED_STOCK_CONFLICT', refundRequired });
}

async function reconcileStock(client, items, storeCode, id, result) {
  const candidates = await repo.lockCandidates(client, items.map((i) => i.sku), storeCode);
  for (const candidate of candidates) candidate.items = await inventoryRepo.getOrderItems(client, candidate.id);
  const allItems = [...new Map([...items, ...candidates.flatMap((o) => o.items)].map((i) => [i.sku, i])).values()];
  for (const item of await repo.sortedItems(client, allItems)) {
    await repo.ensureInventory(client, item.sku, storeCode);
    await inventoryRepo.lockInventory(client, [{ sku: item.sku, locationCode: storeCode }]);
  }
  const currentIds = await repo.candidateIds(client, items.map((i) => i.sku), storeCode);
  if (currentIds.some((id) => !candidates.some((o) => o.id === id))) {
    // A reservation committed between discovery and inventory locking. Restart in order-lock order.
    const error = new Error('Reservation candidates changed; retry transaction.');
    error.code = '40001';
    throw error;
  }
  // Lock order is independent of business victim priority, so overlapping SKU sets cannot invert locks.
  candidates.sort((a, b) => Number(a.status === 'PAID') - Number(b.status === 'PAID')
    || b.createdAt - a.createdAt || a.id.localeCompare(b.id));
  for (const item of items) {
    let available = await repo.available(client, item.sku, storeCode);
    for (const victim of candidates) {
      if (available >= item.qty) break;
      if (victim.cancelled || !victim.items.some((i) => i.sku === item.sku)) continue;
      await cancelVictim(client, victim, result);
      available = await repo.available(client, item.sku, storeCode);
    }
    const deducted = Math.min(item.qty, available);
    const shortfall = item.qty - deducted;
    if (deducted && !await repo.sellAvailable(client, item.sku, storeCode, deducted, id,
      shortfall ? 'POS_DISCREPANCY' : 'POS_SALE')) throw new Error('Locked stock changed unexpectedly.');
    // A zero-stock shortage is evidence, not fabricated negative inventory. External -> external is net zero.
    if (shortfall) await repo.movement(client, item.sku, storeCode, shortfall, 'POS_DISCREPANCY', id, true);
    result.stockAdjustments.push({ sku: item.sku, requested: item.qty, deducted, shortfall });
  }
}

async function applySerials(client, items, txn, deviceId, result) {
  const serialItems = items.flatMap((i) => (i.serials ?? []).map((serial) => ({ serial, sku: i.sku })))
    .sort((a, b) => a.serial.localeCompare(b.serial));
  for (const item of serialItems) {
    const unit = await serialRepo.getUnit(client, item.serial, true);
    let code;
    if (!unit) code = 'UNKNOWN_SERIAL';
    else if (unit.sku !== item.sku) code = 'SKU_MISMATCH';
    else if (!canTransition(unit.status, 'SOLD', { ownChannel: true })) {
      code = ['SOLD', 'CONSUMER_VERIFIED'].includes(unit.status) ? 'ALREADY_SOLD' : 'INVALID_STATUS';
    } else if (!await repo.sellUnit(client, unit, txn.occurredAt, deviceId)) code = 'ALREADY_SOLD';
    if (code) result.serialIssues.push({ serial: item.serial, code });
  }
}

export function applyPhysicalSale(deviceId, storeCode, txn) {
  return withTransaction(async (client) => {
    // The insert needs a valid store FK before claiming a new transaction.
    if (!await repo.isStore(client, storeCode)) throw new ValidationError('storeCode must identify a store.');
    const claimed = await repo.claimTransaction(client, deviceId, storeCode, txn);
    if (!claimed) return { clientTxnId: txn.clientTxnId, status: 'DUPLICATE',
      result: await repo.originalResult(client, deviceId, txn.clientTxnId) };
    if ((await inventoryRepo.getProducts(client, txn.items.map((i) => i.sku))).length !== txn.items.length) {
      throw new ValidationError('Unknown product SKU.');
    }
    const items = await repo.sortedItems(client, txn.items);
    const result = { stockAdjustments: [], serialIssues: [], conflicts: [] };
    if (await tryFastSale(client, items, storeCode, claimed.id)) {
      result.stockAdjustments = items.map((i) => ({ sku: i.sku, requested: i.qty, deducted: i.qty, shortfall: 0 }));
    } else await reconcileStock(client, items, storeCode, claimed.id, result);
    await applySerials(client, items, txn, deviceId, result);
    await repo.saveResult(client, claimed.id, result);
    return { clientTxnId: txn.clientTxnId, status: 'ACCEPTED', ...result, result };
  });
}

export async function syncBatch({ deviceId, storeCode, transactions }) {
  const results = [];
  for (const raw of transactions) {
    try {
      const txn = validate(transactionSchema, raw);
      results.push(await applyPhysicalSale(deviceId, storeCode, txn));
    } catch (error) {
      if (!(error instanceof AppError)) console.error(error);
      results.push({ clientTxnId: raw?.clientTxnId ?? null, status: 'REJECTED', error: {
        code: error instanceof AppError ? error.code : 'INTERNAL_ERROR',
        message: error instanceof AppError ? error.message : 'Transaction could not be processed.',
        details: error instanceof AppError ? error.details : {},
      } });
    }
  }
  return { results };
}
