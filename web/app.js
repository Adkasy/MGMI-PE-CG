import { request, requireSuccess } from './api.js';
import { runRace, runPos, createPosBatch, stock, demoSku } from './simulations.js';

const element = (id) => document.getElementById(id);
const api = (path, options = {}) => request(path, { ...options, apiKey: element('api-key').value.trim() });
let winningOrder;
let posBatch;

function show(id, value, error = false, summary) {
  const node = element(id);
  node.textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  node.classList.toggle('error', error);
  const heading = element(`${id}-summary`);
  if (!heading) return;
  const status = typeof value === 'object' ? value.result : undefined;
  const tone = error || status === 'UNKNOWN' ? 'danger' : summary?.tone ?? (status === 'AUTHENTIC' ? 'success' : status ? 'warning' : 'neutral');
  const badge = document.createElement('span');
  badge.className = `badge ${tone}`;
  badge.textContent = error ? 'Error' : status ?? (tone === 'success' ? 'Selesai' : tone === 'warning' ? 'Perhatian' : 'Info');
  const text = summary?.text ?? (status ? `Kelayakan klaim: ${value.loyaltyEligible ? 'Ya' : 'Tidak'}` : value.message ?? node.textContent.split('\n')[0]);
  heading.replaceChildren(badge, document.createTextNode(` ${text}`));
}

const buckets = (row) => `available ${row.available} / reserved ${row.reserved} / quarantine ${row.quarantine}`;

function showRace(summary) {
  const lines = [`Sukses: ${summary.success} | Gagal: ${summary.failed}`, `Sebelum: ${buckets(summary.before)}`];
  if (summary.after) lines.push(`Sesudah: ${buckets(summary.after)}`);
  if (summary.stockReadError) lines.push(`Gagal membaca stok akhir: ${summary.stockReadError}`);
  lines.push('', ...summary.requests.map((row) => `#${row.request}: ${row.http} ${row.orderId ?? row.error ?? ''}`));
  show('race-result', lines.join('\n'), false, {
    text: `${summary.success} sukses · ${summary.failed} gagal${summary.after ? ` · ${buckets(summary.after)}` : ''}`,
    tone: summary.success === 1 && !summary.stockReadError ? 'success' : 'warning',
  });
}

function showPos(result) {
  const lines = [`deviceId: ${posBatch.deviceId}`, `clientTxnId: ${posBatch.transactions[0].clientTxnId}`,
    `Sebelum: ${buckets(result.before)}`, `Kirim 1: ${result.first.results[0].status}`];
  if (result.second) lines.push(`Kirim 2: ${result.second.results[0].status}`);
  if (result.after) lines.push(`Sesudah: ${buckets(result.after)}`);
  lines.push('', `Hasil 1: ${JSON.stringify(result.first.results[0].result ?? result.first.results[0].error)}`);
  if (result.second) lines.push(`Hasil 2: ${JSON.stringify(result.second.results[0].result ?? result.second.results[0].error)}`);
  show('pos-result', lines.join('\n'), false, {
    text: `${result.first.results[0].status}${result.second ? ` → ${result.second.results[0].status}` : ''}${result.after ? ` · Available ${result.before.available} → ${result.after.available}` : ''}`,
    tone: result.first.results[0].status === 'REJECTED' || result.second?.results[0].status === 'REJECTED' ? 'danger' : 'warning',
  });
}

async function busy(formId, resultId, action) {
  const form = element(formId);
  if (form.dataset.busy) return;
  form.dataset.busy = 'true';
  const controls = [...form.elements];
  controls.forEach((control) => { control.disabled = true; });
  show(resultId, 'Memproses…');
  try { await action(); }
  catch (error) { show(resultId, error.message, true); }
  finally {
    controls.forEach((control) => { control.disabled = false; });
    delete form.dataset.busy;
  }
}

element('verify-form').addEventListener('submit', (event) => {
  event.preventDefault();
  void busy('verify-form', 'verify-result', async () => {
    const region = element('region').value;
    const result = requireSuccess(await request('/serials/verify', { body: {
      serial: element('serial').value, deviceId: 'browser-demo-consumer',
      ...(region ? { region, locationSource: 'DECLARED' } : {}),
    } }));
    show('verify-result', result);
  });
});

element('race-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (element('cancel-race').dataset.busy) return;
  void busy('race-form', 'race-result', async () => {
    element('cancel-race').disabled = true;
    try {
      const sku = element('race-sku').value;
      const { before, responses } = await runRace(api, sku);
      const winners = responses.filter((response) => response.status === 201);
      if (winners.length === 1) winningOrder = winners[0].data.id;
      const summary = {
        before, success: winners.length, failed: responses.length - winners.length,
        requests: responses.map((response, i) => ({ request: i + 1, http: response.status,
          orderId: response.data.id, error: response.data.error?.code })),
      };
      showRace(summary);
      try { summary.after = await stock(api, sku, 'DEMO_RACE'); }
      catch (error) { summary.stockReadError = error.message; }
      showRace(summary);
    } finally { element('cancel-race').disabled = !winningOrder; }
  });
});

element('cancel-race').addEventListener('click', async () => {
  const button = element('cancel-race');
  if (!winningOrder || button.dataset.busy || element('race-form').dataset.busy) return;
  button.dataset.busy = 'true'; button.disabled = true;
  try {
    requireSuccess(await api(`/orders/${encodeURIComponent(winningOrder)}/cancel`, { body: {} }));
    winningOrder = undefined;
    show('race-result', { message: 'Order demo dibatalkan. Stok siap untuk race berikutnya.', stock: await stock(api, demoSku, 'DEMO_RACE') });
  } catch (error) { show('race-result', error.message, true); }
  finally { delete button.dataset.busy; button.disabled = !winningOrder; }
});

element('pos-form').addEventListener('submit', (event) => {
  event.preventDefault();
  void busy('pos-form', 'pos-result', async () => {
    element('new-pos').disabled = true;
    try {
      posBatch ??= createPosBatch(element('pos-serial').value);
      element('pos-serial').readOnly = true;
      const result = await runPos(api, posBatch, showPos);
      showPos(result);
    } finally { element('new-pos').disabled = false; }
  });
});
element('new-pos').addEventListener('click', () => {
  if (element('pos-form').dataset.busy) return;
  posBatch = undefined;
  element('pos-serial').value = '';
  element('pos-serial').readOnly = false;
  show('pos-result', 'Transaksi baru siap. Klik kirim untuk menjual satu unit lagi.');
});

function table(id, columns, rows) {
  const table = document.createElement('table');
  const head = table.createTHead().insertRow();
  for (const [, label] of columns) {
    const cell = document.createElement('th'); cell.scope = 'col'; cell.textContent = label; head.append(cell);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const [key] of columns) {
      const cell = tr.insertCell();
      if (key === 'alert' || key === 'flagged') {
        const badge = document.createElement('span');
        const tone = key === 'alert' ? ({ OK: 'success', LOW: 'warning', CRITICAL: 'danger' }[row[key]] ?? 'neutral') : row[key] ? 'warning' : 'success';
        badge.className = `badge ${tone}`;
        badge.textContent = key === 'flagged' ? (row[key] ? 'Perlu ditinjau' : 'Tidak ditandai') : String(row[key]);
        cell.append(badge);
      } else cell.textContent = String(row[key] ?? '—');
    }
  }
  element(id).replaceChildren(rows.length ? table : document.createTextNode('Belum ada data.'));
}

element('command-form').addEventListener('submit', (event) => {
  event.preventDefault();
  void busy('command-form', 'command-status', async () => {
    for (const id of ['inventory-table', 'totals-table', 'doi-table', 'distribution-table']) element(id).replaceChildren();
    const query = new URLSearchParams({ sku: element('command-sku').value.trim(), locationCode: element('command-location').value.trim(), windowDays: element('window-days').value });
    // Independent reports render separately so a missing DOI row does not hide other reports.
    const reports = await Promise.allSettled([
      api('/command/inventory').then(requireSuccess).then((data) => {
        const buckets = [['available', 'Available'], ['reserved', 'Reserved'], ['quarantine', 'Quarantine']];
        table('inventory-table', [['sku', 'SKU'], ['locationCode', 'Lokasi'], ...buckets], data.locations);
        table('totals-table', [['sku', 'SKU'], ...buckets], data.totals);
      }),
      api(`/command/days-of-inventory?${query}`).then(requireSuccess).then((data) => {
        table('doi-table', [['sku', 'SKU'], ['locationCode', 'Lokasi'], ['available', 'Available'], ['windowDays', 'Hari'], ['outflow', 'Outflow'], ['avgDailyOutflow', 'Rata-rata/hari'], ['daysOfInventory', 'DOI'], ['alert', 'Alert']],
          [{ ...data, daysOfInventory: data.daysOfInventory === null ? '— (belum ada outflow)' : data.daysOfInventory.toFixed(2) }]);
      }),
      api('/command/distribution-anomalies').then(requireSuccess).then((data) => {
        table('distribution-table', [['name', 'Distributor'], ['region', 'Region'], ['totalGeolocatedUnits', 'Unit berlokasi'], ['mismatchedUnits', 'Mismatch'], ['mismatchRatio', 'Rasio'], ['regionMismatchTestBuys', 'Test-buy beda wilayah'], ['flagged', 'Flagged']],
          data.distributors.map((row) => ({ ...row, mismatchRatio: `${(row.mismatchRatio * 100).toFixed(1)}%` })));
      }),
    ]);
    const errors = reports.filter((report) => report.status === 'rejected').map((report) => report.reason.message);
    show('command-status', errors.length ? errors.join('\n') : `Snapshot dimuat ${new Date().toLocaleTimeString('id-ID')}. Perbarui setelah demo untuk melihat perubahan.`, errors.length > 0);
  });
});
