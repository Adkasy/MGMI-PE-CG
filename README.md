# MGMI Traceability Prototype

Backend take-home assignment for MGMI: serialized products, safe omnichannel inventory, and offline POS reconciliation.

Current milestone: **M5 — Minimal browser demo**. Inventory/orders, serial traceability, anti-counterfeit verification, offline POS sync, command-center summaries, and a vanilla browser demo are implemented.

## Requirements

- Node.js 20+ and npm
- PostgreSQL **16** (local installation recommended)

## Prepare PostgreSQL (choose one)

### Option A: Local installation

Start your local PostgreSQL service. Using an administrator connection in psql or pgAdmin, create the application role and two empty databases:

```sql
CREATE ROLE mgmi LOGIN PASSWORD 'mgmi';
CREATE DATABASE mgmi OWNER mgmi;
CREATE DATABASE mgmi_test OWNER mgmi;
```

If you already have a role and these databases, reuse them and update the connection strings accordingly. These credentials are local demo defaults only.

### Option B: Optional Docker Compose

For reviewers who prefer Docker:

```sh
docker compose up -d
```

The supplied configuration uses `postgres:16`, a persistent volume, a healthcheck, and an initialization script that creates `mgmi_test` alongside `mgmi`. Wait until PostgreSQL is healthy before continuing. The initialization script runs only for a new data volume. Avoid binding port 5432 if a local PostgreSQL instance already uses it.

## Configure and run

Copy `.env.example` to `.env` and adjust the connection strings to match your PostgreSQL installation. In PowerShell:

```powershell
Copy-Item .env.example .env
```

With PostgreSQL and `.env` ready, run:

```sh
npm i
npm run migrate
npm test
npm run dev
```

Open `http://localhost:3000/health`; expected response: `{"status":"ok"}`. `npm start` runs the server without watch mode.

`npm run seed` creates the section 10 demo through the serial business services: three distributors, the main product/three locations, 120 central warehouse units and 10 ownstore units. One 60-unit pallet ships to Surabaya Jaya; a declared Jakarta test-buy records REGION_MISMATCH. Central available stock is then 60 and ownstore stock is 10. M5 also seeds a separate SKU-DEMO-001 product with one unit at DEMO_RACE and ten units at DEMO_POS, using batch creation/receipt with the normal ledger. Sequential reruns preserve existing lifecycle/stock and do not repeat receipt, shipment, or the seed investigation. Run seed once at a time; it is a local setup script, not an API.

## M5 browser demo

Run `npm run seed`, then `npm run dev` and open [http://localhost:3000](http://localhost:3000). No build step or extra dependencies are needed. If API_KEY is configured, enter its value in the password field. The key stays in page memory, is sent only in the header for protected requests, and is cleared by reloading; it is never written to browser storage or URLs.

1. **Verify:** copy a serial from the seed output; optionally choose a declared region. Fresh warehouse/distributed units return NOT_YET_SOLD. To demonstrate AUTHENTIC then ALREADY_VERIFIED, copy the DEMO_POS serial into the POS panel, perform that sale, then verify it. loyaltyEligible does not issue loyalty points.
2. **Race:** select SKU-DEMO-001 and fire ten different D2C orders concurrently with Promise.all. The isolated DEMO_RACE fixture must have available=1, reserved=0, quarantine=0; fresh seed gives exactly one 201 and nine 409 OUT_OF_STOCK responses, then available=0/reserved=1. Click **Batalkan order pemenang** to cancel only this page's winning order via the existing cancel endpoint and repeat. The winner ID is shown. Reloading loses that ID; cancel it through the API if saved, or wait for RESERVE_TTL_MINUTES and call POST /internal/jobs/expire-reservations before rerunning. Seed never resets reservations. Other clients can change the fixture; the page reports actual responses and stock rather than forcing expected results.
3. **POS:** sends the same single-transaction batch twice in sequence with stable deviceId/clientTxnId and payload. The first run shows ACCEPTED then DUPLICATE and stock 10 -> 9. Clicking again replays that batch (DUPLICATE twice, unchanged stock). **Siapkan transaksi baru** clears the batch and creates a new UUID on the next send; each new sale consumes another unit. Reload also starts a new batch. Optional serials must belong to the demo store; repeated serial sales are reported as serialIssues. Stock exhaustion follows the real POS discrepancy rules rather than replenishing stock. refundRequired marks pending manual action, not an executed refund.
4. **Command tables:** click **Muat / perbarui tabel**. Inventory and SKU totals include fixture rows; DOI uses the selected SKU/location and a 14-day default window; distribution uses distinct units with eligible scans. Null DOI is shown explicitly as no outflow, not zero. regionMismatchTestBuys counts test-buy events reporting a region difference and does not establish distributor wrongdoing. Refresh tables after mutations; separate endpoints can observe different committed snapshots.

Loading, errors and 401 responses appear in each panel; in-flight controls prevent double submission. Demo mutations use the existing protected business APIs. Static assets are public and contain no private serial list, API key or internal verify data. Simulations, API requests and DOM rendering live in separate small JavaScript modules. The UI uses textContent for backend data.

## Environment variables

| Variable | Default / requirement |
| --- | --- |
| `DATABASE_URL` | `postgres://mgmi:mgmi@localhost:5432/mgmi` |
| `TEST_DATABASE_URL` | Required for tests; `.env.example` uses `postgres://mgmi:mgmi@localhost:5432/mgmi_test` |
| `PORT` | `3000` |
| `API_KEY` | Empty disables the prototype API key check |
| `RESERVE_TTL_MINUTES` | `15` |
| `ANOMALY_MIN_DISTANCE_KM` | `100` |
| `ANOMALY_MAX_SPEED_KMH` | `900` |
| `ANOMALY_MAX_DEVICES_24H` | `3` |
| `ANOMALY_DEVICE_WINDOW_HOURS` | `24` |
| `ANOMALY_MIN_ELAPSED_MINUTES` | `1` |
| `GEO_MAX_RADIUS_KM` | `150` |
| `LEAK_MIN_SAMPLE` | `5` |
| `LEAK_RATIO_THRESHOLD` | `0.2` |
| `DOI_CRITICAL_DAYS` | `7` |
| `DOI_LOW_DAYS` | `14` |
| `DOI_WINDOW_DAYS` | `14` (default reporting window, integer 1–36500) |
| `DEFAULT_FULFILLMENT_LOCATION` | `CENTRAL_WH` |

Settings are centralized and overridable by environment variables. Invalid environment values fail at startup. Keep the defaults to reproduce the PRD acceptance cases.

When `API_KEY` is set, send it as `x-api-key`. `GET /health`, `POST /serials/verify`, and existing static files from web/ are public exceptions. All other API endpoints still require the key. Static files are mounted before the key middleware; missing assets fall through to normal API/error handling.

## Migrations and tests

`npm run migrate` applies SQL files in filename order. Each migration and its `schema_migrations` record commit together. A transaction-scoped table lock serializes runners before they check the migration record. Repeating the command does not reapply completed migrations.

`npm test` uses Vitest and a real PostgreSQL database with a pool of 10 connections. The setup redirects the application pool to `TEST_DATABASE_URL` before importing application code. Both the URL and the connected database must have a name ending in `_test`; database override parameters are rejected. Tests migrate that database and truncate business tables with identity reset before each test. **Test data is disposable.** Never use a database containing data you want to retain as the test target.

Foundation tests cover health, API key behavior, standard errors, unsafe test database rejection, migration idempotency, transaction commit/rollback, and bounded retries for PostgreSQL `40001` and `40P01`. Retry tests raise SQLSTATE errors in real PostgreSQL.

`tests/inventory.concurrency.test.js` starts the app on an ephemeral HTTP port and uses parallel fetch requests against the real database. It covers last-unit contention (10 requests), five units (20 requests), random quantities, both order idempotency keys, payment idempotency, reversed multi-item ordering, marketplace partial rollback, lazy/job expiry, and competing lifecycle/quarantine actions. Every test checks `assertInventoryConsistent()`: reserved equals active order quantities, all buckets are nonnegative, and each bucket equals its net ledger movements.

## M1 API demo

For an inventory-only demo without seed, execute this fixture in psql or pgAdmin connected to **mgmi** after migrating. It adds five units only if that SKU/location inventory row does not exist; rerunning it never resets existing reservations or replenishes stock. After seed, use the existing inventory instead; this fixture will not add stock.

```sql
BEGIN;
INSERT INTO products (sku, name, price_idr, marketplace_safety_buffer)
VALUES ('SKU-NUTRI-001', 'MGMI Functional Blend 500g', 450000, 2)
ON CONFLICT DO NOTHING;
INSERT INTO locations (code, name, type, region)
VALUES ('CENTRAL_WH', 'Central warehouse', 'WAREHOUSE', 'JAKARTA')
ON CONFLICT DO NOTHING;
WITH received AS (
  INSERT INTO inventory (sku, location_code, available)
  VALUES ('SKU-NUTRI-001', 'CENTRAL_WH', 5)
  ON CONFLICT DO NOTHING RETURNING sku, location_code, available
)
INSERT INTO inventory_movements (sku, location_code, from_bucket, to_bucket, qty, reason)
SELECT sku, location_code, 'EXTERNAL', 'AVAILABLE', available, 'RECEIVE' FROM received;
COMMIT;
```

Start `npm run dev`. These curl examples use POSIX shell quoting; add `-H 'x-api-key: YOUR_KEY'` when API_KEY is set.

```sh
curl http://localhost:3000/inventory/SKU-NUTRI-001
curl -X POST http://localhost:3000/orders \
  -H 'Content-Type: application/json' -H 'Idempotency-Key: demo-order-1' \
  -d '{"channel":"D2C","items":[{"sku":"SKU-NUTRI-001","qty":1}]}'
# Replace ORDER_ID with the returned id.
curl -X POST http://localhost:3000/orders/ORDER_ID/pay \
  -H 'Content-Type: application/json' -d '{"paymentRef":"demo-payment-1","amount":"450000"}'
curl -X POST http://localhost:3000/orders/ORDER_ID/fulfill
curl http://localhost:3000/orders/ORDER_ID
curl -X POST http://localhost:3000/internal/jobs/expire-reservations
```

The create response is the order with `items` and `payments`. A replay returns 200 with `idempotentReplay: true`; a new order returns 201. Money fields are decimal strings, including totalAmount and unitPriceIdr. Payment accepts a safe integer number or a decimal string and returns `{ payment, refundRequired }`. A refund outcome returns 409 with the payment and refundRequired in `error.details`; it is committed and replayable. Replays reflect the original payment outcome even if the order has since been cancelled or fulfilled.

| Endpoint | Request / behavior |
| --- | --- |
| `POST /orders` | `{ channel, externalOrderId?, locationCode?, items: [{ sku, qty }], alreadyPaid? }`; up to 20 unique SKUs; location defaults to CENTRAL_WH |
| `GET /orders/:id` | Order, items, and payments |
| `POST /orders/:id/pay` | `{ paymentRef, amount }`; amount must exactly equal totalAmount |
| `POST /orders/:id/cancel` | Pending or paid only; releases reserved, flags refunds for paid orders |
| `POST /orders/:id/fulfill` | Paid only; moves reserved outside the system |
| `POST /internal/jobs/expire-reservations` | Expires up to 100 pending orders; repeat until expired is 0 |
| `GET /inventory/:sku` | `{ sku, locations: [{ locationCode, available, reserved, quarantine, atp, marketplaceAtp }] }` |
| `POST /inventory/quarantine` | `{ sku, locationCode, qty, reason }`; available to quarantine |
| `POST /inventory/release-quarantine` | Same body; quarantine to available |

D2C always starts PENDING_PAYMENT with a TTL; `alreadyPaid: true` is rejected for D2C. Marketplaces (TOKOPEDIA/SHOPEE/TIKTOK) require externalOrderId and always start PAID. Insufficient marketplace stock records OVERSOLD_REFUND_REQUIRED with no partial stock/ledger effect. Safety buffer affects the displayed marketplaceAtp, while reserve uses available as specified in the PRD. Idempotency-Key and (channel, externalOrderId) are database unique keys; use a new key for a new business order. If the supplied keys refer to two different existing orders, the request returns 409 CONFLICT.

Expiry is lazy when creating orders and when attempting a late payment; the job endpoint supports manual/scheduled invocation without an in-process timer. Multi-item operations lock orders before inventory, with inventory rows ordered by SKU/location. Every successful stock move writes its ledger entry in the same transaction. This prototype does not contact a payment gateway or perform actual refunds.

## M2 API demo

Run `npm run seed` after migration, then `npm run dev`. Seed prints example serials by their current status, a distributor ID, a pallet code, and curl commands. Fresh seed has IN_WAREHOUSE and DISTRIBUTED examples; it does not fabricate sales or consumer claims.

Use a printed DISTRIBUTED serial as SERIAL below. Verification before sale returns NOT_YET_SOLD and cannot claim loyalty. The admin sale transition followed by verification returns AUTHENTIC once, then ALREADY_VERIFIED. These examples use POSIX shell quoting; add `-H 'x-api-key: YOUR_KEY'` to protected requests when configured.

```sh
curl -X POST http://localhost:3000/serials/verify \
  -H 'Content-Type: application/json' -d '{"serial":"SERIAL"}'
curl -X POST http://localhost:3000/units/SERIAL/transition \
  -H 'Content-Type: application/json' -d '{"to":"SOLD","actor":"admin","note":"Demo retail sale."}'
curl -X POST http://localhost:3000/serials/verify \
  -H 'Content-Type: application/json' -d '{"serial":"SERIAL","deviceId":"demo-consumer"}'
curl http://localhost:3000/serials/SERIAL/trace
```

| Endpoint | Request / behavior |
| --- | --- |
| `POST /batches` | `{ sku, batchCode, quantity, unitsPerCarton, cartonsPerPallet }`; quantity 1–5000; 201 summary with id, counts, sampleSerials, palletCodes; duplicate batchCode is 409 |
| `POST /batches/:id/receive` | `{ locationCode }`; receives all units and available stock once; replay is 409 ALREADY_RECEIVED |
| `POST /pallets/:code/ship` | `{ distributorId }`; all units must be IN_WAREHOUSE in one location; guarded available removal and distributor allocation; repeat is 409 |
| `POST /units/:serial/transition` | `{ to, actor, note? }`; status-only administrative transition; invalid edge is 409 INVALID_TRANSITION with current from/to |
| `POST /serials/verify` | `{ serial, lat?, lng?, region?, locationSource?, deviceId? }`; always records one scan for a valid request; coordinates must be provided together |
| `GET /serials/:serial/trace` | Unit, batch/carton/pallet/distributor chain, full status history, latest 20 scans |
| `POST /investigations/test-buy` | `{ serial, foundRegion, marketplace, observedPriceIdr, listingUrl?, note? }`; records evidence and returns trace plus expectedRegion/foundRegion/leakVerdict |

Serials are normalized with trim/uppercase. Consumer verification returns only serial, result, loyaltyEligible, reasons and optional product; it never exposes internal status, packaging, or distributor. UNKNOWN serials are recorded with a null unit reference. Result priority is UNKNOWN, then SUSPICIOUS, then status: NOT_YET_SOLD, AUTHENTIC, ALREADY_VERIFIED. Only a successful SOLD -> CONSUMER_VERIFIED claim is loyalty eligible.

Scan evaluation and the claim run under the same unit lock and transaction. Impossible travel checks earlier coordinates against configured distance/speed thresholds (elapsed time has a one-minute floor). Device spread counts distinct devices over 24 hours including the current scan; three devices trigger SUSPICIOUS by default. Suspicious scans never claim. Region alone does not block verification; explicit region takes precedence over GPS-derived region and absent location is allowed. These are prototype heuristics, not proof of counterfeiting.

The manual transition endpoint changes serial status/history only; use batch receipt and pallet shipment for quantity movements. Its ownstore shortcut IN_WAREHOUSE -> SOLD requires a `pos:` actor prefix; it does not implement a physical POS transaction or deduct stock. POS quantity reconciliation is M3. Actor labels are caller-supplied prototype audit context. Test-buy records a distributor region mismatch as REGION_MISMATCH, the same region as NO_MISMATCH, or no allocation as NOT_ALLOCATED; it never changes unit status.

M2 tests cover every state-machine pair, the full API lifecycle, duplicate receive/ship, competing ship/order, ten parallel claims, simultaneous distinct devices, anomaly/non-anomaly cases, exact bigint test-buy evidence, trace limits, random serial format, bulk generation to 5000 units, a forced generator collision against the real database UNIQUE constraint, and sequential seed idempotency. Every HTTP concurrency test calls assertInventoryConsistent(). The foundation API-key test now exercises the implemented public verify endpoint.

## M3: Offline POS sync

After `npm run seed` and `npm run dev`, send a physical sale to the seeded store. Include `x-api-key` when configured. Repeating this exact request returns DUPLICATE with the original result snapshot and no additional stock or serial effects. Use a fresh UUID for each genuinely new sale. Example uses POSIX shell quoting:

```sh
curl -X POST http://localhost:3000/pos/sync \
  -H 'Content-Type: application/json' \
  -d '{"deviceId":"POS-JKT01-A","storeCode":"STORE_JKT_01","transactions":[{"clientTxnId":"a23f8fae-d746-4939-85e4-1c59b0a394a0","occurredAt":"2026-12-02T10:15:00+07:00","paymentMethod":"CASH","totalAmount":450000,"items":[{"sku":"SKU-NUTRI-001","qty":1,"unitPrice":450000}]}]}'
```

Optionally add `serials: ["SERIAL"]` on the item using a printed IN_WAREHOUSE store serial. Successful serial sales record SOLD once with the offline timestamp and actor `pos:POS-JKT01-A`. Unknown, already sold/verified, produced, or wrong-SKU serials produce serialIssues without rejecting the physical sale. Serial location does not transfer quantity between stores; investigate discrepancies manually.

The envelope accepts 1–200 transactions. Each transaction uses its own database transaction; invalid quantity, SKU, timestamps or amounts return REJECTED while valid neighbors commit. A missing/non-store storeCode rejects all transactions because the store belongs to the envelope. Malformed envelopes return HTTP 400. Transactions allow up to 20 unique SKU items, positive integer quantities, optional unique serials (count <= quantity), and exact IDR integer amounts. Amounts may be safe JSON integers or decimal strings up to PostgreSQL bigint range; totalAmount must equal the item sum.

ACCEPTED exposes `stockAdjustments`, `serialIssues`, `conflicts`, and the same arrays inside `result`. DUPLICATE exposes `result` exactly as saved. The `(deviceId, clientTxnId)` database key is authoritative: a changed valid payload replays the original snapshot. Different devices have independent keys. Rejected transactions do not retain a processed claim and can be corrected/retried. Replay still requires a schema-valid transaction and valid store.

Physical sales take precedence over pending/paid online reservations. When available stock cannot cover the sale, the service cancels pending orders before paid orders, newest first, releasing all items of each victim order. Paid victims have refundRequired=true; refund execution is manual. Stock never goes negative and quarantine is untouched. Any remaining shortage appears in stockAdjustments as shortfall; deducted quantity has an AVAILABLE -> EXTERNAL movement, while missing quantity has a net-zero EXTERNAL -> EXTERNAL POS_DISCREPANCY marker. Every movement references the POS transaction ID.

The fast path uses guarded SQL and a savepoint. Fallback undoes all fast effects/locks, then locks orders by ID, all affected inventory by SKU/location, and units last. Newly discovered reservation candidates trigger the existing bounded whole-transaction retry. Unexpected processing failures roll back that individual transaction and return REJECTED/INTERNAL_ERROR; inspect server logs and retry. No offline cashier client or automatic refund integration is included.

M3 tests cover sequential/parallel duplicate batches, per-transaction rejection and retry, split-brain pending/paid refunds, serial audit timestamps, serial issues, full/partial shortage, absent inventory, multi-item victim release, fallback rollback, exact bigint amounts, API-key protection, and concurrent POS/order lifecycle operations. All HTTP concurrency tests use ephemeral ports, Promise.all fetch requests, and assertInventoryConsistent().

## M4 Command Center demo

After `npm run seed` and `npm run dev`, inspect these read-only endpoints. Add `-H 'x-api-key: YOUR_KEY'` if API_KEY is configured:

```sh
curl http://localhost:3000/command/inventory
curl 'http://localhost:3000/command/days-of-inventory?sku=SKU-NUTRI-001&locationCode=CENTRAL_WH&windowDays=14'
curl http://localhost:3000/command/distribution-anomalies
```

Inventory returns `{ locations: [...], totals: [...] }` with available/reserved/quarantine at each SKU/location and summed per SKU. Both collections use the same database statement snapshot, ordered by SKU and location. Only existing inventory rows are included.

Days of inventory requires nonempty sku and locationCode; absent inventory returns 404. windowDays is a positive integer up to 36500, defaulting to DOI_WINDOW_DAYS (14). The response contains available, minStock, outflow, windowDays, avgDailyOutflow, daysOfInventory, and alert. The time window includes its lower boundary through the statement's current time; future-dated entries are excluded. Only movements to EXTERNAL with reason FULFILL, POS_SALE or SHIP_DISTRIBUTOR contribute. POS_DISCREPANCY deductions and net-zero markers do not contribute. DOI uses available stock, excluding reserved/quarantine. Zero outflow yields null DOI; available <= minStock still yields CRITICAL. Otherwise DOI below DOI_CRITICAL_DAYS yields CRITICAL, below DOI_LOW_DAYS yields LOW, and the rest yields OK. With the seed's 60-unit shipment and 60 available centrally, the 14-day window gives DOI 14 / OK while that shipment is in the window.

Distribution returns `{ distributors: [...] }`, including distributors with no scans (counts/ratio 0 and flagged false). Each row contains distributorId, name, region, totalGeolocatedUnits, mismatchedUnits, mismatchRatio, regionMismatchTestBuys, and flagged. The denominator counts distinct units with at least one eligible scan across all recorded history. A unit counts once in mismatchedUnits if any eligible scan differs from its distributor region, even when other scans match. Repeated scans cannot increase the unit sample. mismatchRatio is mismatchedUnits / totalGeolocatedUnits (zero without a sample). Only CONSUMER/TEST_BUY/AUDIT scans with a known region enter the ratio; POS, unknown serials, and unallocated units are excluded. Region mismatch test-buys count TEST_BUY events whose stored result is REGION_MISMATCH, independently of location availability. The sample and ratio must both meet LEAK_MIN_SAMPLE / LEAK_RATIO_THRESHOLD to flag. Rows sort by ratio descending, with distributor UUID as a stable tie-breaker. The seed's single region mismatch test-buy has ratio 1 but is not flagged at the default minimum sample of 5. These location signals support investigation rather than establish counterfeit verdicts.

Each report uses one SELECT and changes no business state. Reports are current committed snapshots, not a shared snapshot across separate HTTP requests. `tests/command.test.js` covers report totals, known movements, reason/window/location filters, alert boundaries, null DOI, validation, distribution sample/ratio boundaries and ordering, real test-buy evidence, configured thresholds, and API-key protection.

## Code layout

- `src/app.js`: Express app factory; `src/server.js`: listening process
- `src/config.js`: validated environment settings
- `src/db/`: pool and transaction helper
- `src/lib/` and `src/middleware/`: shared request/error handling
- `src/modules/inventory/`: routes/validation, transactional business services, SQL repository
- `src/modules/serial/`: batch/packaging lifecycle, status machine, scan evaluation and trace
- `src/modules/pos-sync/`: independent offline transactions, replay snapshots, physical-sale reconciliation
- `src/modules/command/`: read-only stock, DOI alerts, and distribution evidence reports
- `db/migrations/`: schema from PRD section 4
- `scripts/`: migration runner and seed entry point
- `tests/`: guarded database setup, server helper, foundation tests
- `web/`: public vanilla HTML/CSS and API/simulation/rendering modules; no build step

`PRODUCT_DEFENSE.md` is owned and written by the assignment author. [ARCHITECTURE.md](ARCHITECTURE.md) explains the implemented M0–M5 components, ERD, stock and POS integrity rules, and design-only device/serverless notes. It links two self-contained HTML/SVG companion diagrams in [docs/diagrams/](docs/diagrams/). Non-trivial implementation choices are recorded in `DECISIONS.md`.
