import { pool } from '../src/db/pool.js';
import { stockFixture } from './repo.js';

export async function storeFixture(stocks) {
  await stockFixture(stocks, 'STORE');
  await pool.query("UPDATE locations SET type = 'STORE' WHERE code = 'STORE'");
}
export async function posState() {
  return (await pool.query(`SELECT (SELECT count(*)::int FROM pos_transactions) AS transactions,
    (SELECT count(*)::int FROM unit_status_history WHERE to_status = 'SOLD') AS sales,
    (SELECT count(*)::int FROM inventory_movements WHERE reason = 'POS_DISCREPANCY') AS discrepancies`)).rows[0];
}
export async function movements() {
  return (await pool.query("SELECT from_bucket, to_bucket, qty, reason FROM inventory_movements WHERE ref_type = 'POS' ORDER BY id")).rows;
}

export async function removeEmptyInventory() {
  await pool.query('DELETE FROM inventory WHERE available = 0 AND reserved = 0 AND quarantine = 0');
}
