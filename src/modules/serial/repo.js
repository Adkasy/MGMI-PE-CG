const unitColumns = `u.id, u.serial, u.sku, u.status, u.location_code AS "locationCode"`;

export async function productExists(client, sku) {
  return (await client.query('SELECT sku FROM products WHERE sku = $1', [sku])).rowCount === 1;
}

export async function insertBatch(client, input) {
  return (await client.query(`INSERT INTO batches (batch_code, sku, quantity)
    VALUES ($1, $2, $3) RETURNING id`, [input.batchCode, input.sku, input.quantity])).rows[0];
}

export async function insertPackaging(client, batchId, pallets, cartons) {
  await client.query(`INSERT INTO pallets (id, code, batch_id)
    SELECT id, code, $3 FROM unnest($1::uuid[], $2::text[]) AS p(id, code)`,
  [pallets.map((p) => p.id), pallets.map((p) => p.code), batchId]);
  await client.query(`INSERT INTO cartons (id, code, pallet_id, batch_id)
    SELECT id, code, pallet_id, $4 FROM unnest($1::uuid[], $2::text[], $3::uuid[]) AS c(id, code, pallet_id)`,
  [cartons.map((c) => c.id), cartons.map((c) => c.code), cartons.map((c) => c.palletId), batchId]);
}

export async function insertUnits(client, batchId, sku, units) {
  return (await client.query(`
    -- ATOMIC: UNIQUE(serial) rejects collisions; only missing rows are regenerated and retried.
    INSERT INTO units (serial, carton_id, batch_id, sku)
    SELECT serial, carton_id, $3, $4 FROM unnest($1::text[], $2::uuid[]) AS u(serial, carton_id)
    ON CONFLICT (serial) DO NOTHING RETURNING serial`,
  [units.map((u) => u.serial), units.map((u) => u.cartonId), batchId, sku])).rows;
}

export async function recordProduction(client, batchId) {
  await client.query(`INSERT INTO unit_status_history (unit_id, from_status, to_status, actor)
    SELECT id, NULL, 'PRODUCED', 'system' FROM units WHERE batch_id = $1`, [batchId]);
}

export async function getBatch(client, id) {
  return (await client.query(`SELECT id, sku, quantity, received_at AS "receivedAt"
    FROM batches WHERE id = $1 FOR UPDATE`, [id])).rows[0];
}

export async function receiveBatch(client, id, locationCode) {
  return (await client.query(`
    -- ATOMIC: Only the first receiver can claim an unreceived batch; rollback also undoes this claim.
    UPDATE batches SET received_at = now(), received_location = $2
    WHERE id = $1 AND received_at IS NULL RETURNING id`, [id, locationCode])).rowCount === 1;
}

export async function receiveStock(client, batch, locationCode) {
  await client.query(`
    -- ATOMIC: UPSERT increments the current value while holding the inventory row lock.
    INSERT INTO inventory (sku, location_code, available) VALUES ($1, $2, $3)
    ON CONFLICT (sku, location_code) DO UPDATE
    SET available = inventory.available + EXCLUDED.available, updated_at = now()`,
  [batch.sku, locationCode, batch.quantity]);
  await stockMovement(client, batch.sku, locationCode, batch.quantity, 'RECEIVE', 'BATCH', batch.id);
}

async function stockMovement(client, sku, locationCode, qty, reason, refType, refId) {
  await client.query(`INSERT INTO inventory_movements
    (sku, location_code, from_bucket, to_bucket, qty, reason, ref_type, ref_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
  [sku, locationCode, reason === 'RECEIVE' ? 'EXTERNAL' : 'AVAILABLE',
    reason === 'RECEIVE' ? 'AVAILABLE' : 'EXTERNAL', qty, reason, refType, refId]);
}

export async function getBatchUnits(client, id) {
  return (await client.query(`SELECT ${unitColumns} FROM units u WHERE batch_id = $1 ORDER BY u.serial FOR UPDATE`, [id])).rows;
}

export async function getPallet(client, code) {
  return (await client.query(`SELECT id, distributor_id AS "distributorId" FROM pallets
    WHERE code = $1 FOR UPDATE`, [code])).rows[0];
}

export async function distributorExists(client, id) {
  return (await client.query('SELECT id FROM distributors WHERE id = $1', [id])).rowCount === 1;
}

export async function getPalletUnits(client, id, lock = false) {
  const locking = lock ? 'FOR UPDATE OF u' : '';
  return (await client.query(`SELECT ${unitColumns} FROM units u JOIN cartons c ON c.id = u.carton_id
    WHERE c.pallet_id = $1 ORDER BY u.serial ${locking}`, [id])).rows;
}

export async function shipStock(client, sku, locationCode, qty, palletId) {
  const result = await client.query(`
    -- ATOMIC: The available guard is rechecked against concurrent reservations and quarantine.
    UPDATE inventory SET available = available - $3, updated_at = now()
    WHERE sku = $1 AND location_code = $2 AND available >= $3`, [sku, locationCode, qty]);
  if (!result.rowCount) return false;
  await stockMovement(client, sku, locationCode, qty, 'SHIP_DISTRIBUTOR', 'PALLET', palletId);
  return true;
}

export async function allocatePallet(client, id, distributorId) {
  return (await client.query(`
    -- ATOMIC: A pallet can acquire its distributor only once.
    UPDATE pallets SET distributor_id = $2, shipped_at = now()
    WHERE id = $1 AND distributor_id IS NULL RETURNING id`, [id, distributorId])).rowCount === 1;
}

export async function getUnit(client, serial, lock = false) {
  const locking = lock ? 'FOR UPDATE OF u' : '';
  return (await client.query(`SELECT ${unitColumns}, p.name AS "productName"
    FROM units u JOIN products p ON p.sku = u.sku WHERE serial = $1 ${locking}`, [serial])).rows[0];
}

export async function transitionUnit(client, unit, to, { actor, note = null, locationCode, deviceId = null }) {
  const changed = await client.query(`
    -- ATOMIC: The expected source status prevents repeated or competing transitions from winning twice.
    UPDATE units SET status = $3, updated_at = now(),
      location_code = CASE WHEN $3 = 'DISTRIBUTED' THEN NULL ELSE coalesce($4, location_code) END,
      sold_at = CASE WHEN $3 = 'SOLD' THEN now() ELSE sold_at END,
      sold_channel = CASE WHEN $3 = 'SOLD' THEN $5 ELSE sold_channel END,
      verified_at = CASE WHEN $3 = 'CONSUMER_VERIFIED' THEN now() ELSE verified_at END,
      verified_device_id = CASE WHEN $3 = 'CONSUMER_VERIFIED' THEN $6 ELSE verified_device_id END
    WHERE serial = $1 AND status = $2 RETURNING id`,
  [unit.serial, unit.status, to, locationCode ?? null, actor.startsWith('pos:') ? 'POS' : 'DISTRIBUTOR_RETAIL', deviceId]);
  if (!changed.rowCount) return false;
  await client.query(`INSERT INTO unit_status_history (unit_id, from_status, to_status, actor, note)
    VALUES ($1, $2, $3, $4, $5)`, [unit.id, unit.status, to, actor, note]);
  return true;
}

export async function scanContext(client, unitId, deviceWindowHours) {
  // clock_timestamp is taken after the unit lock, so waiting requests see a current scan time.
  const { rows } = await client.query('SELECT clock_timestamp() AS now');
  const scans = await client.query(`SELECT lat, lng, device_id AS "deviceId", scanned_at AS "scannedAt"
    FROM scan_events WHERE unit_id = $1 AND scanned_at >= $2::timestamptz - $3 * interval '1 hour'
    ORDER BY scanned_at DESC`, [unitId, rows[0].now, deviceWindowHours]);
  const geolocated = await client.query(`SELECT lat, lng, scanned_at AS "scannedAt" FROM scan_events
    WHERE unit_id = $1 AND lat IS NOT NULL AND lng IS NOT NULL ORDER BY scanned_at DESC`, [unitId]);
  return { now: rows[0].now, scans: scans.rows, geolocated: geolocated.rows };
}

export async function insertScan(client, input) {
  await client.query(`INSERT INTO scan_events
    (unit_id, serial_input, source, result, reasons, lat, lng, region, location_source, device_id, metadata, scanned_at)
    VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11::jsonb, coalesce($12, clock_timestamp()))`,
  [input.unitId ?? null, input.serial, input.source, input.result, JSON.stringify(input.reasons ?? []),
    input.lat ?? null, input.lng ?? null, input.region ?? null, input.locationSource ?? null,
    input.deviceId ?? null, JSON.stringify(input.metadata ?? {}), input.now ?? null]);
}

export async function traceUnit(client, serial) {
  const { rows } = await client.query(`SELECT u.serial, u.sku, u.status,
    jsonb_build_object('code', b.batch_code) AS batch, jsonb_build_object('code', c.code) AS carton,
    jsonb_build_object('code', p.code) AS pallet,
    CASE WHEN d.id IS NULL THEN NULL ELSE jsonb_build_object('id', d.id, 'name', d.name, 'region', d.region) END AS distributor
    FROM units u JOIN batches b ON b.id = u.batch_id JOIN cartons c ON c.id = u.carton_id
    JOIN pallets p ON p.id = c.pallet_id LEFT JOIN distributors d ON d.id = p.distributor_id
    WHERE u.serial = $1`, [serial]);
  if (!rows[0]) return null;
  const history = await client.query(`SELECT h.from_status AS "fromStatus", h.to_status AS "toStatus",
    h.actor, h.note, h.occurred_at AS "occurredAt" FROM unit_status_history h JOIN units u ON u.id = h.unit_id
    WHERE u.serial = $1 ORDER BY h.occurred_at, h.id`, [serial]);
  const scans = await client.query(`SELECT s.source, s.result, s.reasons, s.lat, s.lng, s.region,
    s.location_source AS "locationSource", s.device_id AS "deviceId", s.scanned_at AS "scannedAt", s.metadata
    FROM scan_events s JOIN units u ON u.id = s.unit_id WHERE u.serial = $1
    ORDER BY s.scanned_at DESC, s.id DESC LIMIT 20`, [serial]);
  return { ...rows[0], history: history.rows, scans: scans.rows };
}
