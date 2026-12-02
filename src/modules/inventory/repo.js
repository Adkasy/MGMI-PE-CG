const orderColumns = `id, channel, external_order_id AS "externalOrderId",
  location_code AS "locationCode", status, status_reason AS "statusReason",
  reserve_expires_at AS "reserveExpiresAt", refund_required AS "refundRequired",
  total_amount AS "totalAmount", created_at AS "createdAt", updated_at AS "updatedAt"`;
const paymentColumns = `id, order_id AS "orderId", payment_ref AS "paymentRef",
  amount, status, created_at AS "createdAt"`;

export async function getOrder(client, id, lock = false) {
  const query = lock
    ? `SELECT ${orderColumns} FROM orders WHERE id = $1 FOR UPDATE`
    : `SELECT ${orderColumns} FROM orders WHERE id = $1`;
  return (await client.query(query, [id])).rows[0];
}

export async function getOrderItems(client, id) {
  return (await client.query(`SELECT sku, qty, unit_price_idr AS "unitPriceIdr"
    FROM order_items WHERE order_id = $1 ORDER BY sku`, [id])).rows;
}

export async function getPayments(client, id) {
  return (await client.query(`SELECT ${paymentColumns} FROM payments
    WHERE order_id = $1 ORDER BY created_at, id`, [id])).rows;
}

export async function insertOrder(client, order, key, ttl) {
  return (await client.query(`
    -- ATOMIC: Both UNIQUE keys serialize duplicate requests before any stock is reserved.
    INSERT INTO orders (idempotency_key, channel, external_order_id, location_code, status, reserve_expires_at)
    VALUES ($1, $2, $3, $4, $5, CASE WHEN $5 = 'PENDING_PAYMENT' THEN now() + $6 * interval '1 minute' END)
    ON CONFLICT DO NOTHING RETURNING id`, [key ?? null, order.channel, order.externalOrderId ?? null,
    order.locationCode, order.channel === 'D2C' ? 'PENDING_PAYMENT' : 'PAID', ttl])).rows[0];
}

export async function findReplay(client, order, key) {
  return (await client.query(`SELECT id FROM orders WHERE idempotency_key = $1
    OR (channel = $2 AND external_order_id = $3) ORDER BY id`,
  [key ?? null, order.channel, order.externalOrderId ?? null])).rows;
}

export async function locationExists(client, code) {
  return (await client.query('SELECT code FROM locations WHERE code = $1', [code])).rowCount === 1;
}

export async function getProducts(client, skus) {
  return (await client.query(`SELECT sku, price_idr AS "priceIdr" FROM products
    WHERE sku = ANY($1::text[]) ORDER BY sku`, [skus])).rows;
}

export async function insertOrderItem(client, id, item, price) {
  await client.query(`INSERT INTO order_items (order_id, sku, qty, unit_price_idr)
    VALUES ($1, $2, $3, $4)`, [id, item.sku, item.qty, price]);
}

export async function setOrderTotal(client, id, total) {
  await client.query('UPDATE orders SET total_amount = $2 WHERE id = $1', [id, total]);
}

// Fixed statements keep bucket names out of user-controlled SQL.
const stockStatements = {
  RESERVE: `UPDATE inventory SET available = available - $3, reserved = reserved + $3, updated_at = now()
    WHERE sku = $1 AND location_code = $2 AND available >= $3`,
  RELEASE: `UPDATE inventory SET reserved = reserved - $3, available = available + $3, updated_at = now()
    WHERE sku = $1 AND location_code = $2 AND reserved >= $3`,
  FULFILL: `UPDATE inventory SET reserved = reserved - $3, updated_at = now()
    WHERE sku = $1 AND location_code = $2 AND reserved >= $3`,
  QUARANTINE: `UPDATE inventory SET available = available - $3, quarantine = quarantine + $3, updated_at = now()
    WHERE sku = $1 AND location_code = $2 AND available >= $3`,
  UNQUARANTINE: `UPDATE inventory SET quarantine = quarantine - $3, available = available + $3, updated_at = now()
    WHERE sku = $1 AND location_code = $2 AND quarantine >= $3`,
};
const buckets = {
  RESERVE: ['AVAILABLE', 'RESERVED'], RELEASE: ['RESERVED', 'AVAILABLE'],
  FULFILL: ['RESERVED', 'EXTERNAL'], QUARANTINE: ['AVAILABLE', 'QUARANTINE'],
  UNQUARANTINE: ['QUARANTINE', 'AVAILABLE'],
};

export async function moveStock(client, action, { sku, locationCode, qty, refType, refId }) {
  const statement = stockStatements[action];
  if (!statement) throw new Error('Unknown stock action.');
  const result = await client.query(`-- ATOMIC: The source bucket guard is rechecked after concurrent writers commit.
    ${statement}`, [sku, locationCode, qty]);
  if (!result.rowCount) return false;
  await client.query(`INSERT INTO inventory_movements
    (sku, location_code, from_bucket, to_bucket, qty, reason, ref_type, ref_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
  [sku, locationCode, ...buckets[action], qty, action, refType ?? null, refId ?? null]);
  return true;
}

export async function lockInventory(client, items) {
  const unique = new Map(items.map((item) => [JSON.stringify([item.sku, item.locationCode]), item]));
  // Use the database's collation for a consistent order, including non-ASCII SKU/location codes.
  const sorted = await client.query(`SELECT sku, location_code AS "locationCode"
    FROM unnest($1::text[], $2::text[]) AS keys(sku, location_code) ORDER BY sku, location_code`,
  [[...unique.values()].map((i) => i.sku), [...unique.values()].map((i) => i.locationCode)]);
  for (const item of sorted.rows) {
    await client.query(`SELECT sku FROM inventory WHERE sku = $1 AND location_code = $2 FOR UPDATE`,
      [item.sku, item.locationCode]);
  }
}

export async function lockExpiredOrders(client, skus = null, locationCode = null) {
  const locking = skus === null ? 'LIMIT 100 FOR UPDATE SKIP LOCKED' : 'FOR UPDATE';
  const result = await client.query(`
    -- ATOMIC: Lock orders before stock; lazy expiry waits, while job workers skip claimed rows.
    SELECT ${orderColumns} FROM orders WHERE status = 'PENDING_PAYMENT' AND reserve_expires_at <= now()
      AND ($1::text[] IS NULL OR (location_code = $2 AND EXISTS
        (SELECT 1 FROM order_items WHERE order_id = orders.id AND sku = ANY($1::text[]))))
    ORDER BY id ${locking}`, [skus, locationCode]);
  return result.rows;
}

export async function expireOrder(client, id) {
  return (await client.query(`
    -- ATOMIC: Only a still-pending, expired reservation can release its stock.
    UPDATE orders SET status = 'EXPIRED', reserve_expires_at = NULL, updated_at = now()
    WHERE id = $1 AND status = 'PENDING_PAYMENT' AND reserve_expires_at <= now() RETURNING id`, [id])).rowCount === 1;
}

export async function changeOrderStatus(client, id, from, to, refundRequired = false) {
  return (await client.query(`
    -- ATOMIC: CAS prevents two lifecycle actions from releasing or consuming the same reservation.
    UPDATE orders SET status = $3, reserve_expires_at = NULL,
      refund_required = refund_required OR $4, updated_at = now()
    WHERE id = $1 AND status = ANY($2::text[]) RETURNING id`, [id, from, to, refundRequired])).rowCount === 1;
}

export async function captureOrder(client, id) {
  return (await client.query(`
    -- ATOMIC: Payment may capture only an unexpired pending reservation.
    UPDATE orders SET status = 'PAID', reserve_expires_at = NULL, updated_at = now()
    WHERE id = $1 AND status = 'PENDING_PAYMENT' AND reserve_expires_at > now() RETURNING id`, [id])).rowCount === 1;
}

export async function insertPayment(client, id, payment) {
  return (await client.query(`
    -- ATOMIC: A payment reference is claimed in the database before its business effect is applied.
    INSERT INTO payments (order_id, payment_ref, amount, status) VALUES ($1, $2, $3, 'REFUND_REQUIRED')
    ON CONFLICT (payment_ref) DO NOTHING RETURNING ${paymentColumns}`,
  [id, payment.paymentRef, payment.amount])).rows[0];
}

export async function getPayment(client, ref) {
  return (await client.query(`SELECT ${paymentColumns} FROM payments WHERE payment_ref = $1`, [ref])).rows[0];
}

export async function markPaymentCaptured(client, id) {
  return (await client.query(`UPDATE payments SET status = 'CAPTURED' WHERE id = $1
    RETURNING ${paymentColumns}`, [id])).rows[0];
}

export async function markRefundRequired(client, id) {
  await client.query('UPDATE orders SET refund_required = true, updated_at = now() WHERE id = $1', [id]);
}

export async function reservationSavepoint(client, action) {
  if (action === 'start') await client.query('SAVEPOINT reserve_items');
  else if (action === 'rollback') await client.query('ROLLBACK TO SAVEPOINT reserve_items');
  else if (action === 'release') await client.query('RELEASE SAVEPOINT reserve_items');
  else throw new Error('Unknown savepoint action.');
}

export async function getInventory(client, sku) {
  return (await client.query(`SELECT i.location_code AS "locationCode", i.available, i.reserved, i.quarantine,
    i.available AS atp, greatest(0, i.available - p.marketplace_safety_buffer) AS "marketplaceAtp"
    FROM inventory i JOIN products p ON p.sku = i.sku WHERE i.sku = $1 ORDER BY i.location_code`, [sku])).rows;
}
