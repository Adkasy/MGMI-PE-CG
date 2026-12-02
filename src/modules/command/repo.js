import { pool } from '../../db/pool.js';

export async function inventorySummary() {
  return (await pool.query(`
    -- ATOMIC: One statement reads all locations from the same committed snapshot.
    SELECT sku, location_code AS "locationCode", available, reserved, quarantine
    FROM inventory ORDER BY sku, location_code`)).rows;
}

export async function inventoryOutflow({ sku, locationCode, windowDays }) {
  return (await pool.query(`
    -- ATOMIC: Stock and committed ledger outflow share one statement snapshot.
    SELECT i.sku, i.location_code AS "locationCode", i.available, i.min_stock AS "minStock",
      coalesce(sum(m.qty), 0)::double precision AS outflow
    FROM inventory i LEFT JOIN inventory_movements m
      ON m.sku = i.sku AND m.location_code = i.location_code
      AND m.to_bucket = 'EXTERNAL'
      AND m.reason IN ('FULFILL', 'POS_SALE', 'SHIP_DISTRIBUTOR')
      AND m.created_at >= now() - $3 * interval '1 day' AND m.created_at <= now()
    WHERE i.sku = $1 AND i.location_code = $2
    GROUP BY i.sku, i.location_code, i.available, i.min_stock`, [sku, locationCode, windowDays])).rows[0];
}

export async function distributionScans() {
  return (await pool.query(`
    -- ATOMIC: Aggregate distinct-unit evidence and distributor allocation in one committed snapshot.
    SELECT d.id AS "distributorId", d.name, d.region,
      count(DISTINCT u.id) FILTER (WHERE s.region IS NOT NULL AND s.region <> 'UNKNOWN')::int AS "totalGeolocatedUnits",
      count(DISTINCT u.id) FILTER (WHERE s.region IS NOT NULL AND s.region <> 'UNKNOWN'
        AND s.region <> d.region)::int AS "mismatchedUnits",
      count(s.id) FILTER (WHERE s.source = 'TEST_BUY' AND s.result = 'REGION_MISMATCH')::int AS "regionMismatchTestBuys"
    FROM distributors d LEFT JOIN pallets p ON p.distributor_id = d.id
    LEFT JOIN cartons c ON c.pallet_id = p.id LEFT JOIN units u ON u.carton_id = c.id
    LEFT JOIN scan_events s ON s.unit_id = u.id AND s.source IN ('CONSUMER', 'TEST_BUY', 'AUDIT')
    GROUP BY d.id ORDER BY d.id`)).rows;
}
