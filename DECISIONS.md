# Decisions

## M0 — PostgreSQL version

- **What:** Target PostgreSQL 16 for local setup and optional Compose.
- **Why:** AGENTS.md fixes PostgreSQL 16, which is stricter than the PRD's PostgreSQL 13+ minimum.
- **Rejected alternative:** Advertising PostgreSQL 13 as the supported setup.

## M0 — Retry limit

- **What:** Retry the entire transaction at most three times after the initial attempt (four attempts total), only for SQLSTATE `40001` and `40P01`. Roll back and release the connection before retrying.
- **Why:** The specification says up to three retries; retrying the complete callback preserves transaction atomicity.
- **Rejected alternative:** Retrying only the failed statement, or retrying arbitrary business/database errors.

## M0 — Migration serialization

- **What:** Lock `schema_migrations` in EXCLUSIVE mode inside each migration transaction before checking its filename. Apply the SQL and insert the record in that transaction.
- **Why:** Once the tracking table exists, overlapping runners cannot both apply an unrecorded migration. The schema and tracking record also roll back together on failure.
- **Rejected alternative:** Checking the migration record outside a transaction, then applying SQL without a lock.

## M0 — Seed and static content boundaries

- **What:** Provide a working seed entry point that reports that demo data is not available in M0. Defer the complete demo seed until its business services exist. Defer serving public static content to M5; it must be mounted before API key middleware.
- **Why:** Demo seed operations require later inventory/serial milestones; M0 must not implement those business flows or UI.
- **Rejected alternative:** Bypassing later services with a full demo seed now, or creating an unprotected static path without static content.

## M0 — Test database isolation

- **What:** Require an explicit TEST_DATABASE_URL ending in `_test`, reject database override parameters, redirect DATABASE_URL before application imports, and verify the connected database before migration or truncation.
- **Why:** A production DATABASE_URL must never become a fallback test target.
- **Rejected alternative:** Falling back to DATABASE_URL when the test URL is absent.
