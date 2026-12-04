import { request, requireSuccess } from './api.js';
import { runRace, runPos, createPosBatch, stock, demoSku } from './simulations.js';
import { parseSeedSerials, fillSeedSerial } from './presentation.js';
import { showMessage as show, renderCheck, renderClaim, renderRace as showRace, renderPos, renderSeedList } from './results.js';

const element = (id) => document.getElementById(id);
const api = (path, options = {}) => request(path, { ...options, apiKey: element('api-key').value.trim() });
let winningOrder;
let posBatch;
let checkedSerial;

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

element('check-form').addEventListener('submit', (event) => {
  event.preventDefault();
  void busy('check-form', 'check-result', async () => {
    const region = element('region').value;
    const result = requireSuccess(await request('/serials/check', { body: {
      serial: element('serial').value, deviceId: 'browser-demo-consumer',
      ...(region ? { region, locationSource: 'DECLARED' } : {}),
    } }));
    checkedSerial = element('serial').value.trim();
    element('claim-serial').value = checkedSerial;
    element('claim-button').disabled = result.result !== 'REGISTERED';
    renderCheck(result);
  });
});

element('claim-form').addEventListener('submit', (event) => {
  event.preventDefault();
  void busy('claim-form', 'claim-result', async () => {
    const serial = element('claim-serial').value;
    const result = requireSuccess(await request('/serials/claim', { body: {
      serial, deviceId: 'browser-demo-consumer',
    } }));
    if (checkedSerial && serial.trim().toUpperCase() === checkedSerial.trim().toUpperCase()) {
      element('claim-button').disabled = result.result === 'CLAIMED' || result.result === 'ALREADY_CLAIMED';
    }
    renderClaim(result);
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
        responses,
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
      let latest;
      try {
        const result = await runPos(api, posBatch, (progress) => {
          latest = progress;
          renderPos(progress, posBatch);
        });
        renderPos(result, posBatch);
      } catch (error) {
        if (!latest) throw error;
        renderPos({ ...latest, processingError: error.message }, posBatch);
      }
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


function selectSeedSerial(serial) {
  try {
    fillSeedSerial(serial, element('serial'), element('pos-serial'));
    element('claim-serial').value = serial;
    element('claim-button').disabled = true;
    checkedSerial = undefined;
    show('seed-status', 'Serial diisi pada form cek, claim, dan POS. Belum ada request dikirim.');
  } catch (error) { show('seed-status', error.message, true); }
}

element('seed-form').addEventListener('submit', (event) => {
  event.preventDefault();
  try {
    const rows = parseSeedSerials(element('seed-json').value);
    renderSeedList(rows, selectSeedSerial);
    show('seed-status', 'Data dibaca. Pilih serial DEMO_POS untuk mengisi form.');
  } catch (error) { show('seed-status', error.message, true); }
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
