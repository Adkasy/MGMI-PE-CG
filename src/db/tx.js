import { pool } from './pool.js';

const retryableCodes = new Set(['40001', '40P01']);
const MAX_RETRIES = 3;

// Retry the whole transaction, never just the failed statement.
export async function withTransaction(fn, dbPool = pool) {
  for (let retries = 0; ; retries += 1) {
    const client = await dbPool.connect();
    let discardClient = false;
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        discardClient = true;
      }
      if (!retryableCodes.has(error.code) || retries >= MAX_RETRIES) throw error;
    } finally {
      client.release(discardClient);
    }
  }
}
