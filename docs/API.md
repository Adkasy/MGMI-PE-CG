# MGMI API reference

Use this page to understand what each API does before reading its request fields. Start with the [reviewer quick start](../README.md) to run the app, or the [Postman walkthrough](postman/README.md) to try complete flows.

## How to read this reference

Each endpoint table separates four questions:

- **Endpoint:** which HTTP method and URL should I call?
- **Why use it?** What business task does it perform?
- **What to send:** which values belong in the URL, JSON body, or headers?
- **What happens / comes back:** what changes, what is returned, and which important limits apply?

`GET` reads information. `POST` submits an action or records an event. Replace URL placeholders such as `:id`, `:serial`, and `:sku` with real values; do not send the colon. A **body** is the JSON sent with a request. **Query parameters** follow `?` in the URL, for example `?sku=SKU-NUTRI-001&locationCode=CENTRAL_WH`. A field marked `?` in a body example is optional; the question mark is not part of the JSON key. Send JSON bodies with `Content-Type: application/json`.

| Term | Meaning in this prototype |
| --- | --- |
| SKU / serial | A SKU identifies a product type. A serial identifies one individual unit of that product. |
| `available` / `reserved` / `quarantine` | Stock ready for a new order / held for an active order / held back because it needs inspection. |
| Reserve / release / fulfill | Hold stock for an order / return held stock to available / record that paid order stock has left owned inventory. |
| Idempotent replay | Sending the same business request again with its original key returns the existing outcome without applying its stock or payment effect twice. |
| Refund required / loyalty eligible | A follow-up flag or eligibility result. Neither executes a refund nor issues loyalty points. |

**Example:** to cancel an existing order, call `POST /orders/ORDER_ID/cancel`, replacing `ORDER_ID` with the UUID returned when the order was created. This releases that order's held stock. It does not create a new order or send refund money.

## Server health

| Endpoint | Why use it? | What to send | What happens / comes back |
| --- | --- | --- | --- |
| `GET /health` | Check that the API server responds. | No body or API key. | HTTP 200 with `{ "status": "ok" }`. This is a server response check, not a database connectivity check. |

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

When `API_KEY` is set, send it as `x-api-key`. `GET /health`, `POST /serials/check`, `POST /serials/claim`, the deprecated `POST /serials/verify`, and existing static files from web/ are public exceptions. All other API endpoints still require the key. Static files are mounted before the key middleware; missing assets fall through to normal API/error handling.

## Migrations and tests

`npm run migrate` applies SQL files in filename order. Each migration and its `schema_migrations` record commit together. A transaction-scoped table lock serializes runners before they check the migration record. Repeating the command does not reapply completed migrations.

`npm test` uses Vitest and a real PostgreSQL database with a pool of 10 connections. The setup redirects the application pool to `TEST_DATABASE_URL` before importing application code. Both the URL and the connected database must have a name ending in `_test`; database override parameters are rejected. Tests migrate that database and truncate business tables with identity reset before each test. **Test data is disposable.** Never use a database containing data you want to retain as the test target.

Foundation tests cover health, API key behavior, standard errors, unsafe test database rejection, migration idempotency, transaction commit/rollback, and bounded retries for PostgreSQL `40001` and `40P01`. Retry tests raise SQLSTATE errors in real PostgreSQL.

`tests/inventory.concurrency.test.js` starts the app on an ephemeral HTTP port and uses parallel fetch requests against the real database. It covers last-unit contention (10 requests), five units (20 requests), random quantities, both order idempotency keys, payment idempotency, reversed multi-item ordering, marketplace partial rollback, lazy/job expiry, and competing lifecycle/quarantine actions. Every test checks `assertInventoryConsistent()`: reserved equals active order quantities, all buckets are nonnegative, and each bucket equals its net ledger movements.

## Inventory and orders

### Choose an endpoint

| Endpoint | Why use it? | What to send | What happens / comes back |
| --- | --- | --- | --- |
| `POST /orders` | Create an online order and try to hold stock for its items. | Body: `{ channel, items: [{ sku, qty }], locationCode?, externalOrderId?, alreadyPaid? }`. Optional `Idempotency-Key` header for safe retries. | New order: 201 with items and payments. Up to 20 different SKUs; location defaults to CENTRAL_WH. D2C starts pending payment. Marketplaces require `externalOrderId`; see channel rules below. |
| `GET /orders/:id` | Look up an existing order and its payment records. | URL: the order ID. No body. | Order details, items, and recorded payments. |
| `POST /orders/:id/pay` | Record a payment attempt and mark an eligible pending order as paid. | URL: the order ID. Body: `{ paymentRef, amount }`; amount must equal the order total. | HTTP 200 with `{ payment, refundRequired: false }` on capture, or a committed refund-required payment with HTTP 409 when the order cannot be paid. `paymentRef` makes retries safe. No real payment provider is contacted. |
| `POST /orders/:id/cancel` | Cancel a pending or paid order and make its held stock available again. | URL: the order ID. No body required. | Updated order; reserved stock is released. Cancelling a paid order sets its refund flag but does not send money. |
| `POST /orders/:id/fulfill` | Record that a paid order has been fulfilled and its held stock has left inventory. | URL: the order ID. No body required. | Updated FULFILLED order; reserved stock decreases with a ledger entry. Requires PAID status. Does not assign individual serials or book a courier. |
| `POST /internal/jobs/expire-reservations` | Release stock held by unpaid orders whose reservation time has expired. | No body required. Invoke manually or through an external job caller. | `{ expired: n }`, up to 100 orders per call. Repeat until `expired` is 0. The app does not run this on an internal timer. |
| `GET /inventory/:sku` | See how much of one product is available, reserved, or quarantined at each location. | URL: the product SKU. No body. | `{ sku, locations: [...] }`; each location includes the three buckets, `atp` (available stock), and `marketplaceAtp` (available minus the safety buffer, with a floor of 0). |
| `POST /inventory/quarantine` | Hold back available stock that needs inspection so it cannot be reserved. | Body: `{ sku, locationCode, qty, reason }`. | `{ sku, locations: [...] }` with updated balances. Moves available to quarantine; insufficient available stock returns 409. The reason is retained as audit context. |
| `POST /inventory/release-quarantine` | Return inspected stock from quarantine to available stock. | Body: `{ sku, locationCode, qty, reason }`. | `{ sku, locations: [...] }` with updated balances. Moves quarantine to available; insufficient quarantine stock returns 409. |

### Try it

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

D2C always starts PENDING_PAYMENT with a TTL; `alreadyPaid: true` is rejected for D2C. Marketplaces (TOKOPEDIA/SHOPEE/TIKTOK) require externalOrderId and always start PAID. Insufficient marketplace stock records OVERSOLD_REFUND_REQUIRED with no partial stock/ledger effect. Safety buffer affects the displayed marketplaceAtp, while reserve uses available as specified in the PRD. Idempotency-Key and (channel, externalOrderId) are database unique keys; use a new key for a new business order. If the supplied keys refer to two different existing orders, the request returns 409 CONFLICT.

Expiry is lazy when creating orders and when attempting a late payment; the job endpoint supports manual/scheduled invocation without an in-process timer. Multi-item operations lock orders before inventory, with inventory rows ordered by SKU/location. Every successful stock move writes its ledger entry in the same transaction. This prototype does not contact a payment gateway or perform actual refunds.

## Serial traceability and verification

### Choose an endpoint

| Endpoint | Why use it? | What to send | What happens / comes back |
| --- | --- | --- | --- |
| `POST /batches` | Register a production batch and generate its unit serials and packaging relationships. | Body: `{ sku, batchCode, quantity, unitsPerCarton, cartonsPerPallet }`. | 201 with batch ID, unit/carton/pallet counts, up to three sample serials, and pallet codes. Quantity 1-5000; units start PRODUCED. Duplicate `batchCode` returns 409. Stock is added by the receive endpoint, not by creating the batch. |
| `POST /batches/:id/receive` | Record that a batch has arrived at an owned location and add it to available stock. | URL: the batch ID. Body: `{ locationCode }`. | Receipt summary. All units move PRODUCED to IN_WAREHOUSE with location and history; stock and its ledger entry commit together. A second receipt returns 409 ALREADY_RECEIVED. |
| `POST /pallets/:code/ship` | Record a pallet shipment to a distributor and deduct its stock from the origin location. | URL: the pallet code. Body: `{ distributorId }`. | Shipment summary; distributor allocation and history are recorded. Units move IN_WAREHOUSE to DISTRIBUTED. All units must share one origin location with enough available stock. Repeating shipment returns 409. |
| `POST /units/:serial/transition` | Administratively record an allowed status change for one unit. | URL: the unit serial. Body: `{ to, actor, note? }`. | Updated serial/status and a history entry. This changes unit status only; it does not deduct stock or record a POS transaction. Invalid transitions return 409 INVALID_TRANSITION. |
| `POST /serials/check` | Public Layer 1 check that a serial is registered and whether the scan looks suspicious. | Body: `{ serial, lat?, lng?, region?, locationSource?, deviceId? }`. Coordinates must be supplied together. No API key required. | Returns `REGISTERED`, `UNKNOWN`, or `SUSPICIOUS`; records a scan but never changes the unit lifecycle or issues loyalty eligibility. |
| `POST /serials/claim` | Prototype Layer 2 consumer claim. The serial is temporarily used as the claim input. | Body: `{ serial, lat?, lng?, region?, locationSource?, deviceId? }`. Coordinates must be supplied together. No API key required. | A non-suspicious SOLD unit returns `CLAIMED` once; replays return `ALREADY_CLAIMED`; units not yet sold return `NOT_YET_SOLD`. No loyalty points are issued. Production should replace serial input with a hidden one-time token. |
| `POST /serials/verify` | Deprecated compatibility alias for the original combined check-and-claim behavior. | Body: `{ serial, lat?, lng?, region?, locationSource?, deviceId? }`. No API key required. | Preserves legacy results such as `AUTHENTIC`, `ALREADY_VERIFIED`, and `loyaltyEligible` for existing clients. New UI and Postman flows use `/serials/check` and `/serials/claim`. |
| `GET /serials/:serial/trace` | Investigate where a unit came from and how its status changed. | URL: the unit serial. No body. | Unit details; batch, carton, pallet, distributor; full status history and the latest 20 scans. Distributor is null when not allocated. |
| `POST /investigations/test-buy` | Record a purchased sample/listing as investigation evidence and compare its reported region with the allocated distributor region. | Body: `{ serial, foundRegion, marketplace, observedPriceIdr, listingUrl?, note? }`. | Trace plus `expectedRegion`, `foundRegion`, and `leakVerdict`: REGION_MISMATCH, NO_MISMATCH, or NOT_ALLOCATED. Saves a TEST_BUY scan; unit status does not change. A mismatch does not confirm wrongdoing. |

### Try it

Run `npm run seed` after migration, then `npm run dev`. Seed prints example serials by their current status, a distributor ID, a pallet code, and curl commands. Fresh seed has IN_WAREHOUSE and DISTRIBUTED examples; it does not fabricate sales or consumer claims.

Use a printed DISTRIBUTED serial as SERIAL below. Layer 1 check returns REGISTERED and does not claim. The admin sale transition followed by Layer 2 claim returns CLAIMED once. These examples use POSIX shell quoting; add `-H 'x-api-key: YOUR_KEY'` to protected requests when configured.

```sh
curl -X POST http://localhost:3000/serials/check \
  -H 'Content-Type: application/json' -d '{"serial":"SERIAL"}'
curl -X POST http://localhost:3000/units/SERIAL/transition \
  -H 'Content-Type: application/json' -d '{"to":"SOLD","actor":"admin","note":"Demo retail sale."}'
curl -X POST http://localhost:3000/serials/claim \
  -H 'Content-Type: application/json' -d '{"serial":"SERIAL","deviceId":"demo-consumer"}'
curl http://localhost:3000/serials/SERIAL/trace
```

Serials are normalized with trim/uppercase. Layer 1 returns serial, result, reasons, and optional product; it never exposes internal status, packaging, or distributor. UNKNOWN serials are recorded with a null unit reference. Layer 2 returns the same safe product context plus `loyaltyEligible`; only a successful SOLD -> CONSUMER_VERIFIED claim is eligible. The legacy verify alias preserves the original combined response.

Scan evaluation and the claim run under the same unit lock and transaction. Impossible travel checks earlier coordinates against configured distance/speed thresholds (elapsed time has a one-minute floor). Device spread counts distinct devices over 24 hours including the current scan; three devices trigger SUSPICIOUS by default. Suspicious scans never claim. Region alone does not block verification; explicit region takes precedence over GPS-derived region and absent location is allowed. These are prototype heuristics, not proof of counterfeiting.

The manual transition endpoint changes serial status/history only; use batch receipt and pallet shipment for quantity movements. Its ownstore shortcut IN_WAREHOUSE -> SOLD requires a `pos:` actor prefix; it does not implement a physical POS transaction or deduct stock. POS quantity reconciliation is M3. Actor labels are caller-supplied prototype audit context. Test-buy records a distributor region mismatch as REGION_MISMATCH, the same region as NO_MISMATCH, or no allocation as NOT_ALLOCATED; it never changes unit status.

M2 tests cover every state-machine pair, the full API lifecycle, duplicate receive/ship, competing ship/order, ten parallel claims, simultaneous distinct devices, anomaly/non-anomaly cases, exact bigint test-buy evidence, trace limits, random serial format, bulk generation to 5000 units, a forced generator collision against the real database UNIQUE constraint, and sequential seed idempotency. Every HTTP concurrency test calls assertInventoryConsistent(). The foundation API-key test now exercises the implemented public verify endpoint.

## Offline POS sync

### Choose an endpoint

| Endpoint | Why use it? | What to send | What happens / comes back |
| --- | --- | --- | --- |
| `POST /pos/sync` | Send sales already made at a physical store, including sales recorded while offline, and reconcile them with central stock. | Body: `{ deviceId, storeCode, transactions: [...] }`. Each sale has `clientTxnId`, `occurredAt`, `totalAmount`, optional `paymentMethod`, and `items: [{ sku, qty, unitPrice, serials? }]`. Reuse the same device/transaction IDs for retries. | HTTP 200 with `{ results: [...] }` for a valid batch. Each sale is ACCEPTED, DUPLICATE, or REJECTED. A committed sale affects stock once; duplicates return its saved result. Conflicting online reservations may be cancelled and paid orders flagged for refund. No cashier client, payment capture, or refund transfer is implemented. |

**Read each sale's result, not only HTTP 200.** ACCEPTED can still contain `serialIssues`, order `conflicts`, or stock shortfalls requiring investigation. DUPLICATE means the original transaction was already processed; it is not a second sale. REJECTED means that sale was not committed and needs correction or retry as appropriate.

### Try it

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

## Command center

### Choose an endpoint

These reports read existing data; they do not change stock, orders, or unit status.

| Endpoint | Why use it? | What to send | What happens / comes back |
| --- | --- | --- | --- |
| `GET /command/inventory` | Get an overall stock view across products and owned locations. | No body or query parameters. | `{ locations: [...], totals: [...] }` with available, reserved, and quarantine balances per location and totals per SKU. |
| `GET /command/days-of-inventory` | Estimate how many days available stock would last if recent outgoing stock continues at the same average rate. | URL query: `sku`, `locationCode`, optional `windowDays` (default 14). | Available stock, recent outflow, daily average, estimated days, and OK/LOW/CRITICAL alert. No outflow means null days, not zero. Outflow includes distributor shipments, so this is not a consumer-sales forecast. Missing stock row returns 404. |
| `GET /command/distribution-anomalies` | Prioritize distributors for investigation when observed units appear outside their allocated region. | No body or query parameters. | `{ distributors: [...] }` with distinct eligible-unit counts, mismatch ratio, region-mismatch test-buy event count, and a flag. Defaults require at least 5 units and a ratio of at least 20%; the flag is an investigation signal, not a confirmed violation. |

### Try it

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
