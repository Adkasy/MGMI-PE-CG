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

## M1 — D2C payment entry point and marketplace ATP

- **What:** D2C always starts PENDING_PAYMENT; reject `alreadyPaid: true` for D2C with 400. Marketplace orders always start PAID regardless of that optional flag, and require externalOrderId. Reserve against available; the safety buffer only affects the reported marketplaceAtp.
- **Why:** Section 5.2 defines these channel lifecycles and its reserve guard uses available. A boolean must not bypass the payment reference and amount checks. The PRD does not define another effect for alreadyPaid.
- **Rejected alternative:** Capturing D2C without a payment reference, or subtracting the marketplace safety buffer from the reserve guard.

## M1 — Money and payment replay

- **What:** Calculate totals with BigInt and serialize all money as decimal strings. Accept payment amounts as safe integer JSON numbers or digit strings within PostgreSQL bigint range. Return the immutable payment row as the payment result; replay returns the same payment result even after later order lifecycle changes. A paymentRef belonging to another order yields 409 CONFLICT without revealing that payment.
- **Why:** JavaScript numbers cannot exactly represent the full PostgreSQL bigint range. Payment idempotency represents the original capture/refund outcome, not the order's current status. Amount mismatch is checked before recording a payment.
- **Rejected alternative:** Converting bigint money to Number, returning changing order snapshots as payment outcomes, or reusing a payment reference across orders.

## M1 — Expiry locking and multi-item inventory ordering

- **What:** Lazy expiry locks all matching expired orders ordered by id, waiting for concurrent owners. The job locks at most 100 using SKIP LOCKED. Before any stock mutation, prelock the union of all expired-order items and new-order items in database SKU/location order. Expire whole orders, including SKUs that did not trigger lazy expiry. A late payment also expires its own pending reservation. Order reads lock the order so items/payments form a coherent result.
- **Why:** Limiting lazy expiry to 100 can cause false out-of-stock results. Releasing one expired multi-item order at a time without prelocking the union can invert stock lock ordering. Payment expiry and its refund must commit together.
- **Rejected alternative:** Touching inventory before locking orders, SKIP LOCKED for lazy expiry, expiring only the requested item, or throwing the late-payment conflict inside the transaction callback.

## M1 — Quarantine audit context and demo boundary

- **What:** Use ledger reasons QUARANTINE/UNQUARANTINE and retain the supplied manual reason in ref_id with ref_type MANUAL. Keep the full seed deferred until serial services exist; document a transactional inventory fixture for the M1 API demo.
- **Why:** Movement reason remains usable as a business event category while preserving operator context. The complete seed requires M2 serial, batch, and distributor operations.
- **Rejected alternative:** Dropping the manual reason, replacing movement categories with arbitrary text, or implementing M2 operations in the M1 seed.

## M2 — Packaging codes and random serial collisions

- **What:** Use UUID-derived PAL-/CTN- codes. Generate twelve unbiased Crockford symbols from crypto.randomBytes (60 random bits). Bulk insert via unnest with ON CONFLICT (serial) DO NOTHING; regenerate only rejected serial rows until the complete batch exists. Record initial PRODUCED history as well as every subsequent transition.
- **Why:** Packaging codes have no prescribed format. Database uniqueness is authoritative even when randomness collides; retries must not lose a unit or duplicate its initial history.
- **Rejected alternative:** Sequential consumer serials, ignoring a collision, or retrying the entire already-inserted batch.

## M2 — Inventory before units and scan serialization

- **What:** Receipt claims the batch, upserts stock, then locks units. Shipment locks its pallet, reads the candidate stock key, locks inventory, then locks/rechecks all units and applies guarded stock removal. Unit updates always use source-status CAS and history in the same transaction. Verification locks the unit before evaluating previous scans, claiming, and recording the current scan; its scan time is taken after the lock with clock_timestamp(). Trace/test-buy also lock the unit for a coherent history/scan snapshot.
- **Why:** Pallet/batch locks prevent duplicate operations; inventory-before-unit ordering remains compatible with existing order operations and the later POS flow. Unit serialization prevents simultaneous distinct devices from each observing an incomplete device count. A transaction-start timestamp can precede scans committed while waiting.
- **Rejected alternative:** Locking units before inventory, checking stock without an atomic guard, or serializing only the loyalty CAS while leaving anomaly evaluation racy.

## M2 — Manual status transitions and quantity accounting

- **What:** The generic transition endpoint implements the documented state machine and history only. It does not infer stock receipts, shipments, or POS sales. IN_WAREHOUSE -> SOLD requires an actor starting with pos:. Batch receive and pallet ship own their quantity/ledger effects. Generic transitions can make a batch/pallet ineligible for those operations; subsequent receive/ship then returns 409 and rolls back fully.
- **Why:** The generic body provides no receipt location, distributor allocation, order, or physical transaction identity. The PRD defines stock mutations explicitly on the dedicated endpoints; the POS quantity sale belongs to M3.
- **Rejected alternative:** Inventing default locations/distributors, silently double-deducting stock, or implementing POS sync in M2. This prototype actor prefix is a convention, not full authorization.

## M2 — Location signals, anomaly windows, and money

- **What:** Explicit region takes precedence over derived GPS region. Without an explicit locationSource, use DECLARED for region, GPS for coordinates, otherwise NULL. Require coordinates as a pair; unknown/mistyped nonempty serials still produce UNKNOWN scans. Impossible travel checks all prior geolocated scans with a minimum one-minute elapsed interval; device spread counts non-null distinct devices in the last 24 hours including the current device. Centralize the radius/window/minimum interval in config with environment overrides and PRD defaults. Test-buy prices use decimal bigint strings, like M1 money.
- **Why:** No location is required for authenticity, region mismatch alone is not an anomaly verdict, and client input must not set scan timestamps. Bigint evidence must remain exact.
- **Rejected alternative:** Rejecting unknown serial formats without an audit scan, using region alone to block loyalty, accepting partial coordinates, or narrowing travel checks to the device window.

## M2 — Complete demo seed boundary

- **What:** Activate the section 10 demo now that its business services exist. Seed distributors with stable UUIDs and ON CONFLICT on their primary keys. Reuse business services for batch creation, receipt, shipment, and investigation; preserve existing batches/state on sequential reruns. The setup script is run once at a time and is not a concurrent/idempotent HTTP endpoint.
- **Why:** This makes M2 reviewable with real serialized stock without bypassing stock/history invariants or implementing M3–M5. The earlier inventory-only README fixture remains an alternative for isolated M1 demos.
- **Rejected alternative:** Leaving a no-op seed after the required services exist, resetting stock on every seed, or creating sales/claims just to fill every possible demo status.
