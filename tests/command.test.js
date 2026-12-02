import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { startServer } from './helpers.js';
import { stockFixture } from './repo.js';
import { unitsForBatch } from './serialRepo.js';
import { setBuckets, movement, allocateFixture, scanFixture } from './commandRepo.js';

let server;
beforeEach(async () => { server = await startServer(createApp({ apiKey: '' })); });
afterEach(async () => { await server.close(); });

async function request(path, body, key) {
  const response = await fetch(`${server.url}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...(key ? { 'x-api-key': key } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
const doi = (query = '') => request(`/command/days-of-inventory?sku=A&locationCode=CENTRAL_WH${query}`);

test('empty command summaries return empty collections', async () => {
  expect((await request('/command/inventory')).body).toEqual({ locations: [], totals: [] });
  expect((await request('/command/distribution-anomalies')).body).toEqual({ distributors: [] });
});

test('inventory summarizes every bucket per SKU/location and totals without double counting', async () => {
  await stockFixture({ B: 4, A: 10 });
  await stockFixture({ A: 7 }, 'SECOND');
  await setBuckets('A', 'CENTRAL_WH', { available: 10, reserved: 3, quarantine: 2 });
  await setBuckets('A', 'SECOND', { available: 7, reserved: 1, quarantine: 5 });
  expect((await request('/command/inventory')).body).toEqual({
    locations: [
      { sku: 'A', locationCode: 'CENTRAL_WH', available: 10, reserved: 3, quarantine: 2 },
      { sku: 'A', locationCode: 'SECOND', available: 7, reserved: 1, quarantine: 5 },
      { sku: 'B', locationCode: 'CENTRAL_WH', available: 4, reserved: 0, quarantine: 0 },
    ], totals: [
      { sku: 'A', available: 17, reserved: 4, quarantine: 7 },
      { sku: 'B', available: 4, reserved: 0, quarantine: 0 },
    ],
  });
});

test('DOI uses only the selected SKU/location, outgoing reasons and bounded time window', async () => {
  await stockFixture({ A: 42, B: 100 });
  await stockFixture({ A: 100 }, 'SECOND');
  for (const reason of ['FULFILL', 'POS_SALE', 'SHIP_DISTRIBUTOR']) await movement({ qty: 14, reason });
  for (const reason of ['POS_DISCREPANCY', 'RESERVE', 'RELEASE', 'QUARANTINE', 'RECEIVE']) await movement({ qty: 100, reason });
  await movement({ reason: 'POS_DISCREPANCY', from: 'EXTERNAL', qty: 100 });
  await movement({ to: 'AVAILABLE', qty: 100 });
  await movement({ sku: 'B', qty: 100 });
  await movement({ locationCode: 'SECOND', qty: 100 });
  await movement({ ageDays: 15, qty: 100 });
  await movement({ ageDays: -1, qty: 100 });
  expect((await doi()).body).toEqual({ sku: 'A', locationCode: 'CENTRAL_WH', available: 42,
    minStock: 0, outflow: 42, windowDays: 14, avgDailyOutflow: 3, daysOfInventory: 14, alert: 'OK' });
  expect((await doi('&windowDays=7')).body).toMatchObject({ outflow: 42, avgDailyOutflow: 6, daysOfInventory: 7, alert: 'LOW' });
});

test.each([[6, 'CRITICAL'], [7, 'LOW'], [13, 'LOW'], [14, 'OK'], [20, 'OK']])(
  'DOI %i has alert %s with strict day boundaries', async (available, alert) => {
    await stockFixture({ A: available });
    await movement();
    expect((await doi()).body).toMatchObject({ daysOfInventory: available, alert });
  });

test.each([[0, 0, 'CRITICAL'], [3, 3, 'CRITICAL'], [3, 4, 'CRITICAL'], [4, 3, 'OK']])(
  'zero outflow yields null and applies min stock: available=%i min=%i', async (available, minStock, alert) => {
    await stockFixture({ A: available });
    await setBuckets('A', 'CENTRAL_WH', { available, minStock });
    expect((await doi()).body).toMatchObject({ outflow: 0, avgDailyOutflow: 0, daysOfInventory: null, alert });
  });

test('min stock takes priority even when DOI would be OK', async () => {
  await stockFixture({ A: 20 });
  await setBuckets('A', 'CENTRAL_WH', { available: 20, minStock: 20 });
  await movement();
  expect((await doi()).body).toMatchObject({ daysOfInventory: 20, alert: 'CRITICAL' });
});

test('DOI retains fractional averages and days', async () => {
  await stockFixture({ A: 5 });
  await movement({ qty: 3 });
  const { body } = await doi('&windowDays=2');
  expect(body.avgDailyOutflow).toBe(1.5);
  expect(body.daysOfInventory).toBeCloseTo(10 / 3);
});

test.each(['', '?sku=A', '?locationCode=CENTRAL_WH', '?sku=&locationCode=X',
  '?sku=A&locationCode=X&windowDays=0', '?sku=A&locationCode=X&windowDays=-1',
  '?sku=A&locationCode=X&windowDays=1.5', '?sku=A&locationCode=X&windowDays=no',
  '?sku=A&locationCode=X&windowDays=36501', '?sku=A&sku=B&locationCode=X'])('DOI rejects invalid query %s', async (query) => {
  const result = await request(`/command/days-of-inventory${query}`);
  expect(result.status).toBe(400);
  expect(result.body.error).toMatchObject({ code: 'VALIDATION_ERROR', details: { issues: expect.any(Array) } });
});

test('missing inventory returns 404', async () => {
  expect(await doi()).toMatchObject({ status: 404, body: { error: { code: 'NOT_FOUND' } } });
});

async function distributor(name) {
  const batch = await request('/batches', { sku: 'A', batchCode: randomUUID(), quantity: 6, unitsPerCarton: 1, cartonsPerPallet: 6 });
  expect(batch.status).toBe(201);
  const id = await allocateFixture(batch.body.palletCodes[0], name);
  const serials = (await unitsForBatch(batch.body.id)).map((u) => u.serial);
  return { id, serial: serials[0], second: serials[1], serials };
}

test('distribution counts eligible unique units, mismatch test-buy events, thresholds and descending ratios', async () => {
  await stockFixture({ A: 0 });
  const small = await distributor('Small');
  const boundary = await distributor('Boundary');
  const below = await distributor('Below');
  const empty = await distributor('Empty');
  for (const serial of small.serials.slice(0, 4)) await scanFixture(serial, { region: 'JAKARTA' });
  await scanFixture(boundary.serial, { source: 'TEST_BUY', region: 'JAKARTA', result: 'REGION_MISMATCH' });
  for (const [i, serial] of boundary.serials.slice(1, 5).entries()) await scanFixture(serial, { source: i % 2 ? 'AUDIT' : 'CONSUMER' });
  await scanFixture(boundary.serial); // Matching evidence must not erase this unit's mismatch.
  await scanFixture(boundary.serials[5], { region: 'UNKNOWN' });
  await scanFixture(boundary.serials[5], { region: null });
  await scanFixture(boundary.serials[5], { source: 'POS', region: 'JAKARTA' });
  for (const region of [null, 'UNKNOWN']) await scanFixture(boundary.serial, { region });
  await scanFixture(boundary.serial, { source: 'POS', region: 'JAKARTA', result: 'REGION_MISMATCH' });
  await scanFixture(boundary.serial, { region: 'SURABAYA', metadata: { leakVerdict: 'REGION_MISMATCH' } , source: 'POS' });
  await scanFixture(below.serial, { region: 'JAKARTA' });
  for (const serial of below.serials.slice(1)) await scanFixture(serial);
  await scanFixture(below.serial, { source: 'TEST_BUY', result: 'NO_MISMATCH' });
  await scanFixture('UNKNOWN-SERIAL', { region: 'JAKARTA' });
  const { body } = await request('/command/distribution-anomalies');
  expect(body.distributors.map((d) => d.distributorId)).toEqual([small.id, boundary.id, below.id, empty.id]);
  expect(body.distributors[0]).toMatchObject({ totalGeolocatedUnits: 4, mismatchedUnits: 4, mismatchRatio: 1, flagged: false });
  expect(body.distributors[1]).toMatchObject({ name: 'Boundary', region: 'SURABAYA', totalGeolocatedUnits: 5,
    mismatchedUnits: 1, mismatchRatio: 0.2, regionMismatchTestBuys: 1, flagged: true });
  expect(body.distributors[2]).toMatchObject({ totalGeolocatedUnits: 6, mismatchedUnits: 1, regionMismatchTestBuys: 0, flagged: false });
  expect(body.distributors[3]).toMatchObject({ totalGeolocatedUnits: 0, mismatchedUnits: 0, mismatchRatio: 0, regionMismatchTestBuys: 0, flagged: false });
});

test('ten wrong-region scans of one unit cannot flag a distributor', async () => {
  await stockFixture({ A: 0 });
  const d = await distributor('Repeated');
  for (let i = 0; i < 10; i++) await scanFixture(d.serial, { region: 'JAKARTA' });
  expect((await request('/command/distribution-anomalies')).body.distributors).toMatchObject([
    { distributorId: d.id, totalGeolocatedUnits: 1, mismatchedUnits: 1, mismatchRatio: 1, flagged: false },
  ]);
});

test('five distinct wrong-region units meet the sample and flag the distributor', async () => {
  await stockFixture({ A: 0 });
  const d = await distributor('Distinct');
  for (const serial of d.serials.slice(0, 5)) await scanFixture(serial, { region: 'JAKARTA' });
  expect((await request('/command/distribution-anomalies')).body.distributors).toMatchObject([
    { distributorId: d.id, totalGeolocatedUnits: 5, mismatchedUnits: 5, mismatchRatio: 1, flagged: true },
  ]);
});

test('actual test-buy result feeds regionMismatchTestBuys and unallocated units do not enter aggregates', async () => {
  await stockFixture({ A: 0 });
  const d = await distributor('Actual');
  const investigation = await request('/investigations/test-buy', {
    serial: d.serial, foundRegion: 'JAKARTA', marketplace: 'TOKOPEDIA', observedPriceIdr: '100',
  });
  expect(investigation.body.leakVerdict).toBe('REGION_MISMATCH');
  const batch = await request('/batches', { sku: 'A', batchCode: randomUUID(), quantity: 1, unitsPerCarton: 1, cartonsPerPallet: 1 });
  await scanFixture(batch.body.sampleSerials[0], { region: 'JAKARTA' });
  expect((await request('/command/distribution-anomalies')).body.distributors).toMatchObject([
    { distributorId: d.id, totalGeolocatedUnits: 1, regionMismatchTestBuys: 1, flagged: false },
  ]);
});

test('command alerts use configured thresholds', async () => {
  const original = { ...config };
  try {
    Object.assign(config, { DOI_CRITICAL_DAYS: 3, DOI_LOW_DAYS: 5, LEAK_MIN_SAMPLE: 1, LEAK_RATIO_THRESHOLD: 1 });
    await stockFixture({ A: 4 });
    await movement();
    expect((await doi()).body.alert).toBe('LOW');
    const d = await distributor('Configured');
    await scanFixture(d.serial, { region: 'JAKARTA' });
    expect((await request('/command/distribution-anomalies')).body.distributors[0].flagged).toBe(true);
  } finally { Object.assign(config, original); }
});

test('all command endpoints require configured API key', async () => {
  await server.close();
  server = await startServer(createApp({ apiKey: 'command-key' }));
  for (const path of ['/command/inventory', '/command/days-of-inventory?sku=A&locationCode=X', '/command/distribution-anomalies']) {
    expect((await request(path)).status).toBe(401);
    expect((await request(path, undefined, 'wrong')).status).toBe(401);
    expect((await request(path, undefined, 'command-key')).status).toBe(path.includes('days-of-inventory') ? 404 : 200);
  }
});
