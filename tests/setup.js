import 'dotenv/config';
import { beforeAll, beforeEach, afterAll } from 'vitest';
import { assertTestDatabase } from './databaseGuard.js';

// Guard before importing any module that creates an application pool.
process.env.DATABASE_URL = assertTestDatabase(process.env.TEST_DATABASE_URL);
const { pool } = await import('../src/db/pool.js');
const { migrate } = await import('../scripts/migrate.js');
const { truncateAll } = await import('./helpers.js');

beforeAll(async () => {
  const { rows } = await pool.query('SELECT current_database() AS name');
  if (!rows[0].name.endsWith('_test')) throw new Error('Connected database must end in _test.');
  await migrate(pool);
});
beforeEach(() => truncateAll(pool));
afterAll(() => pool.end());
