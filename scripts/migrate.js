import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { pool } from '../src/db/pool.js';
import { withTransaction } from '../src/db/tx.js';

const migrationsDirectory = new URL('../db/migrations/', import.meta.url);

export async function migrate(dbPool = pool) {
  await dbPool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const filenames = (await readdir(migrationsDirectory)).filter((name) => name.endsWith('.sql')).sort();
  const applied = [];
  for (const filename of filenames) {
    const sql = await readFile(new URL(filename, migrationsDirectory), 'utf8');
    const didApply = await withTransaction(async (client) => {
      await client.query(`
        -- ATOMIC: serialize migration runners before checking the migration record.
        LOCK TABLE schema_migrations IN EXCLUSIVE MODE
      `);
      const existing = await client.query('SELECT filename FROM schema_migrations WHERE filename = $1', [filename]);
      if (existing.rowCount) return false;
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [filename]);
      return true;
    }, dbPool);
    if (didApply) applied.push(filename);
  }
  return applied;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const applied = await migrate();
    console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.');
  } catch (error) {
    console.error(`Migration failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
