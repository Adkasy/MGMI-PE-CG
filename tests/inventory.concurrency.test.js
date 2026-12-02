import { afterEach, beforeEach, expect, test } from 'vitest';
import { randomInt, randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { startServer, assertInventoryConsistent } from './helpers.js';
import { stockFixture, expireFixture, expireAllFixtures, counts } from './repo.js';

let server;
beforeEach(async () => { server = await startServer(createApp({ apiKey: '' })); });
afterEach(async () => { await server.close(); });

async function request(path, body, headers = {}) {
  const response = await fetch(`${server.url}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
const create = (items = [{ sku: 'A', qty: 1 }], extra = {}, headers) =>
  request('/orders', { channel: 'D2C', items, ...extra }, headers);
const pay = (id, paymentRef = randomUUID(), amount = 100) => request(`/orders/${id}/pay`, { paymentRef, amount });
const action = (id, name) => request(`/orders/${id}/${name}`, {});
const inventory = async (sku = 'A') => (await request(`/inventory/${sku}`)).body.locations[0];
const order = async (id) => (await request(`/orders/${id}`)).body;

test.each([[1, 10], [5, 20]])('stock %i with %i parallel orders never oversells', async (stock, concurrency) => {
  await stockFixture({ A: stock });
  const results = await Promise.all(Array.from({ length: concurrency }, () => create()));
  expect(results.filter((r) => r.status === 201)).toHaveLength(stock);
  const failures = results.filter((r) => r.status !== 201);
  expect(failures).toHaveLength(concurrency - stock);
  for (const failure of failures) {
    expect(failure.status).toBe(409);
    expect(failure.body.error.code).toBe('OUT_OF_STOCK');
  }
  expect(await inventory()).toMatchObject({ available: 0, reserved: stock });
  await assertInventoryConsistent();
});

test('random quantities 1-3 in parallel cannot reserve more than ten', async () => {
  await stockFixture({ A: 10 });
  const quantities = Array.from({ length: 20 }, () => randomInt(1, 4));
  const results = await Promise.all(quantities.map((qty) => create([{ sku: 'A', qty }])));
  const reserved = results.reduce((sum, result, i) => sum + (result.status === 201 ? quantities[i] : 0), 0);
  expect(reserved).toBeLessThanOrEqual(10);
  expect(results.every((r) => [201, 409].includes(r.status))).toBe(true);
  expect(await inventory()).toMatchObject({ available: 10 - reserved, reserved });
  await assertInventoryConsistent();
});

test('five parallel requests sharing Idempotency-Key reserve exactly once', async () => {
  await stockFixture({ A: 5 });
  const results = await Promise.all(Array.from({ length: 5 }, () => create(undefined, {}, { 'Idempotency-Key': 'same' })));
  expect(results.filter((r) => r.status === 201)).toHaveLength(1);
  expect(results.filter((r) => r.status === 200 && r.body.idempotentReplay)).toHaveLength(4);
  expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
  expect(await counts()).toMatchObject({ orders: 1, reservations: 1 });
  await assertInventoryConsistent();
});

test('lazy expiry releases stock and a late payment commits REFUND_REQUIRED without touching new stock', async () => {
  await stockFixture();
  const old = (await create()).body;
  await expireFixture(old.id);
  expect((await create()).status).toBe(201);
  expect((await order(old.id)).status).toBe('EXPIRED');
  const before = await inventory();
  const late = await pay(old.id, 'late');
  expect(late.status).toBe(409);
  expect(late.body.error).toMatchObject({ code: 'RESERVATION_EXPIRED', details: { refundRequired: true, payment: { status: 'REFUND_REQUIRED' } } });
  expect(await order(old.id)).toMatchObject({ refundRequired: true, payments: [{ paymentRef: 'late', status: 'REFUND_REQUIRED' }] });
  expect(await inventory()).toEqual(before);
  expect(await pay(old.id, 'late')).toEqual(late);
  await assertInventoryConsistent();
});

test('three parallel payments with one paymentRef capture exactly once', async () => {
  await stockFixture();
  const created = (await create()).body;
  const results = await Promise.all(Array.from({ length: 3 }, () => pay(created.id, 'payment')));
  expect(results.every((r) => r.status === 200)).toBe(true);
  expect(results[1]).toEqual(results[0]);
  expect(results[2]).toEqual(results[0]);
  expect(await counts()).toMatchObject({ payments: 1 });
  expect(await order(created.id)).toMatchObject({ status: 'PAID', payments: [{ status: 'CAPTURED' }] });
  await assertInventoryConsistent();
});

test('opposite multi-item ordering in repeated parallel pairs never leaks deadlocks', async () => {
  await stockFixture({ A: 10, B: 10 });
  for (let i = 0; i < 10; i += 1) {
    const results = await Promise.all([
      create([{ sku: 'A', qty: 1 }, { sku: 'B', qty: 1 }]),
      create([{ sku: 'B', qty: 1 }, { sku: 'A', qty: 1 }]),
    ]);
    expect(results.every((r) => [201, 409].includes(r.status))).toBe(true);
  }
  expect(await inventory()).toMatchObject({ available: 0, reserved: 10 });
  await assertInventoryConsistent();
});

test('parallel duplicate marketplace externalOrderId creates one paid order', async () => {
  await stockFixture({ A: 5 });
  const results = await Promise.all(Array.from({ length: 5 }, () => create(undefined, { channel: 'SHOPEE', externalOrderId: 'shopee-1' })));
  expect(results.filter((r) => r.status === 201)).toHaveLength(1);
  expect(results.filter((r) => r.status === 200)).toHaveLength(4);
  expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
  expect(results[0].body).toMatchObject({ status: 'PAID', reserveExpiresAt: null });
  expect(await counts()).toMatchObject({ orders: 1, reservations: 1 });
  await assertInventoryConsistent();
});

test('marketplace oversell rolls back partial reservations and ledger with SAVEPOINT', async () => {
  await stockFixture({ A: 5, B: 0 });
  const result = await create([{ sku: 'A', qty: 2 }, { sku: 'B', qty: 1 }], { channel: 'TOKOPEDIA', externalOrderId: 'oversold' });
  expect(result.status).toBe(201);
  expect(result.body).toMatchObject({ status: 'OVERSOLD_REFUND_REQUIRED', refundRequired: true, totalAmount: '300' });
  expect(result.body.items).toHaveLength(2);
  expect(await inventory()).toMatchObject({ available: 5, reserved: 0 });
  expect(await counts()).toMatchObject({ orders: 1, reservations: 0 });
  await assertInventoryConsistent();
});

test('order pay fulfill lifecycle and paid cancellation preserve all bucket balances', async () => {
  await stockFixture({ A: 5 });
  const first = (await create()).body;
  expect((await pay(first.id)).status).toBe(200);
  expect((await action(first.id, 'fulfill')).body.status).toBe('FULFILLED');
  const second = (await create()).body;
  await pay(second.id);
  expect((await action(second.id, 'cancel')).body).toMatchObject({ status: 'CANCELLED', refundRequired: true });
  expect(await inventory()).toMatchObject({ available: 4, reserved: 0 });
  await assertInventoryConsistent();
});

test('D2C multi-item failure rolls back order, reservations, and movements', async () => {
  await stockFixture({ A: 5, B: 0 });
  expect((await create([{ sku: 'A', qty: 2 }, { sku: 'B', qty: 1 }])).status).toBe(409);
  expect(await counts()).toMatchObject({ orders: 0, reservations: 0 });
  expect(await inventory()).toMatchObject({ available: 5, reserved: 0 });
  await assertInventoryConsistent();
});

test('parallel distinct payment references on one order capture one and refund the others', async () => {
  await stockFixture();
  const created = (await create()).body;
  const results = await Promise.all(['p1', 'p2', 'p3'].map((ref) => pay(created.id, ref)));
  expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  expect(results.filter((r) => r.status === 409 && r.body.error.code === 'ORDER_NOT_PAYABLE')).toHaveLength(2);
  const paid = await order(created.id);
  expect(paid.refundRequired).toBe(true);
  expect(paid.payments.filter((p) => p.status === 'CAPTURED')).toHaveLength(1);
  expect(paid.payments.filter((p) => p.status === 'REFUND_REQUIRED')).toHaveLength(2);
  await assertInventoryConsistent();
});

test('one paymentRef cannot pay two different orders in parallel', async () => {
  await stockFixture({ A: 2 });
  const first = (await create()).body;
  const second = (await create()).body;
  const results = await Promise.all([pay(first.id, 'shared'), pay(second.id, 'shared')]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(results.find((r) => r.status === 409).body.error.code).toBe('CONFLICT');
  expect(await counts()).toMatchObject({ payments: 1 });
  await assertInventoryConsistent();
});

test('parallel cancel and fulfill on a paid order consume or release its reservation once', async () => {
  await stockFixture();
  const created = (await create()).body;
  await pay(created.id);
  const results = await Promise.all([action(created.id, 'cancel'), action(created.id, 'fulfill')]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await inventory()).reserved).toBe(0);
  await assertInventoryConsistent();
});

test('parallel pay and cancel leave no reserved stock and preserve payment outcome', async () => {
  await stockFixture();
  const created = (await create()).body;
  const [payment, cancelled] = await Promise.all([pay(created.id), action(created.id, 'cancel')]);
  expect([200, 409]).toContain(payment.status);
  expect(cancelled.status).toBe(200);
  expect(await order(created.id)).toMatchObject({ status: 'CANCELLED', refundRequired: true });
  expect(await inventory()).toMatchObject({ available: 1, reserved: 0 });
  await assertInventoryConsistent();
});

test('parallel expiry jobs and late payment release a multi-item reservation once', async () => {
  await stockFixture({ A: 2, B: 2 });
  const created = (await create([{ sku: 'B', qty: 1 }, { sku: 'A', qty: 1 }])).body;
  await expireFixture(created.id);
  const results = await Promise.all([
    request('/internal/jobs/expire-reservations', {}), request('/internal/jobs/expire-reservations', {}), pay(created.id, 'late-job', 200),
  ]);
  expect(results[0].status).toBe(200);
  expect(results[1].status).toBe(200);
  expect(results[2].status).toBe(409);
  expect(results[2].body.error.code).toBe('RESERVATION_EXPIRED');
  expect(await inventory()).toMatchObject({ available: 2, reserved: 0 });
  expect(await inventory('B')).toMatchObject({ available: 2, reserved: 0 });
  await assertInventoryConsistent();
});

test('lazy expiry includes the full multi-item order before competing new orders reserve', async () => {
  await stockFixture({ A: 2, B: 2 });
  const old = (await create([{ sku: 'A', qty: 2 }, { sku: 'B', qty: 2 }])).body;
  await expireFixture(old.id);
  const results = await Promise.all([create([{ sku: 'B', qty: 2 }]), create([{ sku: 'A', qty: 2 }])]);
  expect(results.map((r) => r.status)).toEqual([201, 201]);
  expect((await order(old.id)).status).toBe('EXPIRED');
  await assertInventoryConsistent();
});

test('parallel quarantine and reserve cannot take the same last unit', async () => {
  await stockFixture();
  const results = await Promise.all([create(), request('/inventory/quarantine', { sku: 'A', locationCode: 'CENTRAL_WH', qty: 1, reason: 'Damaged' })]);
  expect(results.filter((r) => [200, 201].includes(r.status))).toHaveLength(1);
  expect(results.filter((r) => r.status === 409)).toHaveLength(1);
  await assertInventoryConsistent();
});

test('quarantine and release-quarantine enforce source guard and expose ATP with safety buffer', async () => {
  await stockFixture({ A: 5 });
  expect(await inventory()).toMatchObject({ atp: 5, marketplaceAtp: 3 });
  const body = { sku: 'A', locationCode: 'CENTRAL_WH', qty: 4, reason: 'Quality check' };
  expect((await request('/inventory/quarantine', body)).status).toBe(200);
  expect(await inventory()).toMatchObject({ available: 1, quarantine: 4, atp: 1, marketplaceAtp: 0 });
  expect((await request('/inventory/quarantine', body)).status).toBe(409);
  expect((await request('/inventory/release-quarantine', body)).status).toBe(200);
  expect((await request('/inventory/release-quarantine', body)).status).toBe(409);
  await assertInventoryConsistent();
});

test('job expires at most 100 orders per call and can be repeated safely', async () => {
  await stockFixture({ A: 101 });
  for (let i = 0; i < 101; i += 1) {
    expect((await create()).status).toBe(201);
  }
  await expireAllFixtures();
  expect((await request('/internal/jobs/expire-reservations', {})).body).toEqual({ expired: 100 });
  expect((await request('/internal/jobs/expire-reservations', {})).body).toEqual({ expired: 1 });
  expect((await request('/internal/jobs/expire-reservations', {})).body).toEqual({ expired: 0 });
  await assertInventoryConsistent();
});

test('validation rejects invalid orders, amounts, identifiers, and missing resources', async () => {
  await stockFixture();
  for (const items of [[], [{ sku: 'A', qty: 0 }], [{ sku: 'A', qty: 1.5 }], [{ sku: 'A', qty: 2147483648 }],
    [{ sku: 'A', qty: 1 }, { sku: 'A', qty: 1 }], Array.from({ length: 21 }, (_, i) => ({ sku: String(i), qty: 1 }))]) {
    expect((await create(items)).status).toBe(400);
  }
  expect((await create(undefined, { channel: 'SHOPEE' })).status).toBe(400);
  expect((await create(undefined, { alreadyPaid: true })).status).toBe(400);
  expect((await create(undefined, { locationCode: 'MISSING' })).status).toBe(404);
  expect((await create([{ sku: 'MISSING', qty: 1 }])).status).toBe(404);
  expect((await request('/inventory/MISSING')).status).toBe(404);
  expect((await request('/orders/invalid')).status).toBe(400);
  expect((await request(`/orders/${randomUUID()}`)).status).toBe(404);
  const created = (await create()).body;
  for (const amount of [99, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '9223372036854775808', 'no']) {
    expect((await pay(created.id, randomUUID(), amount)).status).toBe(400);
  }
  expect(await counts()).toMatchObject({ payments: 0 });
  await assertInventoryConsistent();
});

test('bigint money remains exact in order totals and payment responses', async () => {
  await stockFixture({ A: 2 }, 'CENTRAL_WH', '9007199254740993');
  const created = (await create([{ sku: 'A', qty: 2 }])).body;
  expect(created.totalAmount).toBe('18014398509481986');
  const paid = await pay(created.id, 'big', created.totalAmount);
  expect(paid.status).toBe(200);
  expect(paid.body.payment.amount).toBe(created.totalAmount);
  await assertInventoryConsistent();
});

test('order and captured payment replay remain safe after fulfillment', async () => {
  await stockFixture({ A: 2 });
  const created = (await create(undefined, {}, { 'Idempotency-Key': 'lifecycle-key' })).body;
  const originalPayment = await pay(created.id, 'lifecycle-payment');
  await action(created.id, 'fulfill');
  expect(await pay(created.id, 'lifecycle-payment')).toEqual(originalPayment);
  const replay = await create(undefined, {}, { 'Idempotency-Key': 'lifecycle-key' });
  expect(replay.status).toBe(200);
  expect(replay.body).toMatchObject({ id: created.id, status: 'FULFILLED', idempotentReplay: true });
  expect(await counts()).toMatchObject({ orders: 1, payments: 1, reservations: 1 });
  await assertInventoryConsistent();
});

test('refund payment replay preserves its original outcome after paid cancellation', async () => {
  await stockFixture();
  const created = (await create()).body;
  await pay(created.id, 'captured');
  const refund = await pay(created.id, 'second-payment');
  await action(created.id, 'cancel');
  expect(await pay(created.id, 'second-payment')).toEqual(refund);
  await assertInventoryConsistent();
});

test('pending cancellation releases once and invalid fulfill cannot change stock', async () => {
  await stockFixture();
  const created = (await create()).body;
  expect((await action(created.id, 'fulfill')).status).toBe(409);
  expect((await action(created.id, 'cancel')).body).toMatchObject({ status: 'CANCELLED', refundRequired: false });
  expect((await action(created.id, 'cancel')).status).toBe(409);
  expect(await inventory()).toMatchObject({ available: 1, reserved: 0 });
  await assertInventoryConsistent();
});

test('two parallel fulfills consume the reservation exactly once', async () => {
  await stockFixture();
  const created = (await create()).body;
  await pay(created.id);
  const results = await Promise.all([action(created.id, 'fulfill'), action(created.id, 'fulfill')]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await inventory()).toMatchObject({ available: 0, reserved: 0 });
  await assertInventoryConsistent();
});

test('keys pointing to different existing orders return conflict without reserving again', async () => {
  await stockFixture({ A: 3 });
  await create(undefined, { channel: 'TIKTOK', externalOrderId: 'external-1' }, { 'Idempotency-Key': 'key-1' });
  await create(undefined, { channel: 'TIKTOK', externalOrderId: 'external-2' }, { 'Idempotency-Key': 'key-2' });
  const conflict = await create(undefined, { channel: 'TIKTOK', externalOrderId: 'external-2' }, { 'Idempotency-Key': 'key-1' });
  expect(conflict.status).toBe(409);
  expect(conflict.body.error.code).toBe('CONFLICT');
  expect(await counts()).toMatchObject({ orders: 2, reservations: 2 });
  await assertInventoryConsistent();
});

test('lazy expiry processes more than the job limit before reserving a large order', async () => {
  await stockFixture({ A: 101 });
  for (let i = 0; i < 101; i += 1) expect((await create()).status).toBe(201);
  await expireAllFixtures();
  expect((await create([{ sku: 'A', qty: 101 }])).status).toBe(201);
  expect(await inventory()).toMatchObject({ available: 0, reserved: 101 });
  await assertInventoryConsistent();
});

test('inventory and reservations stay scoped to their fulfillment location', async () => {
  await stockFixture({ A: 1 });
  await stockFixture({ A: 2 }, 'STORE_JKT_01');
  const results = await Promise.all([create(), create([{ sku: 'A', qty: 2 }], { locationCode: 'STORE_JKT_01' })]);
  expect(results.map((r) => r.status)).toEqual([201, 201]);
  const locations = (await request('/inventory/A')).body.locations;
  expect(locations).toMatchObject([
    { locationCode: 'CENTRAL_WH', available: 0, reserved: 1 },
    { locationCode: 'STORE_JKT_01', available: 0, reserved: 2 },
  ]);
  await assertInventoryConsistent();
});

test('order total exceeding PostgreSQL bigint is rejected before reserving', async () => {
  await stockFixture({ A: 2 }, 'CENTRAL_WH', '9223372036854775807');
  expect((await create([{ sku: 'A', qty: 2 }])).status).toBe(400);
  expect(await counts()).toMatchObject({ orders: 0, payments: 0, reservations: 0 });
  await assertInventoryConsistent();
});
