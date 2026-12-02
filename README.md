# MGMI Traceability Prototype

Backend take-home assignment for mGanik Group: serialized products, safe omnichannel inventory, and offline POS reconciliation.

Current milestone: **M1 — inventory and orders**. Atomic stock movements, order/payment lifecycles, idempotency, quarantine, and reservation expiry are implemented. Serial operations, POS sync, command center, and UI belong to later milestones.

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

`npm run seed` still prints the foundation notice and changes no data. The complete demo seed requires later serial services. Use the transactional fixture below for the M1 API demo. There is no browser UI yet.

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
| `LEAK_MIN_SAMPLE` | `5` |
| `LEAK_RATIO_THRESHOLD` | `0.2` |
| `DOI_CRITICAL_DAYS` | `7` |
| `DOI_LOW_DAYS` | `14` |
| `DEFAULT_FULFILLMENT_LOCATION` | `CENTRAL_WH` |

Settings are centralized; serial and command-center settings are reserved for later milestones. Invalid environment values fail at startup.

When `API_KEY` is set, send it as `x-api-key`. `GET /health` and `POST /serials/verify` are public exceptions; the latter endpoint is not implemented yet. Public static files will be mounted before the key middleware in M5.

## Migrations and tests

`npm run migrate` applies SQL files in filename order. Each migration and its `schema_migrations` record commit together. A transaction-scoped table lock serializes runners before they check the migration record. Repeating the command does not reapply completed migrations.

`npm test` uses Vitest and a real PostgreSQL database with a pool of 10 connections. The setup redirects the application pool to `TEST_DATABASE_URL` before importing application code. Both the URL and the connected database must have a name ending in `_test`; database override parameters are rejected. Tests migrate that database and truncate business tables with identity reset before each test. **Test data is disposable.** Never use a database containing data you want to retain as the test target.

Foundation tests cover health, API key behavior, standard errors, unsafe test database rejection, migration idempotency, transaction commit/rollback, and bounded retries for PostgreSQL `40001` and `40P01`. Retry tests raise SQLSTATE errors in real PostgreSQL.

`tests/inventory.concurrency.test.js` starts the app on an ephemeral HTTP port and uses parallel fetch requests against the real database. It covers last-unit contention (10 requests), five units (20 requests), random quantities, both order idempotency keys, payment idempotency, reversed multi-item ordering, marketplace partial rollback, lazy/job expiry, and competing lifecycle/quarantine actions. Every test checks `assertInventoryConsistent()`: reserved equals active order quantities, all buckets are nonnegative, and each bucket equals its net ledger movements.

## M1 API demo

After migrating the local `mgmi` database, execute this fixture in psql or pgAdmin connected to **mgmi**. It adds five units only if that SKU/location inventory row does not exist; rerunning it never resets existing reservations or replenishes stock.

```sql
BEGIN;
INSERT INTO products (sku, name, price_idr, marketplace_safety_buffer)
VALUES ('SKU-NUTRI-001', 'mGanik Functional Blend 500g', 450000, 2)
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

## Code layout

- `src/app.js`: Express app factory; `src/server.js`: listening process
- `src/config.js`: validated environment settings
- `src/db/`: pool and transaction helper
- `src/lib/` and `src/middleware/`: shared request/error handling
- `src/modules/inventory/`: routes/validation, transactional business services, SQL repository
- `db/migrations/`: schema from PRD section 4
- `scripts/`: migration runner and seed entry point
- `tests/`: guarded database setup, server helper, foundation tests

`PRODUCT_DEFENSE.md` contains headings only and is owned by the assignment author. Architecture documentation will be drafted only when requested after M5. Non-trivial implementation choices are recorded in `DECISIONS.md`.
