import { pool } from '../src/db/pool.js';
import { withTransaction } from '../src/db/tx.js';

export async function stockFixture(stocks = { A: 1 }, locationCode = 'CENTRAL_WH', price = '100', safetyBuffer = 2) {
  await withTransaction(async (client) => {
    await client.query(`INSERT INTO locations (code, name, type, region) VALUES ($1, $1, 'WAREHOUSE', 'JAKARTA')
      ON CONFLICT DO NOTHING`, [locationCode]);
    for (const [sku, qty] of Object.entries(stocks)) {
      await client.query(`INSERT INTO products (sku, name, price_idr, marketplace_safety_buffer)
        VALUES ($1, $1, $2, $3) ON CONFLICT DO NOTHING`, [sku, price, safetyBuffer]);
      await client.query('INSERT INTO inventory (sku, location_code, available) VALUES ($1, $2, $3)', [sku, locationCode, qty]);
      if (qty) await client.query(`INSERT INTO inventory_movements
        (sku, location_code, from_bucket, to_bucket, qty, reason)
        VALUES ($1, $2, 'EXTERNAL', 'AVAILABLE', $3, 'RECEIVE')`, [sku, locationCode, qty]);
    }
  });
}

export async function expireFixture(id) {
  await pool.query("UPDATE orders SET reserve_expires_at = now() - interval '1 minute' WHERE id = $1", [id]);
}

export async function expireAllFixtures() {
  await pool.query("UPDATE orders SET reserve_expires_at = now() - interval '1 minute' WHERE status = 'PENDING_PAYMENT'");
}

export async function counts() {
  return (await pool.query(`SELECT (SELECT count(*)::int FROM orders) AS orders,
    (SELECT count(*)::int FROM payments) AS payments,
    (SELECT count(*)::int FROM inventory_movements WHERE reason = 'RESERVE') AS reservations`)).rows[0];
}

export async function inventoryDiscrepancies() {
  return (await pool.query(`WITH active AS (
      SELECT oi.sku, o.location_code, sum(oi.qty) AS qty FROM orders o
      JOIN order_items oi ON oi.order_id = o.id WHERE o.status IN ('PENDING_PAYMENT', 'PAID')
      GROUP BY oi.sku, o.location_code
    ), ledger AS (
      SELECT sku, location_code,
        sum(CASE WHEN to_bucket = 'AVAILABLE' THEN qty ELSE 0 END
          - CASE WHEN from_bucket = 'AVAILABLE' THEN qty ELSE 0 END) AS available,
        sum(CASE WHEN to_bucket = 'RESERVED' THEN qty ELSE 0 END
          - CASE WHEN from_bucket = 'RESERVED' THEN qty ELSE 0 END) AS reserved,
        sum(CASE WHEN to_bucket = 'QUARANTINE' THEN qty ELSE 0 END
          - CASE WHEN from_bucket = 'QUARANTINE' THEN qty ELSE 0 END) AS quarantine
      FROM inventory_movements GROUP BY sku, location_code
    ), keys AS (
      SELECT sku, location_code FROM inventory UNION SELECT sku, location_code FROM active
      UNION SELECT sku, location_code FROM ledger
    ) SELECT k.*, i.available, i.reserved, i.quarantine, a.qty AS expected_reserved,
      l.available AS ledger_available, l.reserved AS ledger_reserved, l.quarantine AS ledger_quarantine
    FROM keys k LEFT JOIN inventory i USING (sku, location_code)
    LEFT JOIN active a USING (sku, location_code) LEFT JOIN ledger l USING (sku, location_code)
    WHERE i.sku IS NULL OR i.available < 0 OR i.reserved < 0 OR i.quarantine < 0
      OR i.reserved <> coalesce(a.qty, 0) OR i.available <> coalesce(l.available, 0)
      OR i.reserved <> coalesce(l.reserved, 0) OR i.quarantine <> coalesce(l.quarantine, 0)`)).rows;
}
