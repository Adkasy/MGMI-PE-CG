import { pool } from '../src/db/pool.js';

export async function distributorFixture() {
  return (await pool.query(`INSERT INTO distributors (name, region) VALUES ('Surabaya Jaya', 'SURABAYA') RETURNING id`)).rows[0].id;
}

export async function unitsForBatch(id) {
  return (await pool.query(`SELECT u.serial, u.carton_id AS "cartonId", u.status, u.location_code AS "locationCode",
    c.code AS "cartonCode", p.code AS "palletCode" FROM units u JOIN cartons c ON c.id = u.carton_id
    JOIN pallets p ON p.id = c.pallet_id WHERE u.batch_id = $1 ORDER BY p.code, c.code, u.serial`, [id])).rows;
}

export async function scanRows() {
  return (await pool.query(`SELECT unit_id AS "unitId", serial_input AS "serialInput", result, region,
    location_source AS "locationSource", metadata FROM scan_events ORDER BY id`)).rows;
}

export async function ageScans(minutes) {
  await pool.query(`UPDATE scan_events SET scanned_at = clock_timestamp() - $1 * interval '1 minute'`, [minutes]);
}

export async function batchCounts() {
  return (await pool.query(`SELECT (SELECT count(*)::int FROM batches) AS batches,
    (SELECT count(*)::int FROM units) AS units, (SELECT count(*)::int FROM cartons) AS cartons,
    (SELECT count(*)::int FROM pallets) AS pallets, (SELECT count(*)::int FROM unit_status_history) AS history`)).rows[0];
}

export async function locationFixture() {
  await pool.query(`INSERT INTO locations (code, name, type, region) VALUES ('NEW_WH', 'New warehouse', 'WAREHOUSE', 'JAKARTA')`);
}

export async function unitMetadata(serial) {
  return (await pool.query(`SELECT sold_at AS "soldAt", sold_channel AS "soldChannel", verified_at AS "verifiedAt",
    verified_device_id AS "verifiedDeviceId" FROM units WHERE serial = $1`, [serial])).rows[0];
}

export async function seedSnapshot() {
  return (await pool.query(`SELECT
    (SELECT count(*)::int FROM distributors) AS distributors,
    (SELECT count(*)::int FROM scan_events) AS scans,
    (SELECT count(*)::int FROM inventory_movements) AS movements,
    (SELECT count(*)::int FROM unit_status_history) AS history`)).rows[0];
}
