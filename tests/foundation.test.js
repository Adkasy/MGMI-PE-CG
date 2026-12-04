import { afterEach, expect, test } from 'vitest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { migrate } from '../scripts/migrate.js';
import { assertTestDatabase } from './databaseGuard.js';
import { startServer } from './helpers.js';
import { asyncHandler } from '../src/lib/asyncHandler.js';
import { ConflictError, errorMiddleware } from '../src/lib/errors.js';
import express from 'express';

let running;
afterEach(async () => { if (running) await running.close(); running = undefined; });

test('health returns 200 without an API key', async () => {
  running = await startServer(createApp({ apiKey: 'test-secret' }));
  const response = await fetch(`${running.url}/health`);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: 'ok' });
});

test('API key protects routes and preserves the public serial flow exceptions', async () => {
  running = await startServer(createApp({ apiKey: 'test-secret' }));
  const denied = await fetch(`${running.url}/private`);
  expect(denied.status).toBe(401);
  expect(await denied.json()).toEqual({ error: {
    code: 'UNAUTHORIZED', message: 'A valid x-api-key header is required.', details: {},
  } });
  expect((await fetch(`${running.url}/private`, { headers: { 'x-api-key': 'wrong' } })).status).toBe(401);
  expect((await fetch(`${running.url}/private`, { headers: { 'x-api-key': 'test-secret' } })).status).toBe(404);
  expect((await fetch(`${running.url}/serials/verify`, { method: 'POST' })).status).toBe(400);
  const verified = await fetch(`${running.url}/serials/verify`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ serial: 'missing' }),
  });
  expect(verified.status).toBe(200);
  expect((await fetch(`${running.url}/serials/check`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ serial: 'unknown' }),
  })).status).toBe(200);
  expect((await fetch(`${running.url}/serials/claim`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ serial: 'unknown' }),
  })).status).toBe(200);
  expect((await verified.json()).result).toBe('UNKNOWN');
  expect((await fetch(`${running.url}/serials/missing/trace`)).status).toBe(401);
  expect((await fetch(`${running.url}/serials/verify`)).status).toBe(401);
});

test('empty API key disables authentication and malformed JSON returns 400', async () => {
  running = await startServer(createApp({ apiKey: '' }));
  expect((await fetch(`${running.url}/private`)).status).toBe(404);
  const response = await fetch(`${running.url}/private`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{',
  });
  expect(response.status).toBe(400);
  expect((await response.json()).error.code).toBe('VALIDATION_ERROR');
});

test('async route errors use the standard business conflict response', async () => {
  const app = express();
  app.get('/conflict', asyncHandler(async () => { throw new ConflictError('OUT_OF_STOCK', 'No stock.'); }));
  app.use(errorMiddleware);
  running = await startServer(app);
  const response = await fetch(`${running.url}/conflict`);
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: { code: 'OUT_OF_STOCK', message: 'No stock.', details: {} } });
});

test('database guard rejects unsafe or missing test targets', () => {
  for (const value of [undefined, '', 'invalid', 'postgres://localhost/mgmi',
    'postgres://localhost/mgmi_test?dbname=mgmi', 'postgres://localhost/mgmi_test?database=mgmi',
    'https://localhost/mgmi_test']) {
    expect(() => assertTestDatabase(value)).toThrow();
  }
  expect(assertTestDatabase('postgres://localhost/mgmi_test')).toBe('postgres://localhost/mgmi_test');
});

test('migration runner can run twice without reapplying the schema', async () => {
  expect(await migrate(pool)).toEqual([]);
  expect(await migrate(pool)).toEqual([]);
  const { rows } = await pool.query('SELECT filename FROM schema_migrations ORDER BY filename');
  expect(rows).toEqual([{ filename: '001_init.sql' }]);
  const tables = await pool.query(`SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
  expect(tables.rowCount).toBe(16);
});
