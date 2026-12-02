import pg from 'pg';
import { config } from '../config.js';

export function createPool(connectionString) {
  return new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 5000 });
}

export const pool = createPool(config.DATABASE_URL);
