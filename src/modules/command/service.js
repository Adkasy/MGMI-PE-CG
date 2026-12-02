import { config } from '../../config.js';
import { NotFoundError } from '../../lib/errors.js';
import * as repo from './repo.js';

export async function getInventorySummary() {
  const locations = await repo.inventorySummary();
  const totals = new Map();
  for (const row of locations) {
    const total = totals.get(row.sku) ?? { sku: row.sku, available: 0, reserved: 0, quarantine: 0 };
    for (const bucket of ['available', 'reserved', 'quarantine']) total[bucket] += row[bucket];
    totals.set(row.sku, total);
  }
  return { locations, totals: [...totals.values()] };
}

export async function getDaysOfInventory(input) {
  const row = await repo.inventoryOutflow(input);
  if (!row) throw new NotFoundError('Inventory not found.');
  const avgDailyOutflow = row.outflow / input.windowDays;
  const daysOfInventory = avgDailyOutflow === 0 ? null : row.available / avgDailyOutflow;
  let alert = 'OK';
  if (row.available <= row.minStock || (daysOfInventory !== null && daysOfInventory < config.DOI_CRITICAL_DAYS)) {
    alert = 'CRITICAL';
  } else if (daysOfInventory !== null && daysOfInventory < config.DOI_LOW_DAYS) {
    alert = 'LOW';
  }
  return { ...row, windowDays: input.windowDays, avgDailyOutflow, daysOfInventory, alert };
}

export async function getDistributionAnomalies() {
  const distributors = (await repo.distributionScans()).map((row) => {
    const mismatchRatio = row.totalGeolocatedUnits === 0 ? 0 : row.mismatchedUnits / row.totalGeolocatedUnits;
    return { ...row, mismatchRatio,
      flagged: row.totalGeolocatedUnits >= config.LEAK_MIN_SAMPLE && mismatchRatio >= config.LEAK_RATIO_THRESHOLD };
  });
  distributors.sort((a, b) => b.mismatchRatio - a.mismatchRatio || a.distributorId.localeCompare(b.distributorId));
  return { distributors };
}
