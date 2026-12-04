# MGMI Traceability Prototype

A runnable backend prototype tracking serialized products from production to consumers, with PostgreSQL enforcing stock integrity and safe concurrent operations.

- **Traceability and anti-counterfeit:** product lifecycle, distributor tracing, scan anomalies, and one-time consumer claims.
- **Omnichannel inventory:** atomic reservations, idempotent orders/payments, and an append-only stock ledger.
- **Offline POS reconciliation:** accept physical sales once, replay safely, and reconcile conflicts with online reservations.

Built with Node.js 20+, JavaScript ES modules, Express 4, PostgreSQL 16, raw parameterized SQL, and Vitest. The browser demo is optional; all business flows are available through the API.

[Architecture](ARCHITECTURE.md) · [Product Defense](PRODUCT_DEFENSE.md) · [Postman walkthrough](docs/postman/README.md) · [API reference](docs/API.md) · [Implementation decisions](DECISIONS.md)

## Quick start

### 1. Prepare PostgreSQL 16 (choose one)

**Local installation:** start PostgreSQL and run these statements individually through an administrator connection in psql or pgAdmin:

```sql
CREATE ROLE mgmi LOGIN PASSWORD 'mgmi';
CREATE DATABASE mgmi OWNER mgmi;
CREATE DATABASE mgmi_test OWNER mgmi;
```

Reuse existing databases/credentials if already configured. These credentials are local demo defaults.

**Optional Docker:** reviewers who prefer containers can run:

```sh
docker compose up -d
```

Wait for PostgreSQL to become healthy. This provisions both databases on a new volume; initialization does not rerun on an existing volume. Port 5432 must be free.

### 2. Configure the environment

Copy `.env.example` to `.env` and adjust the database URLs. In PowerShell:

```powershell
Copy-Item .env.example .env
```

On macOS/Linux, use `cp .env.example .env`.

| Variable | Local default |
| --- | --- |
| `DATABASE_URL` | `postgres://mgmi:mgmi@localhost:5432/mgmi` |
| `TEST_DATABASE_URL` | `postgres://mgmi:mgmi@localhost:5432/mgmi_test` |
| `PORT` | `3000` |
| `API_KEY` | Empty (API key check disabled) |

Tests require a disposable database ending in `_test`. They migrate and truncate that database; guards check both the URL and connected database before use. Never point tests at data you want to keep.

### 3. Install, validate, and launch

```sh
npm i
npm run migrate
npm test
npm run seed
npm run dev
```

Open [the browser demo](http://localhost:3000) or import the [Postman collection](docs/postman/MGMI.postman_collection.json) and [local environment](docs/postman/Local.postman_environment.json). [Health](http://localhost:3000/health) returns `{"status":"ok"}`. No frontend build step is required; `npm start` runs without watch mode.

## Try the three core flows

| Flow | Browser demo | Expected result |
| --- | --- | --- |
| Verify a serial | Copy a DEMO_POS serial from seed output, sell it in the POS panel, then verify it twice | `AUTHENTIC`, then `ALREADY_VERIFIED`; unsold units return `NOT_YET_SOLD` |
| Compete for the last unit | Fire ten simultaneous orders; cancel the winner before repeating | One `201`, nine `409 OUT_OF_STOCK`; available 0, reserved 1 |
| Replay an offline sale | Send the same POS batch twice | `ACCEPTED`, then `DUPLICATE`; stock decreases once |

Load the operational tables to inspect stock, days of inventory, and distribution signals. For API-only review, follow the numbered [Postman walkthrough](docs/postman/README.md): its 40 requests cover the 22 current walkthrough endpoints and chain response IDs automatically, including the two-layer serial check/claim, order/payment/fulfillment, quarantine, cancellation, distributor shipment, and test-buy.

For browser serial selection, expand **Data Serial Demo**, paste only the `{"demoSerials": [...]}` JSON block printed by `npm run seed`, and click **Baca Data Serial**. Each entry contains `location_code` and `serial`. **Gunakan Serial** is available only for DEMO_POS and fills both the verification and POS inputs without sending a request. Select **Siapkan transaksi baru** before replacing a serial in an existing POS replay. Pasted data stays in page memory and does not represent current unit status; other locations are displayed for reference only.

Results show labeled verification facts, race counts, POS delivery badges, and before/after stock tables. Expand **Detail** for request IDs or POS metadata, then **JSON mentah** for complete two-space-indented responses with syntax colors. Missing values remain unknown (`—`); partial POS responses remain visible if a later request fails. ACCEPTED may still contain serial issues, conflicts, or stock adjustments requiring investigation.

Seed creates the main product with 60 available units at CENTRAL_WH and 10 at STORE_JKT_01 after a 60-unit distributor shipment. Browser fixtures use a separate SKU at DEMO_RACE (1 unit) and DEMO_POS (10 units). Seed also records one region-mismatch test-buy; this alone does not meet the five-unit threshold for a distributor flag.

**Repeating demos:** seed preserves existing stock, reservations, and lifecycle state; it never resets the database. The race cancel button remembers only the current page's winner. After reload, cancel a saved order ID through the API, or wait for the reservation TTL and invoke the expiry job. POS repeats the same transaction until “Siapkan transaksi baru” or reload; a new transaction consumes another unit.

## Access and prototype limits

If `API_KEY` is configured, enter it in the browser or Postman environment; protected requests use `x-api-key`. Health, the public serial check/claim flows, the deprecated verify alias, and existing static assets remain public. The browser key stays only in page memory and is cleared on reload. Do not commit populated environments or credentials.

- No production authentication, payment gateway, executed refunds, loyalty ledger, or offline cashier application. Refund and loyalty fields indicate eligibility or required action only.
- Physical POS sales take precedence over online reservations; shortages and serial issues are recorded for reconciliation without negative stock.
- Scan anomalies and region mismatches support investigation; they do not establish counterfeiting or distributor wrongdoing.
- Reports are committed snapshots; separate requests may observe different states. Zero outflow produces null days of inventory, not zero days.
- Deployment is optional and outside this local prototype. See [Architecture](ARCHITECTURE.md) for design-only device/serverless notes.

## Validation and code navigation

`npm test` runs against real PostgreSQL with a pool of 10, serial test files, and overlapping HTTP requests for concurrency cases. Coverage includes last-unit contention, order/payment idempotency, one-time serial claims, POS duplicates and split-brain reconciliation, command reports, and browser simulation flows. Inventory checks reconcile reserved quantities and all stock buckets against the ledger. The Postman walkthrough is sequential; it does not replace concurrency tests.

Routes and validation live in `src/modules/*/routes.js` and `schemas.js`; services own transactions; repositories contain SQL. `src/db/tx.js` handles bounded transaction retries. Migrations are in `db/migrations/`, setup scripts in `scripts/`, and the vanilla demo in `web/`.

[API reference](docs/API.md) explains each endpoint in separate purpose, input, and result columns, with a reading guide for URL parameters and common terms. It also contains complete environment settings, curl examples, and the optional inventory SQL fixture. [Product Defense](PRODUCT_DEFENSE.md) is owned by the assignment author.
