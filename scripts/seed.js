import { pathToFileURL } from 'node:url';
import { pool } from '../src/db/pool.js';
import { withTransaction } from '../src/db/tx.js';
import { createBatch, receiveBatch, shipPallet, testBuy } from '../src/modules/serial/service.js';

const surabayaDistributorId = '00000000-0000-4000-8000-000000000001';

export async function seed(log = console.log) {
  await withTransaction(async (client) => {
    await client.query(`
      -- ATOMIC: Stable seed IDs use the primary key to prevent duplicate master rows.
      INSERT INTO distributors (id, name, region) VALUES
      ($1, 'Surabaya Jaya', 'SURABAYA'),
      ('00000000-0000-4000-8000-000000000002', 'Jakarta Prima', 'JAKARTA'),
      ('00000000-0000-4000-8000-000000000003', 'Bandung Makmur', 'BANDUNG')
      ON CONFLICT (id) DO NOTHING`, [surabayaDistributorId]);
    await client.query(`INSERT INTO products (sku, name, price_idr, marketplace_safety_buffer)
      VALUES ('SKU-NUTRI-001', 'mGanik Functional Blend 500g', 450000, 2) ON CONFLICT DO NOTHING`);
    await client.query(`INSERT INTO products (sku, name, price_idr)
      VALUES ('SKU-DEMO-001', 'Isolated browser demo product', 450000) ON CONFLICT DO NOTHING`);
    await client.query(`INSERT INTO locations (code, name, type, region) VALUES
      ('CENTRAL_WH', 'Central warehouse', 'WAREHOUSE', 'JAKARTA'),
      ('HUB_SBY', 'Surabaya hub', 'HUB', 'SURABAYA'),
      ('STORE_JKT_01', 'Jakarta ownstore', 'STORE', 'JAKARTA'),
      ('DEMO_RACE', 'Isolated race demo', 'WAREHOUSE', 'JAKARTA'),
      ('DEMO_POS', 'Isolated POS demo', 'STORE', 'JAKARTA') ON CONFLICT DO NOTHING`);
  });
  for (const [batchCode, quantity, locationCode, sku] of [
    ['BATCH-DEMO-001', 120, 'CENTRAL_WH', 'SKU-NUTRI-001'],
    ['BATCH-POS-001', 10, 'STORE_JKT_01', 'SKU-NUTRI-001'],
    ['BATCH-UI-RACE-001', 1, 'DEMO_RACE', 'SKU-DEMO-001'],
    ['BATCH-UI-POS-001', 10, 'DEMO_POS', 'SKU-DEMO-001'],
  ]) {
    let batch = (await pool.query('SELECT id FROM batches WHERE batch_code = $1', [batchCode])).rows[0];
    if (!batch) batch = await createBatch({ sku, batchCode, quantity, unitsPerCarton: 12, cartonsPerPallet: 5 });
    const current = (await pool.query('SELECT received_at FROM batches WHERE id = $1', [batch.id])).rows[0];
    if (!current.received_at) await receiveBatch(batch.id, { locationCode });
  }
  const pallet = (await pool.query(`SELECT p.code, p.distributor_id FROM pallets p JOIN batches b ON b.id = p.batch_id
    WHERE b.batch_code = 'BATCH-DEMO-001' ORDER BY (p.distributor_id IS NULL), p.code LIMIT 1`)).rows[0];
  if (!pallet.distributor_id) await shipPallet(pallet.code, { distributorId: surabayaDistributorId });
  const unit = (await pool.query(`SELECT u.id, u.serial FROM units u JOIN cartons c ON c.id = u.carton_id
    JOIN pallets p ON p.id = c.pallet_id WHERE p.code = $1 ORDER BY u.serial LIMIT 1`, [pallet.code])).rows[0];
  const investigation = await pool.query(`SELECT id FROM scan_events WHERE unit_id = $1 AND source = 'TEST_BUY'
    AND metadata->>'note' = 'Seed demo test-buy.'`, [unit.id]);
  if (!investigation.rowCount) await testBuy({ serial: unit.serial, foundRegion: 'JAKARTA', marketplace: 'SHOPEE',
    observedPriceIdr: '400000', note: 'Seed demo test-buy.' });
  const examples = await pool.query(`SELECT DISTINCT ON (status) status, serial FROM units
    WHERE sku = 'SKU-NUTRI-001' ORDER BY status, serial`);
  log('Demo data ready. Re-running seed preserves existing stock and lifecycle state.');
  log(JSON.stringify({ distributorId: surabayaDistributorId, palletCode: pallet.code, serialsByStatus: examples.rows }, null, 2));
  log(`curl -X POST http://localhost:3000/serials/verify -H 'Content-Type: application/json' -d '{"serial":"${unit.serial}"}'`);
  log(`curl http://localhost:3000/serials/${unit.serial}/trace`);
  log('Add x-api-key for protected endpoints when API_KEY is set.');
  const demoSerials = await pool.query(`SELECT DISTINCT ON (location_code) location_code, serial
    FROM units WHERE sku = 'SKU-DEMO-001' ORDER BY location_code, serial`);
  log('Browser demo: http://localhost:3000 (SKU-DEMO-001, DEMO_RACE=1, DEMO_POS=10 initially).');
  log(JSON.stringify({ demoSerials: demoSerials.rows }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await seed(); }
  catch (error) { console.error(error); process.exitCode = 1; }
  finally { await pool.end(); }
}
