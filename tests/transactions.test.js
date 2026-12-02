import { expect, test } from 'vitest';
import { pool } from '../src/db/pool.js';
import { withTransaction } from '../src/db/tx.js';

test('transaction commits successful work', async () => {
  const result = await withTransaction(async (client) => {
    await client.query('INSERT INTO products (sku, name, price_idr) VALUES ($1, $2, $3)', ['COMMIT', 'Commit', 100]);
    return 'committed';
  });
  expect(result).toBe('committed');
  expect((await pool.query('SELECT sku FROM products')).rows).toEqual([{ sku: 'COMMIT' }]);
});

test('transaction rolls back and does not retry non-retryable errors', async () => {
  let attempts = 0;
  await expect(withTransaction(async (client) => {
    attempts += 1;
    await client.query('INSERT INTO products (sku, name, price_idr) VALUES ($1, $2, $3)', ['ROLLBACK', 'Rollback', 100]);
    await client.query('INSERT INTO products (sku, name, price_idr) VALUES ($1, $2, $3)', ['ROLLBACK', 'Duplicate', 100]);
  })).rejects.toMatchObject({ code: '23505' });
  expect(attempts).toBe(1);
  expect((await pool.query('SELECT sku FROM products')).rowCount).toBe(0);
});

// PostgreSQL raises real SQLSTATE errors; pg and the database are never mocked.
for (const code of ['40001', '40P01']) {
  test(`transaction retries the whole callback after PostgreSQL ${code}`, async () => {
    let attempts = 0;
    await withTransaction(async (client) => {
      attempts += 1;
      await client.query('INSERT INTO products (sku, name, price_idr) VALUES ($1, $2, $3)', ['RETRY', 'Retry', 100]);
      if (attempts < 3) {
        if (code === '40001') await client.query("DO $$ BEGIN RAISE EXCEPTION 'Retry test' USING ERRCODE = '40001'; END $$");
        else await client.query("DO $$ BEGIN RAISE EXCEPTION 'Retry test' USING ERRCODE = '40P01'; END $$");
      }
    });
    expect(attempts).toBe(3);
    expect((await pool.query('SELECT sku FROM products')).rowCount).toBe(1);
  });

  test(`transaction stops after three retries for PostgreSQL ${code}`, async () => {
    let attempts = 0;
    await expect(withTransaction(async (client) => {
      attempts += 1;
      if (code === '40001') await client.query("DO $$ BEGIN RAISE EXCEPTION 'Retry limit' USING ERRCODE = '40001'; END $$");
      else await client.query("DO $$ BEGIN RAISE EXCEPTION 'Retry limit' USING ERRCODE = '40P01'; END $$");
    })).rejects.toMatchObject({ code });
    expect(attempts).toBe(4);
    expect((await pool.query('SELECT 1 AS connected')).rows[0].connected).toBe(1);
  });
}
