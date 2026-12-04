import { randomUUID } from 'node:crypto';
import { withTransaction } from '../../db/tx.js';
import { config } from '../../config.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { generateSerial } from '../../lib/serial.js';
import { haversineKm, nearestRegion } from '../../lib/geo.js';
import { locationExists, lockInventory } from '../inventory/repo.js';
import { canTransition } from './stateMachine.js';
import * as repo from './repo.js';

function requireUnit(unit) {
  if (!unit) throw new NotFoundError('Unit not found.');
  return unit;
}

function invalidTransition(from, to) {
  return new ConflictError('INVALID_TRANSITION', 'The unit cannot make this transition.', { from, to });
}

async function changeUnit(client, unit, to, context) {
  if (!canTransition(unit.status, to, { ownChannel: context.actor.startsWith('pos:') })) {
    throw invalidTransition(unit.status, to);
  }
  if (!await repo.transitionUnit(client, unit, to, context)) {
    const latest = requireUnit(await repo.getUnit(client, unit.serial));
    throw invalidTransition(latest.status, to);
  }
}

export async function createBatch(input) {
  return withTransaction(async (client) => {
    if (!await repo.productExists(client, input.sku)) throw new NotFoundError('Product not found.');
    const batch = await repo.insertBatch(client, input);
    const cartonCount = Math.ceil(input.quantity / input.unitsPerCarton);
    const palletCount = Math.ceil(cartonCount / input.cartonsPerPallet);
    // UUID-derived packaging codes avoid collisions between user-supplied batch code prefixes.
    const pallets = Array.from({ length: palletCount }, () => {
      const id = randomUUID();
      return { id, code: `PAL-${id}` };
    });
    const cartons = Array.from({ length: cartonCount }, (_, i) => {
      const id = randomUUID();
      return { id, code: `CTN-${id}`, palletId: pallets[Math.floor(i / input.cartonsPerPallet)].id };
    });
    await repo.insertPackaging(client, batch.id, pallets, cartons);
    let pending = Array.from({ length: input.quantity }, (_, i) => ({ cartonId: cartons[Math.floor(i / input.unitsPerCarton)].id }));
    const serials = [];
    while (pending.length) {
      const candidates = new Set();
      for (const unit of pending) {
        do { unit.serial = generateSerial(); } while (candidates.has(unit.serial));
        candidates.add(unit.serial);
      }
      const inserted = new Set((await repo.insertUnits(client, batch.id, input.sku, pending)).map((u) => u.serial));
      serials.push(...inserted);
      pending = pending.filter((u) => !inserted.has(u.serial));
    }
    await repo.recordProduction(client, batch.id);
    return { id: batch.id, batchCode: input.batchCode, sku: input.sku, unitCount: input.quantity,
      cartonCount, palletCount, sampleSerials: serials.slice(0, 3), palletCodes: pallets.map((p) => p.code) };
  });
}

export async function receiveBatch(id, { locationCode }) {
  return withTransaction(async (client) => {
    const batch = await repo.getBatch(client, id);
    if (!batch) throw new NotFoundError('Batch not found.');
    if (!await locationExists(client, locationCode)) throw new NotFoundError('Location not found.');
    if (!await repo.receiveBatch(client, id, locationCode)) throw new ConflictError('ALREADY_RECEIVED', 'Batch was already received.');
    // Inventory must be locked before units, including when the row needs to be created.
    await repo.receiveStock(client, batch, locationCode);
    const units = await repo.getBatchUnits(client, id);
    for (const unit of units) {
      await changeUnit(client, unit, 'IN_WAREHOUSE', { actor: 'system', locationCode });
    }
    return { id, locationCode, receivedUnits: units.length };
  });
}

function palletStock(units) {
  const first = units[0];
  if (!first?.locationCode || units.some((u) => u.status !== 'IN_WAREHOUSE' ||
      u.locationCode !== first.locationCode || u.sku !== first.sku)) {
    throw new ConflictError('CONFLICT', 'All pallet units must be in one warehouse location and IN_WAREHOUSE.');
  }
  return { sku: first.sku, locationCode: first.locationCode };
}

export async function shipPallet(code, { distributorId }) {
  return withTransaction(async (client) => {
    const pallet = await repo.getPallet(client, code);
    if (!pallet) throw new NotFoundError('Pallet not found.');
    if (pallet.distributorId) throw new ConflictError('CONFLICT', 'Pallet was already shipped.');
    if (!await repo.distributorExists(client, distributorId)) throw new NotFoundError('Distributor not found.');
    const stock = palletStock(await repo.getPalletUnits(client, pallet.id));
    await lockInventory(client, [stock]);
    // Recheck only after inventory and then unit locks: the first read is not a stock guard.
    const units = await repo.getPalletUnits(client, pallet.id, true);
    const current = palletStock(units);
    if (current.sku !== stock.sku || current.locationCode !== stock.locationCode) {
      throw new ConflictError('CONFLICT', 'Pallet location changed.');
    }
    if (!await repo.shipStock(client, stock.sku, stock.locationCode, units.length, pallet.id)) {
      throw new ConflictError('INSUFFICIENT_STOCK', 'Insufficient available stock to ship this pallet.');
    }
    for (const unit of units) await changeUnit(client, unit, 'DISTRIBUTED', { actor: 'system' });
    if (!await repo.allocatePallet(client, pallet.id, distributorId)) throw new ConflictError();
    return { code, distributorId, shippedUnits: units.length };
  });
}

export async function transitionUnit(serial, input) {
  return withTransaction(async (client) => {
    const unit = requireUnit(await repo.getUnit(client, serial, true));
    await changeUnit(client, unit, input.to, input);
    return { serial, status: input.to };
  });
}

function anomalyReasons(input, context) {
  const reasons = [];
  if (input.lat !== undefined) {
    const impossible = context.geolocated.some((scan) => {
      const distance = haversineKm(input, scan);
      const hours = Math.max(config.ANOMALY_MIN_ELAPSED_MINUTES / 60, (context.now - scan.scannedAt) / 3600000);
      return distance >= config.ANOMALY_MIN_DISTANCE_KM && distance / hours >= config.ANOMALY_MAX_SPEED_KMH;
    });
    if (impossible) reasons.push('IMPOSSIBLE_TRAVEL');
  }
  const devices = new Set(context.scans.map((s) => s.deviceId).filter(Boolean));
  if (input.deviceId) devices.add(input.deviceId);
  if (devices.size >= config.ANOMALY_MAX_DEVICES_24H) reasons.push('DEVICE_SPREAD');
  return reasons;
}

async function claimUnit(client, unit, input, labels = {}) {
  const claimed = labels.claimed ?? 'AUTHENTIC';
  const alreadyClaimed = labels.alreadyClaimed ?? 'ALREADY_VERIFIED';
  if (unit.status === 'CONSUMER_VERIFIED') return alreadyClaimed;
  if (unit.status !== 'SOLD') return 'NOT_YET_SOLD';
  const changed = await repo.transitionUnit(client, unit, 'CONSUMER_VERIFIED', {
    actor: `consumer:${input.deviceId ?? 'anonymous'}`, deviceId: input.deviceId,
  });
  return changed ? claimed : alreadyClaimed;
}

async function prepareScan(client, input) {
  const unit = await repo.getUnit(client, input.serial, true);
  const context = unit ? await repo.scanContext(client, unit.id, config.ANOMALY_DEVICE_WINDOW_HOURS) : null;
  const reasons = unit ? anomalyReasons(input, context) : [];
  const region = input.region ?? (input.lat !== undefined ? nearestRegion(input.lat, input.lng) : null);
  const locationSource = input.locationSource ?? (input.region ? 'DECLARED' : input.lat !== undefined ? 'GPS' : null);
  return { unit, context, reasons, region, locationSource };
}

function scanResponse(input, prepared, result, extra = {}) {
  return { serial: input.serial, result, ...extra, reasons: prepared.reasons,
    ...(prepared.unit ? { product: { sku: prepared.unit.sku, name: prepared.unit.productName } } : {}) };
}

async function recordConsumerScan(client, input, prepared, result) {
  await repo.insertScan(client, { ...input, unitId: prepared.unit?.id, source: 'CONSUMER', result,
    reasons: prepared.reasons, region: prepared.region, locationSource: prepared.locationSource,
    now: prepared.context?.now });
}

export async function checkSerial(input) {
  return withTransaction(async (client) => {
    const prepared = await prepareScan(client, input);
    const result = !prepared.unit ? 'UNKNOWN' : prepared.reasons.length ? 'SUSPICIOUS' : 'REGISTERED';
    await recordConsumerScan(client, input, prepared, result);
    return scanResponse(input, prepared, result);
  });
}

export async function claimSerial(input) {
  return withTransaction(async (client) => {
    const prepared = await prepareScan(client, input);
    const result = !prepared.unit ? 'UNKNOWN' : prepared.reasons.length ? 'SUSPICIOUS' :
      await claimUnit(client, prepared.unit, input, { claimed: 'CLAIMED', alreadyClaimed: 'ALREADY_CLAIMED' });
    await recordConsumerScan(client, input, prepared, result);
    return scanResponse(input, prepared, result, { loyaltyEligible: result === 'CLAIMED' });
  });
}

export async function verifySerial(input) {
  return withTransaction(async (client) => {
    // Serialize scan evaluation as well as CAS, so concurrent devices cannot miss one another.
    const prepared = await prepareScan(client, input);
    const result = !prepared.unit ? 'UNKNOWN' : prepared.reasons.length ? 'SUSPICIOUS' : await claimUnit(client, prepared.unit, input);
    await recordConsumerScan(client, input, prepared, result);
    return scanResponse(input, prepared, result, { loyaltyEligible: result === 'AUTHENTIC' });
  });
}

export async function traceSerial(serial) {
  return withTransaction(async (client) => {
    requireUnit(await repo.getUnit(client, serial, true));
    return repo.traceUnit(client, serial);
  });
}

export async function testBuy(input) {
  return withTransaction(async (client) => {
    const unit = requireUnit(await repo.getUnit(client, input.serial, true));
    const trace = await repo.traceUnit(client, input.serial);
    const expectedRegion = trace.distributor?.region ?? null;
    const leakVerdict = !expectedRegion ? 'NOT_ALLOCATED' : expectedRegion === input.foundRegion ? 'NO_MISMATCH' : 'REGION_MISMATCH';
    const { marketplace, observedPriceIdr, listingUrl, note } = input;
    await repo.insertScan(client, { unitId: unit.id, serial: input.serial, source: 'TEST_BUY', result: leakVerdict,
      region: input.foundRegion, locationSource: 'DECLARED', metadata: { marketplace, observedPriceIdr, listingUrl, note } });
    return { ...await repo.traceUnit(client, input.serial), expectedRegion, foundRegion: input.foundRegion, leakVerdict };
  });
}
