import { once } from 'node:events';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { assertTestDatabase } from './databaseGuard.js';
import { expect } from 'vitest';
import { inventoryDiscrepancies } from './repo.js';

export async function assertInventoryConsistent() {
  expect(await inventoryDiscrepancies()).toEqual([]);
}

export async function startServer(app = createApp()) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
      server.closeIdleConnections();
    }),
  };
}

export async function truncateAll(dbPool = pool) {
  assertTestDatabase(process.env.TEST_DATABASE_URL);
  const { rows } = await dbPool.query('SELECT current_database() AS name');
  if (!rows[0].name.endsWith('_test')) throw new Error('Refusing to truncate a non-test database.');
  await dbPool.query(`TRUNCATE pos_transactions, payments, order_items, orders,
    scan_events, unit_status_history, units, cartons, pallets, batches,
    inventory_movements, inventory, locations, products, distributors
    RESTART IDENTITY CASCADE`);
}
