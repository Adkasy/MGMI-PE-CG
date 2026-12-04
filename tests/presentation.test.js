import { afterEach, expect, test, vi } from 'vitest';
import { parseSeedSerials, fillSeedSerial, jsonTokens, statusTone } from '../web/presentation.js';
import { renderPos, renderCheck, renderClaim, renderRace, renderSeedList } from '../web/results.js';

afterEach(() => vi.unstubAllGlobals());

test('seed parsing accepts printed JSON, replaces data, and keeps non-store locations distinct', () => {
  expect(parseSeedSerials(JSON.stringify({ demoSerials: [
    { location_code: 'DEMO_POS', serial: ' MG-1234-5678-ABCD ' },
    { location_code: 'DEMO_RACE', serial: 'warehouse-serial' },
  ] }))).toEqual([
    { locationCode: 'DEMO_POS', serial: 'MG-1234-5678-ABCD' },
    { locationCode: 'DEMO_RACE', serial: 'warehouse-serial' },
  ]);
  expect(parseSeedSerials('{"demoSerials":[]}')).toEqual([]);
});

test.each(['terminal text', 'null', '[]', '{}', '{"demoSerials":{}}',
  '{"demoSerials":[null]}', '{"demoSerials":[{"location_code":" ","serial":"x"}]}',
  '{"demoSerials":[{"location_code":"DEMO_POS","serial":42}]}',
])('invalid seed input is rejected: %s', (input) => {
  expect(() => parseSeedSerials(input)).toThrow();
});

test('seed selection fills both inputs without submitting or replacing a stable POS payload', () => {
  const verify = { value: 'previous' };
  const pos = { value: 'previous', readOnly: false };
  fillSeedSerial('selected', verify, pos);
  expect([verify.value, pos.value]).toEqual(['selected', 'selected']);
  pos.readOnly = true;
  expect(() => fillSeedSerial('replacement', verify, pos)).toThrow();
  expect([verify.value, pos.value]).toEqual(['selected', 'selected']);
});

test('colored JSON preserves complete two-space formatting, types, escapes, and hostile text', () => {
  const data = { nested: [{ text: '<img src=x onerror=alert(1)> "quoted"\nline', n: -1.25e30, ok: true, empty: null }] };
  const tokens = jsonTokens(data);
  expect(tokens.map((token) => token.text).join('')).toBe(JSON.stringify(data, null, 2));
  expect(new Set(tokens.map((token) => token.type))).toEqual(new Set(['key', 'string', 'number', 'boolean', 'null', 'punctuation']));
  expect(statusTone('REJECTED')).toBe('danger');
  expect(statusTone('DUPLICATE')).toBe('warning');
});

// Minimal DOM surface for checking renderer output without adding a DOM dependency.
// All database/integration tests still use the real PostgreSQL setup.
function mountResults() {
  class TextNode {
    constructor(tag = 'div') { this.tag = tag; this.children = []; this.listeners = {}; this.classList = { remove() {} }; }
    set textContent(text) { this.children = [String(text)]; }
    get textContent() { return this.children.map((child) => typeof child === 'string' ? child : child.textContent).join(''); }
    set innerHTML(_) { throw new Error('HTML interpolation is forbidden.'); }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    createTHead() { const child = new TextNode('thead'); this.append(child); return child; }
    createTBody() { const child = new TextNode('tbody'); this.append(child); return child; }
    insertRow() { const child = new TextNode('tr'); this.append(child); return child; }
    addEventListener(event, listener) { this.listeners[event] = listener; }
  }
  const elements = new Map();
  const get = (id) => {
    if (!elements.has(id)) elements.set(id, new TextNode());
    return elements.get(id);
  };
  vi.stubGlobal('document', { createElement: (tag) => new TextNode(tag), getElementById: get });
  return get;
}

const before = { available: 5, reserved: 0, quarantine: 0 };
const batch = { deviceId: 'BROWSER-DEMO-POS', transactions: [{ clientTxnId: 'long-client-id' }] };

test('POS renders statuses, stock comparison and metadata separately from full raw responses', () => {
  const get = mountResults();
  const data = { before, after: { ...before, available: 4 },
    first: { results: [{ status: 'ACCEPTED', result: { serialIssues: [], conflicts: [], stockAdjustments: [{ deducted: 1, shortfall: 0 }] } }] },
    second: { results: [{ status: 'DUPLICATE', result: { saved: true } }] } };
  renderPos(data, batch);
  const summary = get('pos-result-summary').textContent;
  expect(summary).toContain('Pengiriman 1ACCEPTED');
  expect(summary).toContain('Pengiriman 2DUPLICATE');
  expect(summary).toContain('Available54');
  expect(summary).not.toContain('long-client-id');
  expect(summary).not.toContain('Selisih stok');
  expect(get('pos-result-extra').textContent).toContain('long-client-id');
  expect(JSON.parse(get('pos-result').textContent)).toEqual({ deviceId: batch.deviceId, clientTxnId: 'long-client-id', ...data });
});

test('partial POS errors retain completed submissions and leave missing stock unknown', () => {
  const get = mountResults();
  renderPos({ before, first: { results: [{ status: 'ACCEPTED', result: { serialIssues: ['UNKNOWN_SERIAL'], stockAdjustments: [{ shortfall: 2 }] } }] }, processingError: 'Network interrupted' }, batch);
  expect(get('pos-result-summary').textContent).toContain('Pengiriman 2—');
  expect(get('pos-result-summary').textContent).toContain('Available5—');
  expect(get('pos-result-summary').textContent).toContain('Network interrupted');
  expect(get('pos-result-summary').textContent).toContain('Masalah serial: 1');
  expect(get('pos-result-summary').textContent).toContain('Selisih stok: 2 unit');
  renderPos({ before, first: { results: [{ status: 'REJECTED', error: { code: 'NOT_FOUND', message: 'Store missing' } }] } }, batch);
  expect(get('pos-result-summary').textContent).toContain('REJECTED');
  expect(get('pos-result-summary').textContent).toContain('NOT_FOUND: Store missing');
});

test('check, claim and race render labeled facts without hiding errors or interpreting conflicts as successes', () => {
  const get = mountResults();
  renderCheck({ result: 'SUSPICIOUS', product: { name: '<b>Literal product</b>', sku: 'SKU-1' }, reasons: ['DEVICE_SPREAD'] });
  expect(get('check-result-summary').textContent).toContain('<b>Literal product</b>');
  expect(get('check-result-summary').textContent).toContain('DEVICE_SPREAD');
  renderClaim({ result: 'CLAIMED', loyaltyEligible: true, product: { name: 'Demo', sku: 'SKU-1' }, reasons: [] });
  expect(get('claim-result-summary').textContent).toContain('Kelayakan klaimYa');
  renderRace({ before, success: 1, failed: 9, requests: [{ http: 201, orderId: 'winner' }, { http: 409, error: 'OUT_OF_STOCK' }], stockReadError: 'Stock unavailable' });
  expect(get('race-result-summary').textContent).toContain('Berhasil1Gagal9');
  expect(get('race-result-summary').textContent).toContain('Stock unavailable');
  expect(get('race-result-extra').textContent).toContain('OUT_OF_STOCK');
});

test('seed list replaces prior data and only offers POS entries for selection', () => {
  const get = mountResults();
  const onSelect = vi.fn();
  renderSeedList([{ locationCode: 'DEMO_RACE', serial: 'warehouse' }, { locationCode: 'DEMO_POS', serial: 'store' }], onSelect);
  const rows = get('seed-list').children;
  expect(rows[0].children.some((child) => child.tag === 'button')).toBe(false);
  rows[1].children.find((child) => child.tag === 'button').listeners.click();
  expect(onSelect).toHaveBeenCalledWith('store');
  renderSeedList([], onSelect);
  expect(get('seed-list').textContent).toBe('Tidak ada serial dalam data.');
});
