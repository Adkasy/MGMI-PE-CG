import { requireSuccess } from './api.js';

export const demoSku = 'SKU-DEMO-001';

export async function stock(api, sku, locationCode) {
  const data = requireSuccess(await api(`/inventory/${encodeURIComponent(sku)}`));
  const row = data.locations.find((location) => location.locationCode === locationCode);
  if (!row) throw new Error(`Fixture ${sku}/${locationCode} is missing. Run npm run seed.`);
  return row;
}

export async function runRace(api, sku) {
  const before = await stock(api, sku, 'DEMO_RACE');
  if (before.available !== 1 || before.reserved !== 0 || before.quarantine !== 0) {
    throw new Error(`Initial stock must be 1/0/0: available ${before.available}, reserved ${before.reserved}, quarantine ${before.quarantine}. Cancel the previous demo order or complete expiry through the API.`);
  }
  // Each request is a different order; all ten fetches start before awaiting results.
  const responses = await Promise.all(Array.from({ length: 10 }, async () => {
    try {
      return await api('/orders', { body: { channel: 'D2C', locationCode: 'DEMO_RACE', items: [{ sku, qty: 1 }] } });
    } catch (error) {
      return { status: 'NETWORK_ERROR', ok: false, data: { error: { code: error.message } } };
    }
  }));
  return { before, responses };
}

export function createPosBatch(serial = '') {
  return {
    deviceId: 'BROWSER-DEMO-POS', storeCode: 'DEMO_POS', transactions: [{
      clientTxnId: crypto.randomUUID(), occurredAt: new Date().toISOString(), paymentMethod: 'CASH', totalAmount: '450000',
      items: [{ sku: demoSku, qty: 1, unitPrice: '450000', ...(serial.trim() ? { serials: [serial.trim()] } : {}) }],
    }],
  };
}

export async function runPos(api, batch, onProgress) {
  const before = await stock(api, demoSku, 'DEMO_POS');
  // Replaying an existing batch is safe even when the first request's response was lost.
  const first = requireSuccess(await api('/pos/sync', { body: batch }));
  onProgress({ before, first });
  const second = requireSuccess(await api('/pos/sync', { body: batch }));
  onProgress({ before, first, second });
  const after = await stock(api, demoSku, 'DEMO_POS');
  return { before, first, second, after };
}
