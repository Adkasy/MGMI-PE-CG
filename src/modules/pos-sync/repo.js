export async function isStore(client, code) {
  return (await client.query("SELECT code FROM locations WHERE code = $1 AND type = 'STORE'", [code])).rowCount === 1;
}

export async function claimTransaction(client, deviceId, storeCode, txn) {
  return (await client.query(`
    -- ATOMIC: UNIQUE makes competing inserts wait for the first complete transaction to commit.
    INSERT INTO pos_transactions (device_id, client_txn_id, store_code, occurred_at, total_amount, payment_method, payload)
    VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
    ON CONFLICT (device_id, client_txn_id) DO NOTHING RETURNING id`,
  [deviceId, txn.clientTxnId, storeCode, txn.occurredAt, txn.totalAmount, txn.paymentMethod ?? null, JSON.stringify(txn)])).rows[0];
}

export async function originalResult(client, deviceId, clientTxnId) {
  return (await client.query('SELECT result FROM pos_transactions WHERE device_id = $1 AND client_txn_id = $2',
    [deviceId, clientTxnId])).rows[0].result;
}

export async function saveResult(client, id, result) {
  await client.query('UPDATE pos_transactions SET result = $2::jsonb WHERE id = $1', [id, JSON.stringify(result)]);
}

export async function fastSavepoint(client, action) {
  if (action === 'start') await client.query('SAVEPOINT pos_fast');
  else if (action === 'rollback') await client.query('ROLLBACK TO SAVEPOINT pos_fast');
  else if (action === 'release') await client.query('RELEASE SAVEPOINT pos_fast');
  else throw new Error('Unknown savepoint action.');
}

export async function available(client, sku, storeCode) {
  return (await client.query('SELECT available FROM inventory WHERE sku = $1 AND location_code = $2', [sku, storeCode])).rows[0]?.available ?? 0;
}

export async function movement(client, sku, storeCode, qty, reason, id, discrepancy = false) {
  await client.query(`INSERT INTO inventory_movements (sku, location_code, from_bucket, to_bucket, qty, reason, ref_type, ref_id)
    VALUES ($1, $2, $3, 'EXTERNAL', $4, $5, 'POS', $6)`,
  [sku, storeCode, discrepancy ? 'EXTERNAL' : 'AVAILABLE', qty, reason, id]);
}

export async function sellAvailable(client, sku, storeCode, qty, id, reason = 'POS_SALE') {
  const changed = await client.query(`
    -- ATOMIC: The available guard is rechecked after concurrent writers, preventing negative stock.
    UPDATE inventory SET available = available - $3, updated_at = now()
    WHERE sku = $1 AND location_code = $2 AND available >= $3`, [sku, storeCode, qty]);
  if (!changed.rowCount) return false;
  await movement(client, sku, storeCode, qty, reason, id);
  return true;
}

export async function sortedItems(client, items) {
  const rows = (await client.query('SELECT sku FROM unnest($1::text[]) AS keys(sku) ORDER BY sku', [items.map((i) => i.sku)])).rows;
  return rows.map(({ sku }) => items.find((i) => i.sku === sku));
}

export async function lockCandidates(client, skus, storeCode) {
  return (await client.query(`
    -- ATOMIC: Lock all candidate orders in ID order before any inventory row, matching lazy expiry.
    SELECT o.id, o.status, o.created_at AS "createdAt", o.location_code AS "locationCode"
    FROM orders o WHERE o.location_code = $2 AND o.status IN ('PENDING_PAYMENT', 'PAID')
      AND EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND i.sku = ANY($1::text[]))
    ORDER BY o.id FOR UPDATE OF o`, [skus, storeCode])).rows;
}

export async function ensureInventory(client, sku, storeCode) {
  await client.query(`
    -- ATOMIC: Concurrent creators share the inventory primary key; no existing balance is overwritten.
    INSERT INTO inventory (sku, location_code) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [sku, storeCode]);
}

export async function candidateIds(client, skus, storeCode) {
  return (await client.query(`SELECT o.id FROM orders o WHERE o.location_code = $2
    AND o.status IN ('PENDING_PAYMENT', 'PAID') AND EXISTS
    (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND i.sku = ANY($1::text[]))`, [skus, storeCode])).rows.map((o) => o.id);
}

export async function sellUnit(client, unit, occurredAt, deviceId) {
  const changed = await client.query(`
    -- ATOMIC: Source-status CAS records a physical sale only once for this serial.
    UPDATE units SET status = 'SOLD', sold_at = $3, sold_channel = 'POS', updated_at = now()
    WHERE serial = $1 AND status = $2 RETURNING id`, [unit.serial, unit.status, occurredAt]);
  if (!changed.rowCount) return false;
  await client.query(`INSERT INTO unit_status_history (unit_id, from_status, to_status, actor, occurred_at)
    VALUES ($1, $2, 'SOLD', $3, $4)`, [unit.id, unit.status, `pos:${deviceId}`, occurredAt]);
  return true;
}
