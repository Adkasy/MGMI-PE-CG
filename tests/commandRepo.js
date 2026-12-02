import { pool } from '../src/db/pool.js';

export async function setBuckets(sku, locationCode, { available, reserved = 0, quarantine = 0, minStock = 0 }) {
  await pool.query(`UPDATE inventory SET available = $3, reserved = $4, quarantine = $5, min_stock = $6
    WHERE sku = $1 AND location_code = $2`, [sku, locationCode, available, reserved, quarantine, minStock]);
}

export async function movement({ sku = 'A', locationCode = 'CENTRAL_WH', qty = 14,
  reason = 'POS_SALE', from = 'AVAILABLE', to = 'EXTERNAL', ageDays = 1 } = {}) {
  await pool.query(`INSERT INTO inventory_movements
    (sku, location_code, qty, reason, from_bucket, to_bucket, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, now() - $7 * interval '1 day')`,
  [sku, locationCode, qty, reason, from, to, ageDays]);
}

export async function allocateFixture(palletCode, name, region = 'SURABAYA') {
  const { rows } = await pool.query('INSERT INTO distributors (name, region) VALUES ($1, $2) RETURNING id', [name, region]);
  await pool.query('UPDATE pallets SET distributor_id = $2 WHERE code = $1', [palletCode, rows[0].id]);
  return rows[0].id;
}

export async function scanFixture(serial, { source = 'CONSUMER', region = 'SURABAYA', result = 'NOT_YET_SOLD', metadata = {} } = {}) {
  await pool.query(`INSERT INTO scan_events (unit_id, serial_input, source, region, result, metadata)
    VALUES ((SELECT id FROM units WHERE serial = $1), $1, $2, $3, $4, $5::jsonb)`,
  [serial, source, region, result, JSON.stringify(metadata)]);
}
