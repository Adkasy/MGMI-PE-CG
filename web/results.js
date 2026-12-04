import { jsonTokens, statusTone } from './presentation.js';

const element = (id) => document.getElementById(id);
function node(tag, text, className) {
  const result = document.createElement(tag);
  if (text !== undefined) result.textContent = String(text);
  if (className) result.className = className;
  return result;
}

function badge(text, tone = statusTone(text)) {
  return node('span', text ?? '—', `badge ${tone}`);
}

function fields(rows) {
  const list = node('dl', undefined, 'result-fields');
  for (const [label, value, monospace] of rows) {
    list.append(node('dt', label), node('dd', value ?? '—', monospace ? 'identifier' : undefined));
  }
  return list;
}

function comparison(before, after) {
  const table = node('table', undefined, 'stock-comparison');
  const header = table.createTHead().insertRow();
  for (const label of ['Bucket', 'Sebelum', 'Sesudah']) {
    const th = node('th', label); th.scope = 'col'; header.append(th);
  }
  const body = table.createTBody();
  for (const [key, label] of [['available', 'Available'], ['reserved', 'Reserved'], ['quarantine', 'Quarantine']]) {
    const row = body.insertRow();
    const th = node('th', label); th.scope = 'row'; row.append(th);
    row.append(node('td', before?.[key] ?? '—'), node('td', after?.[key] ?? '—'));
  }
  return table;
}

function rawJson(id, data) {
  element(id).replaceChildren(...jsonTokens(data).map(({ text, type }) => node('span', text, `json-${type}`)));
}

function reset(kind, data) {
  const id = `${kind}-result`;
  const summary = element(`${id}-summary`);
  summary.replaceChildren();
  summary.classList.remove('error');
  element(`${id}-extra`).replaceChildren();
  rawJson(id, data);
  return summary;
}

export function showMessage(id, value, error = false) {
  const summary = element(`${id}-summary`);
  if (!summary) {
    element(id).textContent = typeof value === 'string' ? value : value.message;
    element(id).classList.toggle('error', error);
    return;
  }
  reset(id.replace('-result', ''), value);
  summary.append(badge(error ? 'Error' : 'Info', error ? 'danger' : 'neutral'),
    node('p', typeof value === 'string' ? value : value.message));
}

function renderSerialResult(kind, data, includeEligibility = false) {
  const summary = reset(kind, data);
  summary.append(badge(data.result), fields([
    ...(includeEligibility ? [['Kelayakan klaim', data.loyaltyEligible ? 'Ya' : 'Tidak']] : []),
    ...(data.product ? [['Produk', data.product.name], ['SKU', data.product.sku]] : []),
    ['Alasan anomali', data.reasons?.length ? data.reasons.join(', ') : 'Tidak ada'],
  ]));
}

export function renderCheck(data) { renderSerialResult('check', data); }
export function renderClaim(data) { renderSerialResult('claim', data, true); }

export function renderRace(data) {
  const summary = reset('race', data);
  summary.append(fields([['Berhasil', data.success], ['Gagal', data.failed]]), comparison(data.before, data.after));
  if (data.stockReadError) summary.append(node('p', data.stockReadError, 'error'));
  const list = node('ol', undefined, 'request-list');
  for (const request of data.requests) {
    const row = node('li');
    row.append(badge(request.http, request.http === 201 ? 'success' : request.http === 409 ? 'warning' : 'danger'),
      node('span', request.orderId ?? request.error ?? '—', 'identifier'));
    list.append(row);
  }
  element('race-result-extra').append(node('h3', 'Hasil per request'), list);
}

export function renderPos(data, batch) {
  const raw = { deviceId: batch.deviceId, clientTxnId: batch.transactions[0].clientTxnId, ...data };
  const summary = reset('pos', raw);
  for (const [label, response] of [['Pengiriman 1', data.first], ['Pengiriman 2', data.second]]) {
    const row = node('div', undefined, 'delivery-status');
    row.append(node('span', label), badge(response?.results?.[0]?.status));
    summary.append(row);
  }
  summary.append(comparison(data.before, data.after));
  // ACCEPTED can still carry reconciliation issues; HTTP success is not a clean-sale verdict.
  const outcome = data.first?.results?.[0];
  const result = outcome?.result ?? outcome;
  for (const [key, label] of [['serialIssues', 'Masalah serial'], ['conflicts', 'Konflik order']]) {
    if (result?.[key]?.length) summary.append(node('p', `${label}: ${result[key].length}. Lihat JSON mentah.`, 'result-warning'));
  }
  const shortfall = result?.stockAdjustments?.reduce((sum, adjustment) => sum + (adjustment.shortfall ?? 0), 0) ?? 0;
  if (shortfall > 0) summary.append(node('p', `Selisih stok: ${shortfall} unit. Lihat JSON mentah.`, 'result-warning'));
  for (const response of [data.first, data.second]) {
    const error = response?.results?.[0]?.error;
    if (error) summary.append(node('p', `${error.code ?? 'REJECTED'}: ${error.message ?? 'Transaction rejected.'}`, 'error'));
  }
  if (data.processingError) summary.append(node('p', data.processingError, 'error'));
  element('pos-result-extra').append(fields([
    ['deviceId', raw.deviceId, true], ['clientTxnId', raw.clientTxnId, true],
  ]));
}

export function renderSeedList(rows, onSelect) {
  const list = element('seed-list');
  list.replaceChildren();
  if (!rows.length) { list.textContent = 'Tidak ada serial dalam data.'; return; }
  for (const row of rows) {
    const item = node('div', undefined, 'seed-row');
    item.append(node('span', row.locationCode, 'chip'), node('code', row.serial));
    if (row.locationCode === 'DEMO_POS') {
      const button = node('button', 'Gunakan Serial', 'secondary');
      button.type = 'button'; button.addEventListener('click', () => onSelect(row.serial));
      item.append(button);
    }
    list.append(item);
  }
}
