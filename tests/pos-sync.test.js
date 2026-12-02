import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createApp } from '../src/app.js';
import { startServer, assertInventoryConsistent } from './helpers.js';
import { storeFixture, posState, movements, removeEmptyInventory } from './posRepo.js';

let server;
beforeEach(async () => { server = await startServer(createApp({ apiKey: '' })); });
afterEach(async () => { await server.close(); });
async function request(path, body) {
  const response = await fetch(`${server.url}${path}`, { method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}
const item = (sku = 'A', qty = 1, extra = {}) => ({ sku, qty, unitPrice: 100, ...extra });
const txn = (items = [item()], extra = {}) => ({ clientTxnId: randomUUID(), occurredAt: '2026-12-02T10:15:00+07:00',
  paymentMethod: 'CASH', totalAmount: items.reduce((sum, i) => sum + i.qty * Number(i.unitPrice), 0), items, ...extra });
const batch = (transactions = [txn()], extra = {}) => ({ deviceId: 'POS-A', storeCode: 'STORE', transactions, ...extra });
const sync = async (payload) => (await request('/pos/sync', payload)).body.results;
const stock = async (sku = 'A') => (await request(`/inventory/${sku}`)).body.locations[0];
const order = async (items = [{ sku: 'A', qty: 1 }], paid = false) => {
  const response = await request('/orders', { channel: paid ? 'SHOPEE' : 'D2C',
    ...(paid ? { externalOrderId: randomUUID() } : {}), locationCode: 'STORE', items });
  expect(response.status).toBe(201);
  return response.body;
};
async function serialFixture() {
  const { body } = await request('/batches', { sku: 'A', batchCode: randomUUID(), quantity: 1, unitsPerCarton: 1, cartonsPerPallet: 1 });
  expect((await request(`/batches/${body.id}/receive`, { locationCode: 'STORE' })).status).toBe(200);
  return body.sampleSerials[0];
}

test('same batch twice returns identical snapshot and sells stock and serial once', async () => {
  await storeFixture({ A: 0 });
  const serial = await serialFixture();
  const payload = batch([txn([item('A', 1, { serials: [serial] })])]);
  const [first] = await sync(payload);
  const [second] = await sync(payload);
  expect(first.status).toBe('ACCEPTED');
  expect(second).toEqual({ clientTxnId: payload.transactions[0].clientTxnId, status: 'DUPLICATE', result: first.result });
  expect(await posState()).toMatchObject({ transactions: 1, sales: 1 });
  expect(await stock()).toMatchObject({ available: 0, reserved: 0 });
  const trace = (await request(`/serials/${serial}/trace`)).body;
  expect(trace.history.filter((h) => h.toStatus === 'SOLD')).toEqual([expect.objectContaining({ fromStatus: 'IN_WAREHOUSE', toStatus: 'SOLD', actor: 'pos:POS-A', occurredAt: '2026-12-02T03:15:00.000Z' })]);
  await assertInventoryConsistent();
});

test('five parallel identical batches apply stock and serial effects exactly once', async () => {
  await storeFixture({ A: 0 });
  const serial = await serialFixture();
  const payload = batch([txn([item('A', 1, { serials: [serial] })])]);
  const results = (await Promise.all(Array.from({ length: 5 }, () => sync(payload)))).flat();
  expect(results.filter((r) => r.status === 'ACCEPTED')).toHaveLength(1);
  expect(results.filter((r) => r.status === 'DUPLICATE')).toHaveLength(4);
  for (const r of results) expect(r.result).toEqual(results[0].result);
  expect(await posState()).toMatchObject({ transactions: 1, sales: 1 });
  expect(await stock()).toMatchObject({ available: 0 });
  await assertInventoryConsistent();
});

test('invalid transaction is rejected without rolling back valid neighbors', async () => {
  await storeFixture({ A: 2 });
  const results = await sync(batch([txn(), txn([item('A', 0)]), txn()]));
  expect(results.map((r) => r.status)).toEqual(['ACCEPTED', 'REJECTED', 'ACCEPTED']);
  expect(results[1].error.code).toBe('VALIDATION_ERROR');
  expect(await posState()).toMatchObject({ transactions: 2 });
  expect(await stock()).toMatchObject({ available: 0 });
  expect((await sync(batch([txn()], { storeCode: 'MISSING' })))[0].status).toBe('REJECTED');
  expect((await sync(batch([txn()], { storeCode: 'STORE' })))[0].status).toBe('ACCEPTED');
  await assertInventoryConsistent();
});

test.each([false, true])('physical sale cancels reserved online order; paid=%s controls refund', async (paid) => {
  await storeFixture({ A: 1 });
  const victim = await order(undefined, paid);
  const [result] = await sync(batch());
  expect(result.status).toBe('ACCEPTED');
  expect(result.conflicts).toEqual([{ orderId: victim.id, previousStatus: paid ? 'PAID' : 'PENDING_PAYMENT',
    action: 'CANCELLED_STOCK_CONFLICT', refundRequired: paid }]);
  expect((await request(`/orders/${victim.id}`)).body).toMatchObject({ status: 'CANCELLED_STOCK_CONFLICT', refundRequired: paid });
  expect(await stock()).toMatchObject({ available: 0, reserved: 0 });
  await assertInventoryConsistent();
});

test('unknown and already sold serials are issues without rejecting physical sales', async () => {
  await storeFixture({ A: 1 });
  const serial = await serialFixture();
  await sync(batch([txn([item('A', 1, { serials: [serial] })])]));
  const [result] = await sync(batch([txn([item('A', 2, { serials: [serial, 'UNKNOWN'] })])]));
  expect(result.status).toBe('ACCEPTED');
  expect(result.serialIssues).toEqual(expect.arrayContaining([{ serial, code: 'ALREADY_SOLD' }, { serial: 'UNKNOWN', code: 'UNKNOWN_SERIAL' }]));
  expect(await posState()).toMatchObject({ sales: 1 });
  await assertInventoryConsistent();
});

test.each([0, 1])('shortage records discrepancy without negative inventory; initial=%s', async (initial) => {
  await storeFixture({ A: initial });
  const [result] = await sync(batch([txn([item('A', 3)])]));
  expect(result.status).toBe('ACCEPTED');
  expect(result.stockAdjustments).toEqual([{ sku: 'A', requested: 3, deducted: initial, shortfall: 3 - initial }]);
  expect(await stock()).toMatchObject({ available: 0, reserved: 0 });
  expect(await movements()).toContainEqual({ from_bucket: 'EXTERNAL', to_bucket: 'EXTERNAL', qty: 3 - initial, reason: 'POS_DISCREPANCY' });
  await assertInventoryConsistent();
});

test('victim priority is pending before paid, newest first, releasing all multi-item reservations', async () => {
  await storeFixture({ A: 6, B: 4 });
  const paid = await order([{ sku: 'A', qty: 1 }], true);
  const older = await order([{ sku: 'A', qty: 2 }]);
  const newer = await order([{ sku: 'A', qty: 3 }, { sku: 'B', qty: 4 }]);
  const [result] = await sync(batch());
  expect(result.conflicts.map((c) => c.orderId)).toEqual([newer.id]);
  expect(await stock()).toMatchObject({ available: 2, reserved: 3 });
  expect(await stock('B')).toMatchObject({ available: 4, reserved: 0 });
  for (const id of [older.id, paid.id]) expect((await request(`/orders/${id}`)).body.status).not.toBe('CANCELLED_STOCK_CONFLICT');
  await assertInventoryConsistent();
});

test('parallel reverse multi-item POS batches and online lifecycle preserve inventory', async () => {
  await storeFixture({ A: 8, B: 8 });
  const victims = await Promise.all(Array.from({ length: 4 }, () => order([{ sku: 'A', qty: 1 }, { sku: 'B', qty: 1 }], true)));
  const outcomes = await Promise.all([
    ...Array.from({ length: 8 }, (_, i) => sync(batch([txn(i % 2 ? [item('B'), item('A')] : [item('A'), item('B')])]))),
    ...victims.map((o, i) => request(`/orders/${o.id}/${i % 2 ? 'cancel' : 'fulfill'}`, {})),
  ]);
  expect(outcomes.slice(0, 8).flat().every((r) => r.status === 'ACCEPTED')).toBe(true);
  expect(outcomes.slice(8).every((r) => [200, 409].includes(r.status))).toBe(true);
  await assertInventoryConsistent();
});

test('parallel overlapping victim SKU sets release all rows in global inventory order', async () => {
  await storeFixture({ A: 1, B: 1, C: 1 });
  await order([{ sku: 'A', qty: 1 }, { sku: 'B', qty: 1 }, { sku: 'C', qty: 1 }]);
  const results = (await Promise.all([sync(batch([txn([item('B'), item('A')])])), sync(batch([txn([item('C'), item('B')])]))])).flat();
  expect(results.every((r) => r.status === 'ACCEPTED')).toBe(true);
  expect(results.reduce((n, r) => n + r.conflicts.length, 0)).toBe(1);
  await assertInventoryConsistent();
});

test('idempotency is device-scoped and changed valid payload replays original result', async () => {
  await storeFixture({ A: 4 });
  const payload = batch();
  const [first] = await sync(payload);
  const changed = structuredClone(payload);
  changed.transactions[0].items[0].qty = 3;
  changed.transactions[0].totalAmount = 300;
  expect((await sync(changed))[0]).toMatchObject({ status: 'DUPLICATE', result: first.result });
  expect((await sync({ ...payload, deviceId: 'POS-B' }))[0].status).toBe('ACCEPTED');
  expect(await stock()).toMatchObject({ available: 2 });
  await assertInventoryConsistent();
});

test('missing inventory is treated as zero and leaves a consistent discrepancy audit', async () => {
  await storeFixture({ A: 0 });
  await removeEmptyInventory();
  expect((await sync(batch()))[0]).toMatchObject({ status: 'ACCEPTED', stockAdjustments: [{ sku: 'A', requested: 1, deducted: 0, shortfall: 1 }] });
  expect(await stock()).toMatchObject({ available: 0, reserved: 0 });
  await assertInventoryConsistent();
});

test('failed fast multi-item attempt rolls back earlier deductions before cancelling reservations', async () => {
  await storeFixture({ A: 2, B: 1 });
  const victim = await order([{ sku: 'B', qty: 1 }]);
  const [result] = await sync(batch([txn([item('B'), item('A')])]));
  expect(result.status).toBe('ACCEPTED');
  expect(result.conflicts.map((c) => c.orderId)).toEqual([victim.id]);
  expect(await stock()).toMatchObject({ available: 1 });
  expect(await stock('B')).toMatchObject({ available: 0, reserved: 0 });
  expect((await movements()).filter((m) => m.reason === 'POS_SALE')).toHaveLength(2);
  await assertInventoryConsistent();
});

test('unknown SKU rolls back its claim and a corrected retry can be accepted', async () => {
  await storeFixture({ A: 2 });
  const bad = txn([item('MISSING')]);
  const [result, good] = await sync(batch([bad, txn()]));
  expect(result).toMatchObject({ status: 'REJECTED', error: { code: 'VALIDATION_ERROR' } });
  expect(good.status).toBe('ACCEPTED');
  expect((await sync(batch([txn([item()], { clientTxnId: bad.clientTxnId })])))[0].status).toBe('ACCEPTED');
  expect(await posState()).toMatchObject({ transactions: 2 });
  await assertInventoryConsistent();
});

test('distinct parallel sales sharing one serial record one SOLD history but both physical quantities', async () => {
  await storeFixture({ A: 1 });
  const serial = await serialFixture();
  const results = (await Promise.all(Array.from({ length: 2 }, () => sync(batch([txn([item('A', 1, { serials: [serial] })])]))))).flat();
  expect(results.every((r) => r.status === 'ACCEPTED')).toBe(true);
  expect(results.flatMap((r) => r.serialIssues)).toEqual([{ serial, code: 'ALREADY_SOLD' }]);
  expect(await posState()).toMatchObject({ transactions: 2, sales: 1 });
  expect(await stock()).toMatchObject({ available: 0 });
  await assertInventoryConsistent();
});

test('POS validation keeps money exact and rejects invalid shapes without side effects', async () => {
  await storeFixture({ A: 1 });
  for (const invalid of [batch([], {}), batch(Array.from({ length: 201 }, () => txn())), { transactions: [txn()] }]) {
    expect((await request('/pos/sync', invalid)).status).toBe(400);
  }
  for (const invalid of [txn([item(), item()]), txn([item('A', 1, { serials: ['X', 'Y'] })]),
    txn([item()], { totalAmount: 99 }), txn([item()], { occurredAt: 'invalid' }),
    txn([item()], { totalAmount: '9223372036854775808' }), txn([item()], { totalAmount: 'abc' }),
    txn([item('A', 1, { unitPrice: 'invalid' })], { totalAmount: 100 }), txn([item()], { totalAmount: 1.5 })]) {
    expect((await sync(batch([invalid])))[0]).toMatchObject({ status: 'REJECTED', error: { code: 'VALIDATION_ERROR' } });
  }
  const [exact] = await sync(batch([txn([item('A', 1, { unitPrice: '9007199254740993' })], { totalAmount: '9007199254740993' })]));
  expect(exact.status).toBe('ACCEPTED');
  await assertInventoryConsistent();
});

test('POS sync requires the configured API key', async () => {
  await server.close();
  server = await startServer(createApp({ apiKey: 'pos-secret' }));
  expect((await request('/pos/sync', batch())).status).toBe(401);
  const response = await fetch(`${server.url}/pos/sync`, { method: 'POST', headers: {
    'content-type': 'application/json', 'x-api-key': 'pos-secret' }, body: JSON.stringify(batch()) });
  expect(response.status).toBe(200);
  expect((await response.json()).results[0].status).toBe('REJECTED');
});
