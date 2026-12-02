import { pool } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { config } from '../../config.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import * as repo from './repo.js';

async function requireOrder(client, id) {
  const order = await repo.getOrder(client, id, true);
  if (!order) throw new NotFoundError('Order not found.');
  return order;
}

async function orderDetails(client, id) {
  const order = await repo.getOrder(client, id);
  return { ...order, items: await repo.getOrderItems(client, id), payments: await repo.getPayments(client, id) };
}

export function getOrder(id) {
  return withTransaction(async (client) => {
    await requireOrder(client, id);
    return orderDetails(client, id);
  });
}

async function moveOrderStock(client, order, items, action) {
  for (const item of items) {
    const moved = await repo.moveStock(client, action, {
      ...item, locationCode: order.locationCode, refType: 'ORDER', refId: order.id,
    });
    if (!moved) throw new ConflictError('INSUFFICIENT_STOCK', 'The stock bucket cannot cover this movement.', { sku: item.sku });
  }
}

export async function expireReservations(client, { skus = null, locationCode = null, additionalItems = [] } = {}) {
  const orders = await repo.lockExpiredOrders(client, skus, locationCode);
  const reservations = [];
  for (const order of orders) reservations.push({ order, items: await repo.getOrderItems(client, order.id) });
  // Include every SKU of multi-item expired orders, even if only one SKU triggered lazy expiry.
  await repo.lockInventory(client, [...additionalItems, ...reservations.flatMap(({ order, items }) =>
    items.map((item) => ({ ...item, locationCode: order.locationCode })))]);
  let expired = 0;
  for (const { order, items } of reservations) {
    if (await repo.expireOrder(client, order.id)) {
      await moveOrderStock(client, order, items, 'RELEASE');
      expired += 1;
    }
  }
  return expired;
}

export function expireReservationJob() {
  return withTransaction(async (client) => ({ expired: await expireReservations(client) }));
}

export function createOrder(input, key) {
  return withTransaction(async (client) => {
    if (!await repo.locationExists(client, input.locationCode)) throw new NotFoundError('Location not found.');
    const inserted = await repo.insertOrder(client, input, key, config.RESERVE_TTL_MINUTES);
    if (!inserted) {
      const replays = await repo.findReplay(client, input, key);
      if (replays.length !== 1) throw new ConflictError('CONFLICT', 'Idempotency keys refer to different orders.');
      await requireOrder(client, replays[0].id);
      return { status: 200, body: { ...await orderDetails(client, replays[0].id), idempotentReplay: true } };
    }
    const products = await repo.getProducts(client, input.items.map((item) => item.sku));
    if (products.length !== input.items.length) throw new NotFoundError('Product not found.');
    const items = products.map((product) => ({ ...input.items.find((item) => item.sku === product.sku), unitPriceIdr: product.priceIdr }));
    const total = items.reduce((sum, item) => sum + BigInt(item.qty) * BigInt(item.unitPriceIdr), 0n);
    if (total > 9223372036854775807n) throw new ValidationError('Order total exceeds bigint range.');
    for (const item of items) await repo.insertOrderItem(client, inserted.id, item, item.unitPriceIdr);
    await repo.setOrderTotal(client, inserted.id, total.toString());
    await expireReservations(client, {
      skus: items.map((item) => item.sku), locationCode: input.locationCode,
      additionalItems: items.map((item) => ({ ...item, locationCode: input.locationCode })),
    });
    await repo.reservationSavepoint(client, 'start');
    for (const item of items) {
      const moved = await repo.moveStock(client, 'RESERVE', {
        ...item, locationCode: input.locationCode, refType: 'ORDER', refId: inserted.id,
      });
      if (moved) continue;
      if (input.channel === 'D2C') {
        throw new ConflictError('OUT_OF_STOCK', 'Insufficient available stock.', { sku: item.sku, requested: item.qty });
      }
      // Preserve the marketplace order, but undo all partial reservations and their ledger rows.
      await repo.reservationSavepoint(client, 'rollback');
      await repo.changeOrderStatus(client, inserted.id, ['PAID'], 'OVERSOLD_REFUND_REQUIRED', true);
      break;
    }
    await repo.reservationSavepoint(client, 'release');
    return { status: 201, body: await orderDetails(client, inserted.id) };
  });
}

function paymentResult(payment, orderStatus) {
  if (payment.status === 'CAPTURED') return { status: 200, body: { payment, refundRequired: false } };
  const code = orderStatus === 'EXPIRED' ? 'RESERVATION_EXPIRED' : 'ORDER_NOT_PAYABLE';
  const error = new ConflictError(code, 'Payment requires a refund.', { refundRequired: true, payment });
  return { status: 409, body: { error: { code: error.code, message: error.message, details: error.details } } };
}

export function payOrder(id, input) {
  return withTransaction(async (client) => {
    const order = await requireOrder(client, id);
    if (input.amount !== order.totalAmount) throw new ValidationError('Payment amount must equal the order total.');
    const payment = await repo.insertPayment(client, id, input);
    if (!payment) {
      const original = await repo.getPayment(client, input.paymentRef);
      if (original.orderId !== id) throw new ConflictError('CONFLICT', 'Payment reference belongs to another order.');
      return paymentResult(original, order.status);
    }
    if (await repo.captureOrder(client, id)) {
      return paymentResult(await repo.markPaymentCaptured(client, payment.id), 'PAID');
    }
    const items = await repo.getOrderItems(client, id);
    if (await repo.expireOrder(client, id)) {
      await repo.lockInventory(client, items.map((item) => ({ ...item, locationCode: order.locationCode })));
      await moveOrderStock(client, order, items, 'RELEASE');
    }
    await repo.markRefundRequired(client, id);
    // Return the conflict as data so the refund payment and expiry COMMIT before the HTTP 409.
    return paymentResult(payment, (await repo.getOrder(client, id)).status);
  });
}

export function changeOrder(id, action) {
  return withTransaction(async (client) => {
    const order = await requireOrder(client, id);
    const from = action === 'cancel' ? ['PENDING_PAYMENT', 'PAID'] : ['PAID'];
    const to = action === 'cancel' ? 'CANCELLED' : 'FULFILLED';
    if (!await repo.changeOrderStatus(client, id, from, to, action === 'cancel' && order.status === 'PAID')) {
      throw new ConflictError('INVALID_TRANSITION', 'Order cannot perform this action.', { from: order.status, to });
    }
    const items = await repo.getOrderItems(client, id);
    await repo.lockInventory(client, items.map((item) => ({ ...item, locationCode: order.locationCode })));
    await moveOrderStock(client, order, items, action === 'cancel' ? 'RELEASE' : 'FULFILL');
    return orderDetails(client, id);
  });
}

export async function getInventory(sku) {
  if (!(await repo.getProducts(pool, [sku])).length) throw new NotFoundError('Product not found.');
  return { sku, locations: await repo.getInventory(pool, sku) };
}

export function quarantineStock(input, release = false) {
  return withTransaction(async (client) => {
    const moved = await repo.moveStock(client, release ? 'UNQUARANTINE' : 'QUARANTINE', {
      ...input, refType: 'MANUAL', refId: input.reason,
    });
    if (!moved) throw new ConflictError('INSUFFICIENT_STOCK', 'Insufficient stock in the source bucket.');
    return { sku: input.sku, locations: await repo.getInventory(client, input.sku) };
  });
}
