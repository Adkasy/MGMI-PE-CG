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

## M3 — Batch validation, replay snapshots, and money

- **What:** Validate the envelope once (deviceId, storeCode, 1–200 transactions), then validate/process each transaction independently. A valid storeCode must identify a STORE. Each accepted transaction returns stockAdjustments, serialIssues, conflicts and a result snapshot containing those same arrays; DUPLICATE returns the stored result. Rejected transactions roll back their claim and can be corrected/retried. Valid changed payloads with the same device/transaction key replay the first result. Money accepts exact decimal bigint strings or safe integers; totals must equal item sums. Items are limited to 20 unique SKUs; serials are normalized, unique, optional, and cannot outnumber quantity.
- **Why:** Invalid individual sales must not discard valid neighbors. The PRD places storeCode on the batch, so an invalid store necessarily rejects every transaction in that envelope; mixed valid/invalid behavior is demonstrated with an invalid quantity or SKU instead. Basic arithmetic and bounded input prevent ambiguous sale data.
- **Rejected alternative:** Adding an undocumented per-transaction store override, rejecting the whole envelope for one bad item, or using floating-point money. A malformed envelope receives HTTP 400; a valid envelope receives HTTP 200 with per-transaction results. Replay requires a schema-valid payload and existing STORE; rejected attempts are not persisted as processed sales.

## M3 — Savepoint fallback and global lock order

- **What:** Attempt all fast deductions in database SKU order under a savepoint, with atomic available guards and ledgers. If any item fails, roll back to the savepoint to undo partial effects and release its inventory locks. Then lock all relevant candidate orders in ID order, collect every item of those orders, and create/lock inventory in global SKU/location order. Recheck the candidate IDs after stock locking; if a new reservation appeared, restart the whole transaction via the existing bounded 40001 retry path. Apply serial changes last in serial order.
- **Why:** An item-by-item fallback could lock inventory before orders, or hold a high SKU lock before discovering a victim's lower SKU. The stricter AGENTS lock order takes precedence over the PRD's serial-first outline. Order lock acquisition matches M1 expiry; business victim selection remains pending before paid and newest first (ID breaks ties). Retry avoids recording a shortage while a newly committed reservation was missed.
- **Rejected alternative:** Retaining successful fast-path locks on fallback, cancelling only one item of a multi-item order, or acquiring more order locks while holding stock locks. The same bounded retry limit as other operations applies; unexpected failures roll back and produce a per-transaction INTERNAL_ERROR rejection without stopping valid neighbors.

## M3 — Full victim release and discrepancy evidence

- **What:** CAS each chosen order to CANCELLED_STOCK_CONFLICT, flag paid orders for refund, release every item through moveStock/RELEASE, then consume available stock for the POS sale. Reuse released surplus for later POS items. If stock remains short, deduct only existing available stock with reason POS_DISCREPANCY and record the missing quantity as EXTERNAL -> EXTERNAL with that reason and the POS reference. stockAdjustments records requested, deducted and shortfall. Create a zero inventory row for a known SKU/store when absent; quarantine is never consumed.
- **Why:** Whole-order cancellation requires whole-order release for I2. The schema requires positive movement quantities, and a zero-stock shortage cannot truthfully debit AVAILABLE without breaking the ledger invariant. A net-zero external marker records the physical discrepancy without inventing stock. Paid payment records retain their original capture evidence; the order refund flag signals follow-up.
- **Rejected alternative:** Negative inventory, a zero-quantity movement, silently dropping a shortage, or adding a separate discrepancy table. The external marker is an explicit extension to the PRD's underspecified zero-stock discrepancy representation; human reconciliation remains outside scope.

## M3 — Serial evidence without blocking physical quantity

- **What:** Lock units after stock, validate canTransition with ownChannel, and CAS eligible IN_WAREHOUSE/DISTRIBUTED units to SOLD with sold_at and history occurred_at from the offline occurredAt, channel POS and actor pos:<deviceId>. Report UNKNOWN_SERIAL, ALREADY_SOLD (including verified units), INVALID_STATUS (produced units), or SKU_MISMATCH without blocking the physical sale. Keep quantity reconciliation at the supplied store independent of serial location, as the PRD specifies.
- **Why:** A physical sale already happened, but it must not jump state-machine edges or sell another SKU's serial. Offline timestamps can sort before receipt/other recorded events in trace; device clock accuracy is not guaranteed by this prototype.
- **Rejected alternative:** Rejecting physical sales for suspect serials, overwriting existing sale/claim metadata, inventing a location transfer, or silently advancing PRODUCED units to SOLD.

## M4 — Report shapes, snapshots, and DOI query

- **What:** Return inventory as locations plus per-SKU totals, distribution as distributors. Derive each report from one SELECT snapshot without row locks or writes. DOI requires a single sku/locationCode pair (404 when absent), with a positive integer windowDays up to 36500, defaulting to configurable DOI_WINDOW_DAYS=14. Include movements from now minus the window through now, excluding future timestamps. Null DOI only bypasses day-based alerts; min_stock still applies.
- **Why:** The PRD leaves response envelopes, missing keys, and window validation unspecified. One query keeps each report internally consistent with concurrent transactional mutations. A bounded window avoids unreasonable PostgreSQL interval inputs, and the default remains the specified 14 days.
- **Rejected alternative:** Multiple SELECTs with potentially different snapshots, report locks blocking stock operations, unbounded/zero windows, or treating null DOI as zero/infinity. Reports across separate requests are not a shared snapshot.

## M4 — Distribution denominator (superseded after M5)

- **Historical choice:** The initial report counted scan events across all history. The post-M5 decision below replaces that denominator and the former confirmation wording; no rolling window was introduced.

## M5 — Isolated browser fixtures and repeat behavior

- **What:** Seed SKU-DEMO-001 at DEMO_RACE (one unit) and DEMO_POS (ten units), using the existing batch creation/receipt services. The normal SKU-NUTRI-001 seed stays unchanged. Stable batch codes make sequential seed reruns preserve stock and the ledger.
- **Why:** The main seed has 60 warehouse units, so it cannot demonstrate last-unit contention. Isolated fixtures avoid consuming the owner's main stock. No reset endpoint or direct inventory update is needed.
- **Rejected:** Resetting/truncating stock, overwriting existing reservations, or adding a general-purpose demo setup API.
- **What:** Repeat races by explicitly cancelling only the winner known to the current page through the existing API. Require an actual 1/0/0 starting fixture and show actual HTTP outcomes and inventory. A reload loses the winner reference; use its displayed ID or the existing expiry workflow. Never silently cancel unrelated orders.
- **What:** Keep one POS payload/UUID in page memory until an explicit new transaction or reload. Retries replay it, including after a lost response. New transactions consume additional fixture stock; shortages follow existing reconciliation rules. No persistence/offline cashier is introduced.
- **What:** Serve vanilla web assets before API-key middleware; keep API calls protected and the key in memory only. Render backend strings with textContent. Command tables are independently refreshed snapshots and retain the M4 distinctions for null DOI and distribution evidence (the unit denominator is revised below).

## Post-M5 documentation — Current behavior and diagram scope

- **What:** Describe the actual M0–M5 source and migration in ARCHITECTURE.md, retain Mermaid component/state/ER diagrams, and add only two companion HTML/SVG figures: runtime overview and POS reconciliation. Use the owner's selected default diagram-design palette with its documented system-font fallback mode for self-contained offline files. Keep device outbox and serverless deployment explicitly design-only.
- **Why:** An interview explanation must distinguish implemented guarantees from future design. Two focused figures explain module ownership and the conflict path without repeating the complete schema visually. System fonts keep the deliverables independent of font services; their appearance can vary by machine.
- **Rejected alternative:** Replacing the required Mermaid diagrams, adding a diagram gallery or runtime dependencies, or implying M5 has a persistent offline client or deployed scheduler.
- **What:** Disable Git text normalization only for PRODUCT_DEFENSE.md via .gitattributes, and verify the local, staged, and committed SHA-256 against the initial file. The owner explicitly authorized committing the existing document without edits.
- **Why:** The owner's byte-for-byte preservation requirement includes its CRLF line endings; the normal Windows Git clean filter would otherwise store a different hash.
- **Rejected alternative:** Editing the document or silently normalizing its line endings while claiming identical bytes.

## Portfolio — Naming and future diagrams

- **What:** Use MGMI in current repository text and the seeded demo product label. Put the standing diagram-design workflow and naming rule in AGENTS.md; keep the PRD's technical requirements unchanged.
- **Why:** The owner wants a portfolio-safe display name and consistent use of the installed diagram skill for future diagram requests. AGENTS.md owns agent workflow; the PRD owns product requirements.
- **Rejected alternative:** Repeating the real company name in public-facing project files or adding diagram tooling to application dependencies. Historical Git commits are not rewritten by this change. Existing seeded databases retain their previous product label because seed intentionally preserves existing records.

## Post-M5 — Region mismatch semantics and unique-unit samples

- **What:** Return/store REGION_MISMATCH for a test-buy outside the allocated distributor region. Rename the event count to regionMismatchTestBuys. Count totalGeolocatedUnits and mismatchedUnits using distinct unit IDs with eligible CONSUMER/TEST_BUY/AUDIT scans whose region is neither NULL nor UNKNOWN. A unit with any eligible mismatch contributes once, even if other scans match. Apply LEAK_MIN_SAMPLE to unique units; retain the all-history window and ratio threshold.
- **Why:** Reported location differences establish an investigation signal, not distributor wrongdoing. Repeated scans of one serial must not inflate the evidence sample. A single SQL snapshot keeps both unit counts coherent.
- **Rejected alternative:** Counting repeated scans as independent samples, naming a region difference a confirmed violation, or deduplicating the separate test-buy event counter into units.
- **Compatibility:** API field names and stored test-buy results change. Existing historical scan results are not rewritten by this patch; the renamed event counter includes only the new result. PRODUCT_DEFENSE.md is aligned with the current behavior under the owner's explicit authorization; its other content and line endings are preserved.

## Post-M5 — Recruiter walkthrough and presentation

- **What:** Make README the reviewer entry point and retain detailed endpoint/configuration/SQL examples in docs/API.md. Export a Postman v2.1 collection for three sequential core flows, health, and reports. Health initializes new run IDs; response scripts chain IDs, serials, amounts, and an unchanged POS replay payload.
- **Why:** Reviewers should be able to run the API without copying random seed serials or navigating milestone history. Serial/POS flows each receive and sell their own one-unit batch at STORE_JKT_01; each order flow consumes one central unit. Existing data and isolated browser fixtures are preserved. The committed request scripts are checked against real HTTP/PostgreSQL twice to verify fresh reruns, using a small test-only adapter for the exact Postman APIs used.
- **Rejected alternative:** Resetting stock, hard-coding random serials, adding setup endpoints or Postman runtime dependencies, or describing sequential collection runs as concurrency proof.
- **Presentation:** Keep the vanilla UI and business requests intact. Short summaries, labeled color badges, and native detail disclosures reduce text density without hiding full responses. No new backend behavior, schema, or application dependency.

## Post-M5 — Structured results and pasted seed serials

- **What:** Render stock comparisons, delivery statuses, verification facts, and separate metadata with a full colored JSON view. Read the existing demoSerials JSON output through a collapsed browser form; only DEMO_POS entries can fill the verification/POS inputs. Preserve read-only serials while a POS payload is retained for replay. Notify the renderer after each completed POS submission so a later network/stock-read error does not discard earlier outcomes.
- **Why:** Reviewers need readable results and reusable seed serials without adding a database-listing endpoint, exposing internal serial inventories in public assets, or confusing pasted data with live state. JSON token spans use textContent; no HTML interpolation or new dependency is required.
- **Rejected alternative:** Hard-coded usable serials, automatic claims/sales on selection, changing a saved replay payload, resetting demo data, or treating HTTP 200/ACCEPTED as proof of a clean reconciliation.

## Post-M5 — Complete Postman endpoint coverage

- **What:** Extend the walkthrough to all 21 documented endpoints with separate HUB_SBY batches for quarantine, cancellation, shipment, and test-buy. Check endpoint coverage and execute every request twice against real HTTP/PostgreSQL, reconciling inventory after each run.
- **Why:** The original three-flow walkthrough omitted useful review and learning requests. Dedicated fixtures preserve existing stock; the stable seeded distributor ID is an editable collection variable. The expiry request accepts zero results and documents its database-wide scope.
- **Rejected alternative:** Changing reservation TTLs or database timestamps for a demo, resetting data, adding endpoints or dependencies, or claiming the sequential collection proves concurrency or positive expiry behavior.
