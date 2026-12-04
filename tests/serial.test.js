import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { startServer, assertInventoryConsistent } from './helpers.js';
import { stockFixture } from './repo.js';
import { distributorFixture, unitsForBatch, scanRows, ageScans, batchCounts, locationFixture, unitMetadata, seedSnapshot } from './serialRepo.js';
import { insertUnits } from '../src/modules/serial/repo.js';
import { withTransaction } from '../src/db/tx.js';
import * as serialLib from '../src/lib/serial.js';
import { seed } from '../scripts/seed.js';

let server;
let distributorId;
beforeEach(async () => {
  server = await startServer(createApp({ apiKey: '' }));
  await stockFixture({ A: 0 });
  distributorId = await distributorFixture();
});
afterEach(async () => { vi.restoreAllMocks(); await server.close(); });

async function request(path, body) {
  const response = await fetch(`${server.url}${path}`, {
    method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
const batchInput = (extra = {}) => ({ sku: 'A', batchCode: randomUUID(), quantity: 5, unitsPerCarton: 2, cartonsPerPallet: 2, ...extra });
const receive = (id, locationCode = 'CENTRAL_WH') => request(`/batches/${id}/receive`, { locationCode });
const ship = (code) => request(`/pallets/${code}/ship`, { distributorId });
const transition = (serial, to = 'SOLD', actor = 'admin') => request(`/units/${serial}/transition`, { to, actor });
const check = (serial, extra = {}) => request('/serials/check', { serial, ...extra });
const claim = (serial, extra = {}) => request('/serials/claim', { serial, ...extra });
const verify = (serial, extra = {}) => request('/serials/verify', { serial, ...extra });
const trace = async (serial) => (await request(`/serials/${serial}/trace`)).body;
const inventory = async () => (await request('/inventory/A')).body.locations[0];

async function fixture(status = 'PRODUCED', quantity = 1) {
  const response = await request('/batches', batchInput({ quantity }));
  expect(response.status).toBe(201);
  const batch = response.body;
  const serial = batch.sampleSerials[0];
  if (status !== 'PRODUCED') expect((await receive(batch.id)).status).toBe(200);
  if (['DISTRIBUTED', 'SOLD', 'CONSUMER_VERIFIED'].includes(status)) expect((await ship(batch.palletCodes[0])).status).toBe(200);
  if (['SOLD', 'CONSUMER_VERIFIED'].includes(status)) expect((await transition(serial)).status).toBe(200);
  if (status === 'CONSUMER_VERIFIED') expect((await verify(serial)).body.result).toBe('AUTHENTIC');
  return { ...batch, serial };
}

test.each(['PRODUCED', 'IN_WAREHOUSE', 'DISTRIBUTED'])('Layer 1 check %s is read-only and registered', async (status) => {
  const { serial } = await fixture(status);
  expect((await check(serial)).body).toMatchObject({ result: 'REGISTERED', reasons: [] });
  expect((await trace(serial)).status).toBe(status);
});

test('Layer 1 check does not claim a SOLD unit; Layer 2 claims it once', async () => {
  const { serial } = await fixture('SOLD');
  expect((await check(serial)).body).toMatchObject({ result: 'REGISTERED' });
  expect((await trace(serial)).status).toBe('SOLD');
  expect((await claim(serial)).body).toMatchObject({ result: 'CLAIMED', loyaltyEligible: true });
  expect((await claim(serial)).body).toMatchObject({ result: 'ALREADY_CLAIMED', loyaltyEligible: false });
  expect((await trace(serial)).status).toBe('CONSUMER_VERIFIED');
});

test('Layer 2 claim before sale is not eligible', async () => {
  const { serial } = await fixture('DISTRIBUTED');
  expect((await claim(serial)).body).toMatchObject({ result: 'NOT_YET_SOLD', loyaltyEligible: false });
  expect((await trace(serial)).status).toBe('DISTRIBUTED');
});

test('parallel Layer 2 claims have one winner', async () => {
  const { serial } = await fixture('SOLD');
  const results = await Promise.all(Array.from({ length: 10 }, () => claim(serial, { deviceId: 'claim-device' })));
  expect(results.filter((r) => r.body.result === 'CLAIMED')).toHaveLength(1);
  expect(results.filter((r) => r.body.result === 'ALREADY_CLAIMED')).toHaveLength(9);
  expect((await trace(serial)).history.filter((event) => event.toStatus === 'CONSUMER_VERIFIED')).toHaveLength(1);
});

test('suspicious Layer 2 claim does not change lifecycle', async () => {
  const { serial } = await fixture('DISTRIBUTED');
  await check(serial, { lat: -6.2088, lng: 106.8456 });
  await ageScans(5);
  await transition(serial);
  expect((await claim(serial, { lat: -7.2575, lng: 112.7521 })).body).toMatchObject({
    result: 'SUSPICIOUS', loyaltyEligible: false, reasons: ['IMPOSSIBLE_TRAVEL'],
  });
  expect((await trace(serial)).status).toBe('SOLD');
});

test('full API lifecycle records every status and traces the packaging/distributor chain', async () => {
  const batch = await fixture('SOLD');
  expect((await verify(` ${batch.serial.toLowerCase()} `)).body).toEqual({
    serial: batch.serial, result: 'AUTHENTIC', loyaltyEligible: true, reasons: [], product: { sku: 'A', name: 'A' },
  });
  const unit = (await unitsForBatch(batch.id))[0];
  const result = await trace(batch.serial);
  expect(result).toMatchObject({ status: 'CONSUMER_VERIFIED', batch: { code: batch.batchCode },
    carton: { code: unit.cartonCode }, pallet: { code: unit.palletCode }, distributor: { id: distributorId, region: 'SURABAYA' } });
  expect(result.history.map((h) => h.toStatus)).toEqual(['PRODUCED', 'IN_WAREHOUSE', 'DISTRIBUTED', 'SOLD', 'CONSUMER_VERIFIED']);
  expect(result.history.map((h) => h.fromStatus)).toEqual([null, 'PRODUCED', 'IN_WAREHOUSE', 'DISTRIBUTED', 'SOLD']);
  expect(result.scans).toHaveLength(1);
  expect(await inventory()).toMatchObject({ available: 0, reserved: 0 });
  await assertInventoryConsistent();
});

test('bulk generation handles partial cartons/pallets, duplicate batch codes and serial collisions', async () => {
  const input = batchInput();
  const result = await request('/batches', input);
  expect(result.status).toBe(201);
  expect(result.body).toMatchObject({ unitCount: 5, cartonCount: 3, palletCount: 2 });
  expect(result.body.sampleSerials).toHaveLength(3);
  expect((await request('/batches', input)).status).toBe(409);
  const units = await unitsForBatch(result.body.id);
  expect(new Set(units.map((u) => u.serial)).size).toBe(5);
  expect(units.every((u) => u.status === 'PRODUCED' && u.locationCode === null)).toBe(true);
  const counts = new Map();
  for (const unit of units) counts.set(unit.cartonId, (counts.get(unit.cartonId) ?? 0) + 1);
  const sizes = [...counts.values()].sort();
  expect(sizes).toEqual([1, 2, 2]);
  await withTransaction(async (client) => {
    expect(await insertUnits(client, result.body.id, 'A', [{ serial: units[0].serial, cartonId: units[0].cartonId }])).toEqual([]);
  });
  expect(await batchCounts()).toEqual({ batches: 1, units: 5, cartons: 3, pallets: 2, history: 5 });
});

test('batch quantity limit accepts 5000 and rejects 5001 without partial inserts', async () => {
  expect((await request('/batches', batchInput({ quantity: 5001 }))).status).toBe(400);
  const result = await request('/batches', batchInput({ quantity: 5000, unitsPerCarton: 100, cartonsPerPallet: 10 }));
  expect(result.status).toBe(201);
  expect(result.body).toMatchObject({ unitCount: 5000, cartonCount: 50, palletCount: 5 });
  expect(await batchCounts()).toEqual({ batches: 1, units: 5000, cartons: 50, pallets: 5, history: 5000 });
});

test('invalid transition reports current status and parallel identical transitions have one winner', async () => {
  const { serial } = await fixture('DISTRIBUTED');
  const invalid = await transition(serial, 'PRODUCED');
  expect(invalid.status).toBe(409);
  expect(invalid.body.error).toMatchObject({ code: 'INVALID_TRANSITION', details: { from: 'DISTRIBUTED', to: 'PRODUCED' } });
  const results = await Promise.all([transition(serial), transition(serial)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(results.find((r) => r.status === 409).body.error.details).toEqual({ from: 'SOLD', to: 'SOLD' });
  expect((await trace(serial)).history.filter((h) => h.toStatus === 'SOLD')).toHaveLength(1);
  await assertInventoryConsistent();
});

test('own-channel shortcut requires a pos actor and records sale metadata/history', async () => {
  const { serial } = await fixture('IN_WAREHOUSE');
  expect((await transition(serial, 'SOLD')).body.error.code).toBe('INVALID_TRANSITION');
  expect((await transition(serial, 'SOLD', 'pos:STORE-01')).status).toBe(200);
  expect((await trace(serial)).history.at(-1)).toMatchObject({ fromStatus: 'IN_WAREHOUSE', toStatus: 'SOLD', actor: 'pos:STORE-01' });
  expect(await unitMetadata(serial)).toMatchObject({ soldAt: expect.any(Date), soldChannel: 'POS' });
});

test.each(['PRODUCED', 'IN_WAREHOUSE', 'DISTRIBUTED'])('verify %s cannot claim and records a scan', async (status) => {
  const { serial } = await fixture(status);
  expect((await verify(serial)).body).toMatchObject({ result: 'NOT_YET_SOLD', loyaltyEligible: false });
  const result = await trace(serial);
  expect(result.status).toBe(status);
  expect(result.scans).toHaveLength(1);
});

test('unknown serial produces UNKNOWN and a scan with no unit', async () => {
  expect((await verify(' unknown ')).body).toEqual({ serial: 'UNKNOWN', result: 'UNKNOWN', loyaltyEligible: false, reasons: [] });
  expect(await scanRows()).toEqual([{ unitId: null, serialInput: 'UNKNOWN', result: 'UNKNOWN', region: null, locationSource: null, metadata: {} }]);
});

test('SOLD verifies once then replays as ALREADY_VERIFIED', async () => {
  const { serial } = await fixture('SOLD');
  expect((await verify(serial, { deviceId: 'one' })).body.result).toBe('AUTHENTIC');
  expect((await verify(serial, { deviceId: 'one' })).body).toMatchObject({ result: 'ALREADY_VERIFIED', loyaltyEligible: false });
  expect((await trace(serial)).history.filter((h) => h.toStatus === 'CONSUMER_VERIFIED')).toHaveLength(1);
  expect(await unitMetadata(serial)).toMatchObject({ verifiedAt: expect.any(Date), verifiedDeviceId: 'one', soldChannel: 'DISTRIBUTOR_RETAIL' });
});

test('ten parallel verifies claim a SOLD unit exactly once', async () => {
  const { serial } = await fixture('SOLD');
  const results = await Promise.all(Array.from({ length: 10 }, () => verify(serial, { deviceId: 'one' })));
  expect(results.every((r) => r.status === 200)).toBe(true);
  expect(results.filter((r) => r.body.result === 'AUTHENTIC')).toHaveLength(1);
  expect(results.filter((r) => r.body.result === 'ALREADY_VERIFIED')).toHaveLength(9);
  const result = await trace(serial);
  expect(result.scans).toHaveLength(10);
  expect(result.history.filter((h) => h.toStatus === 'CONSUMER_VERIFIED')).toHaveLength(1);
  await assertInventoryConsistent();
});

test('Jakarta to Surabaya within five minutes is suspicious and does not claim', async () => {
  const { serial } = await fixture('DISTRIBUTED');
  await verify(serial, { lat: -6.2088, lng: 106.8456 });
  await ageScans(5);
  await transition(serial);
  const result = await verify(serial, { lat: -7.2575, lng: 112.7521 });
  expect(result.body).toMatchObject({ result: 'SUSPICIOUS', loyaltyEligible: false, reasons: ['IMPOSSIBLE_TRAVEL'] });
  expect((await trace(serial)).status).toBe('SOLD');
  expect((await scanRows()).map((s) => s.region)).toEqual(['JAKARTA', 'SURABAYA']);
});

test('three different devices are suspicious; scans older than 24 hours do not count', async () => {
  const { serial } = await fixture('DISTRIBUTED');
  await verify(serial, { deviceId: 'old' });
  await ageScans(1441);
  await verify(serial, { deviceId: 'one' });
  expect((await verify(serial, { deviceId: 'two' })).body.result).toBe('NOT_YET_SOLD');
  await transition(serial);
  expect((await verify(serial, { deviceId: 'three' })).body).toMatchObject({ result: 'SUSPICIOUS', reasons: ['DEVICE_SPREAD'], loyaltyEligible: false });
  expect((await trace(serial)).status).toBe('SOLD');
});

test('parallel distinct devices cannot evade spread evaluation', async () => {
  const { serial } = await fixture('DISTRIBUTED');
  const results = await Promise.all(['one', 'two', 'three'].map((deviceId) => verify(serial, { deviceId })));
  expect(results.filter((r) => r.body.result === 'NOT_YET_SOLD')).toHaveLength(2);
  expect(results.filter((r) => r.body.result === 'SUSPICIOUS')).toHaveLength(1);
  expect((await trace(serial)).status).toBe('DISTRIBUTED');
  await assertInventoryConsistent();
});

test('declared region overrides GPS; region alone never prevents a claim; trace keeps latest 20 scans', async () => {
  const { serial } = await fixture('SOLD');
  expect((await verify(serial, { region: 'jakarta', lat: -7.2575, lng: 112.7521 })).body.result).toBe('AUTHENTIC');
  for (let i = 0; i < 21; i += 1) await verify(serial, { region: 'BANDUNG' });
  expect((await scanRows())[0]).toMatchObject({ region: 'JAKARTA', locationSource: 'DECLARED' });
  expect((await trace(serial)).scans).toHaveLength(20);
  expect((await scanRows())).toHaveLength(22);
});

test.each([['JAKARTA', 'REGION_MISMATCH'], ['SURABAYA', 'NO_MISMATCH']])('test-buy %s gives %s with evidence', async (foundRegion, leakVerdict) => {
  const { serial } = await fixture('DISTRIBUTED');
  const result = await request('/investigations/test-buy', { serial, foundRegion, marketplace: 'SHOPEE',
    observedPriceIdr: '9007199254740993', listingUrl: 'https://example.com/listing', note: 'Purchased sample.' });
  expect(result.status).toBe(200);
  expect(result.body).toMatchObject({ expectedRegion: 'SURABAYA', foundRegion, leakVerdict, status: 'DISTRIBUTED' });
  expect(result.body.scans[0]).toMatchObject({ source: 'TEST_BUY', result: leakVerdict, region: foundRegion,
    locationSource: 'DECLARED', metadata: { marketplace: 'SHOPEE', observedPriceIdr: '9007199254740993',
      listingUrl: 'https://example.com/listing', note: 'Purchased sample.' } });
});

test('unallocated test-buy is NOT_ALLOCATED and does not claim', async () => {
  const { serial } = await fixture();
  const result = await request('/investigations/test-buy', { serial, foundRegion: 'JAKARTA', marketplace: 'STORE', observedPriceIdr: 100 });
  expect(result.body).toMatchObject({ expectedRegion: null, leakVerdict: 'NOT_ALLOCATED', status: 'PRODUCED' });
});

test('parallel receive and ship retries mutate stock and history exactly once', async () => {
  const batch = await fixture('PRODUCED', 2);
  const received = await Promise.all([receive(batch.id), receive(batch.id)]);
  expect(received.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(received.find((r) => r.status === 409).body.error.code).toBe('ALREADY_RECEIVED');
  expect(await inventory()).toMatchObject({ available: 2 });
  const shipped = await Promise.all([ship(batch.palletCodes[0]), ship(batch.palletCodes[0])]);
  expect(shipped.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await inventory()).toMatchObject({ available: 0 });
  for (const unit of await unitsForBatch(batch.id)) {
    expect(unit).toMatchObject({ status: 'DISTRIBUTED', locationCode: null });
    expect((await trace(unit.serial)).history).toHaveLength(3);
  }
  await assertInventoryConsistent();
});

test('ship with reserved stock rolls back; cancel allows retry', async () => {
  const batch = await fixture('IN_WAREHOUSE', 2);
  const order = await request('/orders', { channel: 'D2C', items: [{ sku: 'A', qty: 1 }] });
  const result = await ship(batch.palletCodes[0]);
  expect(result.status).toBe(409);
  expect(result.body.error.code).toBe('INSUFFICIENT_STOCK');
  expect((await trace(batch.serial)).distributor).toBeNull();
  expect((await trace(batch.serial)).history).toHaveLength(2);
  expect(await inventory()).toMatchObject({ available: 1, reserved: 1 });
  await request(`/orders/${order.body.id}/cancel`, {});
  expect((await ship(batch.palletCodes[0])).status).toBe(200);
  await assertInventoryConsistent();
});

test('ship competing with an order cannot oversell', async () => {
  const batch = await fixture('IN_WAREHOUSE');
  const results = await Promise.all([ship(batch.palletCodes[0]), request('/orders', { channel: 'D2C', items: [{ sku: 'A', qty: 1 }] })]);
  expect(results.filter((r) => [200, 201].includes(r.status))).toHaveLength(1);
  expect(results.filter((r) => r.status === 409)).toHaveLength(1);
  await assertInventoryConsistent();
});

test('invalid pallet units and receive state roll back all effects', async () => {
  const produced = await fixture();
  expect((await ship(produced.palletCodes[0])).status).toBe(409);
  await transition(produced.serial, 'IN_WAREHOUSE');
  expect((await receive(produced.id)).body.error.code).toBe('INVALID_TRANSITION');
  expect(await inventory()).toMatchObject({ available: 0 });
  await assertInventoryConsistent();
});

test('missing resources and invalid bodies return standard expected errors', async () => {
  expect((await receive(randomUUID())).status).toBe(404);
  expect((await ship('missing')).status).toBe(404);
  expect((await transition('missing')).status).toBe(404);
  expect((await request('/serials/missing/trace')).status).toBe(404);
  expect((await request('/batches', batchInput({ sku: 'missing' }))).status).toBe(404);
  const batch = await fixture();
  expect((await receive(batch.id, 'missing')).status).toBe(404);
  expect((await verify(batch.serial, { lat: 1 })).status).toBe(400);
  expect((await verify(batch.serial, { lat: 91, lng: 0 })).status).toBe(400);
  expect((await request('/batches', batchInput({ quantity: 0 }))).status).toBe(400);
  expect((await request('/batches/not-uuid/receive', { locationCode: 'CENTRAL_WH' })).status).toBe(400);
});

test('bulk service regenerates only a serial rejected by the real unique constraint', async () => {
  const existing = await fixture();
  const generator = vi.spyOn(serialLib, 'generateSerial').mockReturnValueOnce(existing.serial);
  const result = await request('/batches', batchInput({ quantity: 2 }));
  expect(result.status).toBe(201);
  expect(generator).toHaveBeenCalledTimes(3);
  expect((await unitsForBatch(result.body.id)).map((u) => u.serial)).not.toContain(existing.serial);
  expect(await batchCounts()).toMatchObject({ batches: 2, units: 3, history: 3 });
});

test('parallel receives into a new inventory row sum quantities without losing updates', async () => {
  await locationFixture();
  const first = await fixture('PRODUCED', 2);
  const second = await fixture('PRODUCED', 3);
  const results = await Promise.all([receive(first.id, 'NEW_WH'), receive(second.id, 'NEW_WH')]);
  expect(results.map((r) => r.status)).toEqual([200, 200]);
  const locations = (await request('/inventory/A')).body.locations;
  expect(locations.find((l) => l.locationCode === 'NEW_WH')).toMatchObject({ available: 5, reserved: 0 });
  await assertInventoryConsistent();
});

test('slow travel and nearby coordinates do not create a false anomaly', async () => {
  const { serial } = await fixture('DISTRIBUTED');
  await verify(serial, { lat: -6.2088, lng: 106.8456 });
  await ageScans(120);
  expect((await verify(serial, { lat: -7.2575, lng: 112.7521 })).body.result).toBe('NOT_YET_SOLD');
  expect((await verify(serial, { lat: -7.2576, lng: 112.7522 })).body.reasons).toEqual([]);
});

test('seed creates the M2 demo and a second run has no stock, scan or history effects', async () => {
  const output = [];
  await seed((line) => output.push(line));
  const before = await seedSnapshot();
  expect(await batchCounts()).toEqual({ batches: 4, units: 141, cartons: 13, pallets: 5, history: 342 });
  expect((await request('/inventory/SKU-NUTRI-001')).body.locations).toEqual([
    expect.objectContaining({ locationCode: 'CENTRAL_WH', available: 60, reserved: 0 }),
    expect.objectContaining({ locationCode: 'STORE_JKT_01', available: 10, reserved: 0 }),
  ]);
  expect((await scanRows())[0]).toMatchObject({ result: 'REGION_MISMATCH', region: 'JAKARTA' });
  await seed(() => {});
  expect(await seedSnapshot()).toEqual(before);
  expect(output.join('\n')).toContain('curl');
  await assertInventoryConsistent();
});
