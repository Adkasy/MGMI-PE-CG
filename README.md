# MGMI Traceability Prototype

Backend take-home assignment for mGanik Group: serialized products, safe omnichannel inventory, and offline POS reconciliation.

Current milestone: **M0 — foundation**. Only `GET /health` is implemented. Business endpoints, demo data, and the demo UI belong to later milestones.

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

`npm run seed` currently prints an M0 notice and changes no data. The complete demo seed will use the business services delivered in later milestones. There is no browser demo in M0.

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

The business settings are centralized now for later milestones. Invalid environment values fail at startup.

When `API_KEY` is set, send it as `x-api-key`. `GET /health` and `POST /serials/verify` are public exceptions; the latter endpoint is not implemented yet. Public static files will be mounted before the key middleware in M5.

## Migrations and tests

`npm run migrate` applies SQL files in filename order. Each migration and its `schema_migrations` record commit together. A transaction-scoped table lock serializes runners before they check the migration record. Repeating the command does not reapply completed migrations.

`npm test` uses Vitest and a real PostgreSQL database with a pool of 10 connections. The setup redirects the application pool to `TEST_DATABASE_URL` before importing application code. Both the URL and the connected database must have a name ending in `_test`; database override parameters are rejected. Tests migrate that database and truncate business tables with identity reset before each test. **Test data is disposable.** Never use a database containing data you want to retain as the test target.

M0 tests cover health, API key behavior, standard errors, unsafe test database rejection, migration idempotency, transaction commit/rollback, and bounded retries for PostgreSQL `40001` and `40P01`. Retry tests raise SQLSTATE errors in real PostgreSQL; they do not simulate concurrent requests. Inventory concurrency tests belong to M1.

## Code layout

- `src/app.js`: Express app factory; `src/server.js`: listening process
- `src/config.js`: validated environment settings
- `src/db/`: pool and transaction helper
- `src/lib/` and `src/middleware/`: shared request/error handling
- `db/migrations/`: schema from PRD section 4
- `scripts/`: migration runner and seed entry point
- `tests/`: guarded database setup, server helper, foundation tests

`PRODUCT_DEFENSE.md` contains headings only and is owned by the assignment author. Architecture documentation will be drafted only when requested after M5. Non-trivial implementation choices are recorded in `DECISIONS.md`.
