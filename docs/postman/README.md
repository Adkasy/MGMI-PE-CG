# MGMI Postman walkthrough

The collection covers all **22 current walkthrough endpoints** in the [API reference](../API.md); the deprecated `/serials/verify` compatibility alias is documented but intentionally omitted. It uses **40 requests** including setup, replay, and stock checks.

Use the [repository quick start](../../README.md) first: configure PostgreSQL and `.env`, install, migrate, run tests, seed, and start the API.

## Import and run

1. Import [MGMI.postman_collection.json](MGMI.postman_collection.json) and [Local.postman_environment.json](Local.postman_environment.json) into Postman.
2. Select **MGMI Local**. Keep `baseUrl` at `http://localhost:3000` or adjust it to your local port. Set `apiKey` only if the server has `API_KEY` configured. Never commit an environment containing a real key.
3. Open the collection's **Run collection** action. Select every folder in numbered order, use one iteration, and run. Use a Postman desktop client/agent that can reach localhost.
4. Inspect each request's test results. IDs, serials, exact payment amounts, and replay payloads are chained automatically through collection variables.

The health request initializes fresh identifiers for each full run. To replay a sale manually, resend **Replay exact same payload** without rerunning health or the setup requests. To start a fresh walkthrough, run the complete collection again from health. Running an individual folder without its preceding setup may use stale or missing variables.

## What the walkthrough demonstrates

| Folder | Expected result |
| --- | --- |
| Start here | Health 200; new run identifiers |
| Serial authenticity | One-unit batch receipt, Layer 1 `REGISTERED`, POS sale, Layer 2 `CLAIMED`; trace shows the claim |
| Order, payment, fulfillment | New order 201, replay 200 with the same ID, exact payment, fulfillment; available decreases by one and reserved returns to its baseline |
| Offline POS replay | First submission `ACCEPTED`, second `DUPLICATE` with the same saved result; available decreases only once |
| Stock holds, cancellation, and expiry | Create separate HUB_SBY stock, quarantine and release one unit, reserve and cancel an unpaid order, then invoke the expiry job |
| Distributor shipment and test-buy | Receive and ship a two-unit pallet, record a `REGION_MISMATCH` test-buy, then transition one distributed unit to `SOLD` and inspect its trace |
| Operational reports | Inventory, days of inventory, and distribution signals |

Serial and POS folders each create and receive their own one-unit fixture for `SKU-NUTRI-001` at `STORE_JKT_01`, then sell that unit. This avoids copying random seed serials or consuming the isolated browser fixtures. Each complete order flow consumes **one unit at CENTRAL_WH**; fresh seed provides 60. Seed does not replenish used stock. The walkthrough writes real demo data and preserves existing records; use a local demo database, not a production database. Run one walkthrough at a time with no competing clients if you want the before/after stock assertions to match.

An interrupted run may leave received stock or a pending order. Inspect the saved `orderId` and use the existing cancel API for a pending order, or let it expire and invoke the expiry job. Rerunning health generates new identifiers; it does not undo earlier writes. No collection request resets or truncates data.

The additional folders use their own batches at `HUB_SBY`. Each complete run leaves one extra available unit there after the quarantine/cancellation checks. Shipment uses the collection variable `surabayaDistributorId`, which defaults to the stable Surabaya Jaya ID created by `npm run seed`; change it if your master data differs. A test-buy records a reported location difference, not a confirmed violation. The manual `SOLD` transition changes the shipped unit's lifecycle; the stock already left owned inventory at shipment.

The expiry job processes up to 100 expired pending orders across the database, including orders from other clients. Zero expired orders is normal in a fresh walkthrough: it does not wait for the reservation TTL or alter timestamps. Positive expiry and race scenarios are covered by `npm test`.

These requests run **sequentially**. They demonstrate lifecycle and replay behavior, not overlapping concurrency. Run `npm test` for the actual parallel HTTP race tests against the guarded `_test` database.
