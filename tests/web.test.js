import { afterEach, expect, test } from 'vitest';
import { createApp } from '../src/app.js';
import { seed } from '../scripts/seed.js';
import { startServer, assertInventoryConsistent } from './helpers.js';
import { request, requireSuccess } from '../web/api.js';
import { runRace, runPos, createPosBatch, stock, demoSku } from '../web/simulations.js';

let server;
afterEach(async () => { if (server) await server.close(); server = undefined; });

test('demo assets are public while protected APIs still require the key', async () => {
  server = await startServer(createApp({ apiKey: 'web-test-key' }));
  for (const path of ['/', '/styles.css', '/api.js', '/simulations.js', '/presentation.js', '/results.js', '/app.js']) {
    const response = await fetch(`${server.url}${path}`);
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain('web-test-key');
  }
  for (const path of ['/command/inventory', '/command/distribution-anomalies', '/inventory/SKU-DEMO-001']) {
    expect((await fetch(`${server.url}${path}`)).status).toBe(401);
    expect((await fetch(`${server.url}${path}`, { headers: { 'x-api-key': 'wrong' } })).status).toBe(401);
  }
  for (const path of ['/orders', '/pos/sync']) {
    expect((await fetch(`${server.url}${path}`, { method: 'POST' })).status).toBe(401);
  }
  expect((await fetch(`${server.url}/command/inventory`, { headers: { 'x-api-key': 'web-test-key' } })).status).toBe(200);
  const verified = requireSuccess(await request(`${server.url}/serials/verify`, { body: { serial: 'unknown' } }));
  expect(verified).toEqual({ serial: 'UNKNOWN', result: 'UNKNOWN', loyaltyEligible: false, reasons: [] });
});

test('browser race fixture gives one winner out of ten overlapping HTTP orders and cancels for repeat', async () => {
  await seed(() => {});
  server = await startServer(createApp({ apiKey: 'web-test-key' }));
  const api = (path, options) => request(`${server.url}${path}`, { ...options, apiKey: 'web-test-key' });
  const { before, responses } = await runRace(api, demoSku);
  expect(before).toMatchObject({ available: 1, reserved: 0 });
  const winners = responses.filter((response) => response.status === 201);
  expect(winners).toHaveLength(1);
  expect(responses.filter((response) => response.status === 409 && response.data.error.code === 'OUT_OF_STOCK')).toHaveLength(9);
  expect(await stock(api, demoSku, 'DEMO_RACE')).toMatchObject({ available: 0, reserved: 1 });
  await assertInventoryConsistent();
  await seed(() => {});
  expect(await stock(api, demoSku, 'DEMO_RACE')).toMatchObject({ available: 0, reserved: 1 });
  await expect(runRace(api, demoSku)).rejects.toThrow('Initial stock must be');
  requireSuccess(await api(`/orders/${winners[0].data.id}/cancel`, { body: {} }));
  expect(await stock(api, demoSku, 'DEMO_RACE')).toMatchObject({ available: 1, reserved: 0 });
  expect(await stock(api, 'SKU-NUTRI-001', 'CENTRAL_WH')).toMatchObject({ available: 60, reserved: 0 });
  await assertInventoryConsistent();
});

test('browser POS sends one stable batch twice and replaying it preserves stock and original result', async () => {
  await seed(() => {});
  server = await startServer(createApp({ apiKey: '' }));
  const api = (path, options) => request(`${server.url}${path}`, options);
  const batch = createPosBatch();
  const result = await runPos(api, batch, () => {});
  expect(result.first.results[0].status).toBe('ACCEPTED');
  expect(result.second.results[0].status).toBe('DUPLICATE');
  expect(result.second.results[0].result).toEqual(result.first.results[0].result);
  expect(result.before.available).toBe(10);
  expect(result.after.available).toBe(9);
  const replay = await runPos(api, batch, () => {});
  expect(replay.first.results[0].status).toBe('DUPLICATE');
  expect(replay.second.results[0].status).toBe('DUPLICATE');
  expect(replay.after.available).toBe(9);
  await seed(() => {});
  expect(await stock(api, demoSku, 'DEMO_POS')).toMatchObject({ available: 9, reserved: 0 });
  expect(await stock(api, 'SKU-NUTRI-001', 'STORE_JKT_01')).toMatchObject({ available: 10, reserved: 0 });
  await assertInventoryConsistent();
});
