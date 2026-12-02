# Architecture

This document describes the code and schema through M5. [PRD.md](PRD.md) defines scope; [DECISIONS.md](DECISIONS.md) records implementation choices. The owner's [PRODUCT_DEFENSE.md](PRODUCT_DEFENSE.md) contains the product discussion.

## 1. System boundary and technology choices

The prototype is one Express application and one PostgreSQL database. It connects serialized product evidence with quantity-based stock, online orders, and physical POS sales. PostgreSQL is the authority for stock and duplicate processing. A browser demo calls the same business APIs as other clients.

| Choice | Why it fits this prototype | Trade-off |
| --- | --- | --- |
| Node.js 20+, JavaScript ES modules | One readable language across HTTP services, scripts, and browser demos | Runtime validation remains necessary |
| Express 4 + asyncHandler | Small, explicit request pipeline with centralized error handling | Routing and service boundaries are maintained by convention |
| PostgreSQL 16 | Transactions, row locks, unique keys, foreign keys, and checks protect shared state | Contended rows can make requests wait |
| pg + raw parameterized SQL | The stock guard and CAS are visible and easy to defend in an interview | Repositories own mapping and SQL maintenance |
| zod + dotenv | Validate requests and environment settings at their boundaries | Validation does not replace database constraints |
| Modular monolith | Stock, order, serial history, and POS effects can commit together without distributed coordination | Modules share a deployment and database |
| Vanilla HTML/CSS/JavaScript | M5 demonstrates real API behavior without a build step | It is a demo, not an offline cashier application |
| Vitest + real PostgreSQL | Tests exercise actual locking, rollback, and uniqueness behavior | A separate disposable database is required |

There is no ORM, Redis, queue, payment gateway, or full account/auth system. Local PostgreSQL is the normal setup; Compose is an optional reviewer convenience. See [README.md](README.md) for setup, configuration, endpoints, and demo instructions.

## 2. Components and data flow

```mermaid
flowchart LR
    B[Vanilla browser demo] -->|HTTP JSON| A[Express app]
    C[Consumer / admin / POS API caller] -->|HTTP JSON| A
    A --> R[Routes: validation + asyncHandler]
    R --> S[Services: business rules + transactions]
    S --> Q[Repositories: parameterized SQL]
    Q --> P[(PostgreSQL 16)]
    P -->|rows / committed result| Q
    Q --> S
    S --> R
```

Open the companion [system overview HTML](docs/diagrams/system-overview.html) in a browser, or view its [standalone SVG](docs/diagrams/system-overview.svg). It shows module responsibilities inside the single application. The HTML contains inline SVG and CSS with system fonts, so it works without network access.

The normal request path is `routes.js -> service.js -> repo.js`. Routes validate input and choose HTTP responses. Services coordinate business operations and own transactions. Repositories execute SQL and map snake_case database columns to camelCase JSON. POS reuses inventory repository primitives and the serial state machine instead of introducing a second stock model.

| Component | Current responsibility | Owning source |
| --- | --- | --- |
| App and middleware | Serve public web assets, check optional API key, parse JSON, mount modules, normalize errors | [src/app.js](src/app.js), [apiKey.js](src/middleware/apiKey.js), [errors.js](src/lib/errors.js) |
| Inventory | Reserve/release/fulfill, orders, payments, expiry, quarantine, ATP | [inventory/service.js](src/modules/inventory/service.js), [inventory/repo.js](src/modules/inventory/repo.js) |
| Serial | Batch/packaging creation, receipt, shipment, state transitions, verification, trace, test-buy | [serial/service.js](src/modules/serial/service.js), [serial/repo.js](src/modules/serial/repo.js) |
| POS sync | Per-sale idempotency, physical stock reconciliation, serial evidence, stored replay results | [pos-sync/service.js](src/modules/pos-sync/service.js), [pos-sync/repo.js](src/modules/pos-sync/repo.js) |
| Command center | Read-only stock totals, days of inventory, distributor scan patterns | [command/service.js](src/modules/command/service.js), [command/repo.js](src/modules/command/repo.js) |
| Database support | Pool of 10 connections; transaction rollback and bounded retry | [pool.js](src/db/pool.js), [tx.js](src/db/tx.js) |
| Demo and setup | Public web files; repeatable sequential seed; transactional migrations | [web/](web/), [seed.js](scripts/seed.js), [migrate.js](scripts/migrate.js) |

`createApp()` constructs the app without listening; `server.js` starts it. Static files are mounted before the API-key middleware. When `API_KEY` is configured, business APIs require `x-api-key`, except `GET /health` and `POST /serials/verify`. An empty key disables the check. This is a prototype access gate, not role-based authorization; actor strings are caller-supplied audit labels.

Expected API errors use `{ "error": { "code": "...", "message": "...", "details": {} } }`: validation 400, unauthorized 401, not found 404, business conflicts 409. POS uses per-transaction result errors inside a valid batch's HTTP 200 response. Unexpected failures are logged and return a generic error.

## 3. Data model and ERD

The actual business schema is [001_init.sql](db/migrations/001_init.sql). The migration runner also creates `schema_migrations(filename PK, applied_at)` and applies each unrecorded file with its tracking row in one transaction. An EXCLUSIVE table lock serializes the migration check/apply step.

The ERD shows declared foreign keys, including optional relationships. It does not imply that every parent already has children.

```mermaid
erDiagram
    products ||--o{ inventory : sku
    locations ||--o{ inventory : location_code
    products ||--o{ batches : sku
    locations o|--o{ batches : received_location
    batches ||--o{ pallets : batch_id
    distributors o|--o{ pallets : distributor_id
    pallets ||--o{ cartons : pallet_id
    batches ||--o{ cartons : batch_id
    cartons ||--o{ units : carton_id
    batches ||--o{ units : batch_id
    products ||--o{ units : sku
    locations o|--o{ units : location_code
    units ||--o{ unit_status_history : unit_id
    units o|--o{ scan_events : unit_id
    locations ||--o{ orders : location_code
    orders ||--o{ order_items : order_id
    products ||--o{ order_items : sku
    orders ||--o{ payments : order_id
    locations ||--o{ pos_transactions : store_code

    inventory {
        text sku PK,FK
        text location_code PK,FK
        int available
        int reserved
        int quarantine
        int min_stock
    }
    units {
        uuid id PK
        text serial UK
        uuid batch_id FK
        uuid carton_id FK
        text sku FK
        text status
        text location_code FK
    }
    orders {
        uuid id PK
        text idempotency_key UK
        text channel
        text external_order_id
        text status
        timestamptz reserve_expires_at
        boolean refund_required
        bigint total_amount
    }
    order_items {
        uuid order_id PK,FK
        text sku PK,FK
        int qty
        bigint unit_price_idr
    }
    payments {
        uuid id PK
        uuid order_id FK
        text payment_ref UK
        bigint amount
        text status
    }
    pos_transactions {
        uuid id PK
        text device_id
        text client_txn_id
        text store_code FK
        timestamptz occurred_at
        timestamptz received_at
        jsonb payload
        jsonb result
    }
    inventory_movements {
        bigserial id PK
        text sku
        text location_code
        text from_bucket
        text to_bucket
        int qty
        text reason
        text ref_type
        text ref_id
    }
```

`inventory_movements` is a standalone ledger in the ERD: its SKU/location and generic reference columns have no declared foreign keys. Repositories write these references in the same transaction as the business effect. `pos_transactions` stores items in JSON payload/result rather than a separate POS item table. Its device/sale key is composite; so is `(channel, external_order_id)` on orders. Single-column `UK` labels in the diagram do not replace these composite constraints.

| Data group | Important schema guarantees and meaning |
| --- | --- |
| products, locations, distributors | SKU/code/UUID identities; nonnegative bigint price and safety buffer; location type check |
| inventory | One row per SKU/location; available, reserved, quarantine, and min_stock cannot be negative |
| batches, pallets, cartons, units | Unique batch/packaging codes and serials; packaging foreign keys; allowed unit status values |
| unit_status_history, scan_events | Unit history; optional unit reference for unknown scans; reasons/metadata in JSONB; allowed scan sources |
| orders, order_items, payments | Unique idempotency key, unique channel/external ID pair, unique payment reference; positive item quantity; nonnegative bigint money; allowed statuses |
| pos_transactions | Unique device/client transaction pair; store FK; original payload and committed result snapshot |
| inventory_movements | Positive quantity and allowed bucket names; EXTERNAL represents stock outside owned inventory |

Money is integer IDR stored as `bigint`; application calculations use `BigInt`, and money responses use decimal strings to avoid JavaScript precision loss. Event timestamps use `timestamptz` and represent instants; JSON timestamps are serialized in UTC. POS keeps both device `occurred_at` and server `received_at`. The prototype does not guarantee the device clock is accurate.

Indexes support movement SKU/location/time, carton/pallet lookup, unit carton/status lookup, unit history/scans by time, and order expiry. Primary and unique keys also create indexes. The schema checks allowed status values, but transition edges, packaging consistency, ledger correspondence, and active-order totals are enforced by services and tested invariants rather than database triggers.

## 4. Transaction and locking model

All multi-step business writes use `withTransaction(fn)`. It checks out one pool client, issues `BEGIN`, runs the callback on that client, and commits or rolls back before release. No custom isolation level is set; normal PostgreSQL READ COMMITTED behavior is used. Correctness relies on guarded statements, locks, unique constraints, and transaction boundaries rather than assuming every transaction is serializable.

SQLSTATE `40001` (serialization failure) and `40P01` (deadlock) retry the entire callback up to three times after the first attempt: four attempts total. Other errors are not retried. A failed rollback causes the connection to be discarded. POS also raises `40001` when reconciliation discovers a newly committed reservation after stock locking, allowing the same bounded restart path. Exhausted retries remain errors; retry is a fallback, not a promise that contention never fails.

The shared lock order is:

1. Existing order rows first, in ID order when several are involved.
2. Inventory rows, sorted by SKU then location using the database's ordering.
3. Unit rows last, in serial order for bulk operations.

Batch receipt and pallet shipment also take their batch/pallet lock before inventory and units to prevent duplicate processing. A serial-only operation locks its unit and never later acquires inventory or order locks. POS fast-path deductions take inventory locks only; if fallback is needed, rollback to its savepoint removes those effects and locks before acquiring order locks. Business victim priority is separate from physical lock acquisition order.

The services avoid external side effects inside retryable callbacks. Payment capture/refund here means database records and flags, with no gateway call.

## 5. Stock, orders, and payment

### Atomic reservation

The reserve statement in `inventory/repo.js` is:

```sql
-- ATOMIC: The source bucket guard is rechecked after concurrent writers commit.
UPDATE inventory
SET available = available - $3,
    reserved = reserved + $3,
    updated_at = now()
WHERE sku = $1 AND location_code = $2 AND available >= $3;
```

The condition and deduction are one statement. A competing writer waits for the row lock, then PostgreSQL rechecks the condition against the updated row. `rowCount = 1` means success; zero means no reservation. Reading stock first does not grant permission to sell it. POS's preliminary read is only a fast-path hint; its guarded UPDATE still decides success. Nonnegative CHECK constraints provide another defense.

`moveStock` writes the corresponding ledger movement only after a successful update, on the same transaction client. Release and fulfillment guard reserved stock; quarantine and unquarantine guard their source buckets. Receipt uses an incrementing UPSERT; shipment uses a guarded available deduction. A failed later step rolls back both balances and ledger rows.

### Order flow

1. Validate a location and up to 20 unique SKU items. Claim the order's database idempotency key(s) before reserving stock.
2. Lock matching expired orders, gather all of their items, and prelock the union of their stock keys and the new order's keys in sorted order. Lazy expiry releases whole orders, including other SKUs.
3. Reserve items in SKU order. D2C starts `PENDING_PAYMENT` with a default 15-minute TTL; insufficient stock rolls back the whole operation with `OUT_OF_STOCK`.
4. Marketplace orders require an external ID and start `PAID`. If an item cannot be reserved, a savepoint rolls back every partial reservation and its movements while preserving the order as `OVERSOLD_REFUND_REQUIRED` with its refund flag.
5. Payment moves an unexpired pending order to `PAID`; fulfillment moves reserved stock to EXTERNAL. Cancellation releases reserved stock and flags a previously paid order for refund.

ATP is available stock. Reported marketplace ATP is `max(0, available - safety buffer)`. The reservation guard itself uses available, as recorded in DECISIONS.md; the buffer is not a separate hard reservation limit.

Order status updates use source-status CAS. The payment capture guard also requires `reserve_expires_at > now()`. A late payment can expire the reservation, release its stock, and save a `REFUND_REQUIRED` payment. The service returns the expected 409 as data from the transaction callback so these records commit before HTTP responds; throwing inside the callback would incorrectly undo the refund evidence. A refund flag does not execute a refund.

Expiry is lazy during order creation and late payment. `POST /internal/jobs/expire-reservations` expires up to 100 orders per call using `ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED`; callers repeat it until no more are expired. There is no timer or configured scheduler in M5.

### Database idempotency

| Operation | Database key | Replay behavior |
| --- | --- | --- |
| Create order | `idempotency_key UNIQUE` and `(channel, external_order_id) UNIQUE` | INSERT ON CONFLICT DO NOTHING; return the existing order with 200/idempotentReplay; conflicting keys pointing at different orders return 409 |
| Pay order | `payment_ref UNIQUE` | Claim reference before the effect; return original payment capture/refund outcome; another order cannot reuse the reference |
| POS sale | `(device_id, client_txn_id) UNIQUE` | Claim sale before effects; return the saved result snapshot as DUPLICATE |

Without a key, independent D2C requests are independent orders. Order replay returns current order details, not an immutable create-response snapshot. Payment rows preserve the original payment outcome even if the order later changes. Reusing a valid POS key with a changed valid payload replays the first saved result; the server does not compare payload hashes. These are database guarantees for committed effects, not an exactly-once network delivery guarantee.

## 6. Serialization, CAS, and scan evidence

Batch creation generates pallet/carton identities and bulk inserts units with `unnest`. Serials contain 60 random bits in twelve Crockford base32 characters (`MG-XXXX-XXXX-XXXX`). A unique serial constraint is authoritative; only rejected collision rows are regenerated. Initial production and each later status change get history rows.

```mermaid
stateDiagram-v2
    PRODUCED --> IN_WAREHOUSE: batch receive
    IN_WAREHOUSE --> DISTRIBUTED: pallet shipment
    DISTRIBUTED --> SOLD: retail sale
    IN_WAREHOUSE --> SOLD: own channel, pos actor
    SOLD --> CONSUMER_VERIFIED: successful consumer claim
```

The pure `canTransition` function checks allowed edges. Repository updates use compare-and-set (CAS): the caller states both the expected source status and destination. The essential guard, simplified from `serial/repo.js`, is:

```sql
-- ATOMIC: Only the expected source state can change, so two claims cannot both win.
UPDATE units SET status = $3, updated_at = now()
WHERE serial = $1 AND status = $2 RETURNING id;
```

The real statement also updates location/sale/verification metadata and writes history in the same transaction. Unit row locking serializes scan evaluation as well as the claim, so simultaneous devices cannot all evaluate an incomplete scan history. Scan time is sampled after acquiring that lock with `clock_timestamp()`.

Verification normalizes the serial and records one scan for each valid request. Unknown serials have a null unit reference. Result priority is UNKNOWN, then SUSPICIOUS, then unit status: pre-sale units return NOT_YET_SOLD; SOLD can become AUTHENTIC once; verified units return ALREADY_VERIFIED. Only AUTHENTIC sets `loyaltyEligible=true`. Suspicious scans never claim.

Impossible travel compares earlier geolocated scans using distance/speed thresholds (defaults 100 km and 900 km/h, with a one-minute elapsed floor). Device spread counts distinct devices in a 24-hour window including the current scan (default threshold three). Location is optional; explicit region overrides GPS-derived region. Region mismatch alone does not deny authenticity. These are investigation signals and do not prove a physical item is genuine or counterfeit.

Admin trace follows unit -> carton -> pallet -> distributor, with full status history and the latest 20 scans. Test-buy stores declared-region and listing/price evidence in a scan event, returning REGION_MISMATCH, NO_MISMATCH, or NOT_ALLOCATED based on distributor allocation. REGION_MISMATCH means the reported region differs from the allocated region, not confirmed distributor wrongdoing. Public verification omits internal status and distribution details.

Quantity accounting and serial evidence are separate models. D2C fulfillment does not assign individual serials. The generic unit-transition endpoint changes status/history only; it does not receive, ship, or sell quantity. Dedicated receipt, shipment, and POS operations own stock effects. The `pos:` shortcut is a prototype convention, not proof of a cashier's identity.

## 7. POS reconciliation: physical sale wins

Open the companion [POS reconciliation HTML](docs/diagrams/pos-reconciliation.html) or [standalone SVG](docs/diagrams/pos-reconciliation.svg). It focuses on one schema-valid sale; batch validation and error responses are described here.

`POST /pos/sync` validates an envelope with deviceId, storeCode, and 1–200 transactions. It processes sales sequentially within that batch, each in its own database transaction. Separate HTTP calls can overlap. A malformed envelope returns 400; a valid envelope returns 200 with ACCEPTED, DUPLICATE, or REJECTED per sale. Individual invalid sales do not discard successful neighbors. Because storeCode belongs to the envelope, an invalid/non-store location rejects all its sales. Rejected attempts roll back their claims and can be corrected and retried.

The first business claim is:

```sql
-- ATOMIC: The unique key makes a duplicate wait for the first transaction's outcome.
INSERT INTO pos_transactions
  (device_id, client_txn_id, store_code, occurred_at, total_amount, payment_method, payload)
VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
ON CONFLICT (device_id, client_txn_id) DO NOTHING RETURNING id;
```

If the insert returns no row, read the original stored result and return DUPLICATE. Otherwise, stock, serial history, and `pos_transactions.result` commit together. If a response is lost after commit, retrying the key returns the original result without repeating effects. Replay still requires a schema-valid payload and a valid store.

### Fast path and conflict path

1. Under a savepoint, attempt guarded available deductions for all sale items in database SKU order, writing their movements. If all succeed, proceed to serials.
2. If any item fails, roll back every fast-path effect and lock acquired after the savepoint. Lock relevant pending/paid orders by ID; gather every item from those orders; create missing zero inventory rows and lock all affected stock keys in sorted order.
3. Recheck candidate IDs after stock locking. A new reservation candidate triggers a whole-transaction retry, rather than acquiring more order locks while holding stock locks.
4. Choose victims by business priority: PENDING_PAYMENT before PAID, newest first, ID as tie-breaker. CAS a selected order to CANCELLED_STOCK_CONFLICT and release **all** its items. Paid victims set refundRequired=true; pending victims do not. This preserves the active-order reservation invariant even for multi-item victims.
5. Consume available stock, including released stock. Surplus released from a victim remains available. Quarantine is untouched. If shortage remains, accept the physical sale and report requested/deducted/shortfall; human reconciliation follows.
6. Lock optional serials last in serial order. Eligible IN_WAREHOUSE/DISTRIBUTED units become SOLD via CAS, with device occurredAt and `pos:<deviceId>` history. UNKNOWN_SERIAL, ALREADY_SOLD, INVALID_STATUS, or SKU_MISMATCH is reported without rejecting the physical quantity sale. Serial location does not cause an automatic stock transfer.
7. Save the complete result snapshot and commit. ACCEPTED includes stockAdjustments, serialIssues, and conflicts; DUPLICATE returns the stored result. Unexpected processing failures roll back that sale and return REJECTED/INTERNAL_ERROR after logging.

Example: store stock starts at one. An online order reserves it, leaving available=0/reserved=1. A delayed physical sale arrives. POS cancels the online order, releases its reservation, and consumes the released unit. Final balances are 0/0. If the online order was paid, its refund flag is true; the prototype performs no refund transfer.

## 8. Ledger and invariants

`inventory` stores current balances; `inventory_movements` records how they changed. This is a transactional balance plus audit ledger, not an event-sourced runtime. Services insert ledger rows and do not edit/delete them. Append-only behavior is an application convention: there is no database trigger or privilege rule preventing a direct SQL operator from rewriting the ledger.

| Reason | Movement |
| --- | --- |
| RECEIVE | EXTERNAL -> AVAILABLE |
| RESERVE / RELEASE | AVAILABLE -> RESERVED / RESERVED -> AVAILABLE |
| FULFILL | RESERVED -> EXTERNAL |
| SHIP_DISTRIBUTOR / POS_SALE | AVAILABLE -> EXTERNAL |
| QUARANTINE / UNQUARANTINE | AVAILABLE -> QUARANTINE / QUARANTINE -> AVAILABLE |
| POS_DISCREPANCY | Existing stock: AVAILABLE -> EXTERNAL; missing quantity: EXTERNAL -> EXTERNAL |

For a shortage, the net-zero EXTERNAL marker records evidence without inventing stock or debiting a nonexistent balance. Example: requested=3, available=1, no victims. Deduct one with POS_DISCREPANCY, record two EXTERNAL -> EXTERNAL, return shortfall=2, and keep available=0. This representation is an existing documented extension of the PRD's underspecified zero-stock case (see M3 decisions).

The shared test helper `assertInventoryConsistent()` verifies, for every SKU/location:

- All three balances are nonnegative.
- Reserved equals the sum of order-item quantities for PENDING_PAYMENT and PAID orders at that location.
- Each bucket equals its incoming ledger quantities minus outgoing quantities.

Unique constraints additionally protect committed POS effects, payment references, order keys, and serial identity. CAS plus transactional history protects state changes and the single consumer claim. Cross-table invariants are not continuously checked by a production monitoring job; they are preserved by the write paths and verified by tests.

## 9. Reports and M5 demo

Each command report executes one SELECT; service calculations use those returned rows. Reports do not lock or write business state. Separate requests can observe different committed snapshots.

- Inventory returns per-location balances and per-SKU totals, including existing inventory rows only.
- Days of inventory is available / average daily outflow. It counts FULFILL, POS_SALE, and SHIP_DISTRIBUTOR movements to EXTERNAL within the requested window (default 14 days), excluding future entries and POS_DISCREPANCY. Zero outflow yields null DOI. Available <= min_stock is still CRITICAL; otherwise defaults are CRITICAL below seven days and LOW below fourteen.
- Distribution counts distinct units with at least one eligible CONSUMER/TEST_BUY/AUDIT scan with a non-null, non-UNKNOWN region across all history (totalGeolocatedUnits). A unit with at least one eligible region differing from its distributor region contributes once to mismatchedUnits, even if it also has matching scans. mismatchRatio = mismatchedUnits / totalGeolocatedUnits (zero with no sample). A distributor is flagged only when the unique-unit sample meets LEAK_MIN_SAMPLE (five) and the ratio meets LEAK_RATIO_THRESHOLD (20%). regionMismatchTestBuys separately counts TEST_BUY events with result REGION_MISMATCH; these are reported location differences, not confirmed violations. Repeated scans of one unit cannot satisfy the default minimum sample.

The M5 page runs ten different concurrent orders with `Promise.all`, sends the same POS payload twice, verifies serials, and displays command tables. It uses real API results. Seed creates isolated SKU-DEMO-001 stock at DEMO_RACE=1 and DEMO_POS=10 through existing batch services; sequential seed reruns preserve balances. Race repetition can explicitly cancel only the winner known to the page. Reload loses that reference. The POS payload/UUID and API key live only in page memory; a new sale/reload gets a new sale identity. This is neither persistent outbox storage nor an offline-first client.

## 10. Design only: device outbox

**Not implemented through M5.** A future cashier client could persist a completed sale and a PENDING outbox row in one local SQLite/IndexedDB transaction. It would generate clientTxnId once, keep a stable deviceId, and retry the same immutable sale payload until the server acknowledges ACCEPTED or DUPLICATE. Only then would it mark that row SYNCED. A crash or lost response would leave it retryable; a REJECTED item would need correction or operator attention rather than being marked synced. Retries and backoff would belong to that future client.

Offline stock would be a stale snapshot, so it could conflict with online reservations. The implemented server reconciliation handles this case, but M5 does not implement local durability, sync scheduling, device enrollment, or cashier inventory storage. The outbox is a device design, not a server queue or a new backend service.

## 11. Design only: serverless deployment

**M6 is not implemented.** The current entry point is a local listening process with a pool maximum of ten. There is no Vercel function adapter, deployment configuration, Neon setup, or deployed reservation cron in this repository.

If deployment is requested later, the PRD proposes an adapter exporting createApp(), routing to the function, a pooled database connection string, and a smaller pool (three to five per instance). Multiple function instances multiply the connection budget. Transactions must keep one checked-out client; session-level features should be avoided. An external scheduler would need to invoke the existing expiry endpoint, respect its POST method and configured API-key header, and handle batches of 100. Scheduler compatibility and protection would need verification; no scheduler behavior is claimed here. Tests must continue using a separate `_test` database and never a deployed business database.

## 12. Validation and limits

The test setup validates both TEST_DATABASE_URL and the connected database name ending in `_test`, rejects database override parameters, then redirects the application pool before importing app code. Vitest runs files serially, migrates the real test database, and truncates business tables with identity reset between tests.

Concurrency tests start Express on an ephemeral port and overlap real fetch requests with Promise.all. Inventory tests cover last-unit contention, multi-item lock ordering, idempotency, expiry, payment/lifecycle races, and quarantine. Serial tests cover competing transitions, single claims, and simultaneous device evidence. POS tests cover duplicate batches, pending/paid conflicts, full victim release, shortfalls, fallback rollback, and concurrent order operations. These HTTP concurrency tests call the shared inventory consistency helper. Foundation, command, and web tests cover their respective boundaries. See [tests/](tests/) for executable evidence and the PR for the latest run result.

Important limits are intentional: no real payment/refund integration, loyalty ledger, marketing attribution pipeline, marketplace integration, full authentication, QR image generation, or offline cashier client. Distributor inventory is outside the owned stock model. Scan/location and caller-provided device/actor evidence remain prototype signals. Direct SQL can bypass service-level transition and ledger rules. The diagrams summarize source behavior; PRD and the linked source files remain the detailed references.
