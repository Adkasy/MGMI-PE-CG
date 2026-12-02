# AGENTS.md

Rules of engagement for any coding agent (Codex) working in this repo. These rules apply to every session.

## 0. What this project is

A take-home technical assignment for **MGMI - Product Engineer, Consumer Goods**.
It is a **backend prototype** (API + PostgreSQL) that tracks a product from the factory line to the end consumer: serialized hologram/QR units, anti-counterfeit verification, omnichannel stock without overselling, and an offline-first POS sync endpoint.

The assignment is graded on **data integrity, concurrency correctness, and product thinking**, not on UI polish or syntax. Correctness of the critical SQL matters more than feature count.

**Before doing anything, read `PRD.md` fully.** It is the source of truth for scope, schema, endpoints, invariants, and milestones. If this file and `PRD.md` conflict on a technical rule, the stricter rule wins; ask the user if unclear.

The owner of this repo will **present and defend every line** in an interview. Write code they can read and explain.

## 1. Stack (fixed, do not change)

- Node.js 20+, **JavaScript with ES Modules** (`"type": "module"`). **No TypeScript.**
- **Express 4** (use an `asyncHandler` wrapper for async routes)
- **PostgreSQL 16** via **`pg` (node-postgres)** with **raw parameterized SQL**. **No ORM, no query builder.**
- `zod` for request validation, `dotenv` for env
- **Vitest** for tests, using a **real PostgreSQL database** (never mock the DB)
- PostgreSQL runs **locally** (the owner already has it installed). `docker-compose.yml` is provided only as an optional convenience for reviewers. Never require Docker and **never run docker commands**.
- Do not add any other dependency without asking the user first.
- Modular monolith: one Express app, one database, no microservices, no message queues, no Redis.

## 2. Commands (must always work)

```
# Prerequisite: Postgres running with two empty databases: mgmi and mgmi_test
# (local install; optionally `docker compose up -d` for reviewers who use Docker)
npm install
npm run migrate           # apply db/migrations/*.sql to DATABASE_URL
npm run seed              # demo data
npm run dev               # start API (node --watch)
npm test                  # run all tests against TEST_DATABASE_URL
```

## 3. Workflow rules (most important)

1. **Work on exactly ONE milestone at a time**, only the one the user names (e.g. "Kerjain M1"). Do not start the next milestone.
2. When a milestone is done: run the **full** test suite (`npm test`), make sure it passes, commit and open a pull request as described below, then **STOP and report**. Do not continue "while you're at it".
3. Do not implement anything listed under "Out of scope" in `PRD.md`. No bonus features.
4. If the PRD is ambiguous, choose the **simplest option that preserves the invariants**, and record the decision in `DECISIONS.md`. Do not silently invent behavior.
5. If you must deviate from the PRD, say so explicitly in your report.
6. **Language:** reply to the owner in the language they write in (Indonesian). Keep code, code comments, commit messages, error messages, and `README.md` in English.

### Git and pull request ownership

- The agent owns committing the completed milestone, pushing its feature branch, and opening a ready-for-review pull request. This is standing authorization; do not ask the owner to perform these steps or request permission again each session.
- Reuse a suitable existing milestone branch; otherwise create a `codex/` branch. Never commit milestone work directly to the default branch.
- Inspect the complete staged diff and exclude secrets, `.env`, `node_modules`, and unrelated changes before committing. Use clear English commit messages.
- Write an English PR title and description covering the concrete behavior, milestone scope, important SQL/integrity choices, validation results, and material limitations or deviations. Include the PR link in the milestone report.
- The owner reviews and merges PRs. Do not merge a PR, enable auto-merge, or start the next milestone. In a new session, check the prior PR status before starting another milestone; if it is still open, wait for owner review unless the owner explicitly instructs otherwise.

### Report format after each milestone

```
## Milestone <N> report
- Built: <short list>
- Files added/changed: <list>
- Tests: <count passed/failed, names of the concurrency tests>
- Critical SQL: <paste the 1-3 most important statements and say in one sentence why each is race-safe>
- Deviations from PRD: <none | list>
- Decisions logged in DECISIONS.md: <list>
- Things the owner should manually verify: <list>
```

## 4. Hard technical rules (concurrency & integrity)

These are non-negotiable. Violating them defeats the purpose of the assignment.

1. **Never use read-then-write for guarded state.** Forbidden:
   ```js
   const row = await q("SELECT available FROM inventory WHERE ...")
   if (row.available >= qty) await q("UPDATE inventory SET available = ...")
   ```
   Required: a single atomic statement with the condition in the `WHERE` clause, then check `rowCount`:
   ```sql
   UPDATE inventory SET available = available - $3, reserved = reserved + $3
   WHERE sku = $1 AND location_code = $2 AND available >= $3
   ```
2. **Unit status changes are compare-and-set**: `UPDATE units SET status = $to ... WHERE serial = $1 AND status = $from`. `rowCount = 0` means someone else won.
3. **Idempotency is enforced by the database** (`UNIQUE` constraints + `INSERT ... ON CONFLICT DO NOTHING`), not by in-memory checks or "check then insert".
4. **Every multi-step business operation runs inside one transaction** via the `withTransaction(fn)` helper in `src/db/tx.js` (BEGIN/COMMIT/ROLLBACK, retry up to 3 times on Postgres errors `40001` and `40P01`).
5. **Lock ordering** to avoid deadlocks: lock `orders` rows first, then `inventory` rows (sorted by `sku`, then `location_code`), then `units`. When an operation touches several inventory rows, always process them in sorted order.
6. **DB constraints are the last line of defense** and must exist even if application code also checks: `CHECK (available >= 0)`, `UNIQUE (device_id, client_txn_id)`, `UNIQUE (payment_ref)`, etc. (see `PRD.md` section 4).
7. Every stock mutation also writes an append-only row to `inventory_movements` in the same transaction.
8. All SQL is **parameterized** (`$1, $2, ...`). Never build SQL by string concatenation with user input.
9. Add a short comment above each critical statement, in this form: `-- ATOMIC: <why this is race-safe>`.
10. Money is an integer in IDR (`bigint`). Timestamps are `timestamptz` (UTC).

## 5. Testing rules

- Tests hit a **real Postgres** (`TEST_DATABASE_URL`). Never mock `pg`.
- **Safety guard:** the test setup must refuse to run (throw) if the test database name does not end with `_test`. The owner may later point `DATABASE_URL` to a hosted DB; tests must never touch it.
- Concurrency tests must produce **truly overlapping requests**: start the Express app on an ephemeral port and fire requests with `Promise.all([...fetch()])`. Do not simulate concurrency by running calls sequentially.
- Set `pg` pool `max` to at least 10 so concurrent requests really overlap.
- Run test files serially (`fileParallelism: false`) and reset tables between tests (`TRUNCATE ... RESTART IDENTITY CASCADE`).
- After every concurrency test, call the shared helper `assertInventoryConsistent()` (defined in PRD section 6, invariant I2).
- A milestone is not done until its listed tests exist and pass. Never weaken or delete a test to make it pass; fix the code.

## 6. Code conventions

- Layout per module: `routes.js` (HTTP + validation) -> `service.js` (business logic, owns the transaction) -> `repo.js` (SQL only). No SQL outside `repo.js` files (migrations and scripts excepted).
- JSON fields are `camelCase`; DB columns are `snake_case`. Map in the repo layer.
- Error response shape is always `{ "error": { "code": "SOME_CODE", "message": "...", "details": {} } }` using the error classes in `src/lib/errors.js`. Business conflicts are `409`, validation `400`, not found `404`. Never return `500` for an expected business conflict.
- Keep functions small and named after the business action (`reserveStock`, `claimUnit`, `applyPhysicalSale`).
- Comments explain **why**, not what. Keep the code boring and readable.
- Config values (TTLs, thresholds) live in `src/config.js`, overridable by env, never hard-coded inline.
- No secrets in the repo. `.env` is git-ignored; `.env.example` is committed.

## 7. Documentation ownership

- `PRODUCT_DEFENSE.md` is **written by the owner**, not by you. You may create the file with only the section headings listed in `PRD.md` section 11. **Do not write its content.**
- `ARCHITECTURE.md` is drafted by you **only when the owner asks** (after M5), strictly from the real code and schema, with a Mermaid diagram. The owner reviews it.
- Keep `README.md` current: setup steps, env vars, how to run tests, how to run the demo. The README must explain **two ways** to get Postgres (local install with two empty databases `mgmi` and `mgmi_test`, or `docker compose up -d`). After that, a reviewer must be able to run `npm i`, `npm run migrate`, `npm test`, `npm run dev` with zero other steps.
- Append non-trivial choices to `DECISIONS.md` (what / why / rejected alternative).
- For any new or revised visual diagram, use the `diagram-design` skill from https://github.com/cathrynlavery/diagram-design. Read its `SKILL.md` and relevant type/resources before drawing. If unavailable, report that instead of silently substituting another workflow. The owner has approved the default palette for this project; keep self-contained HTML with inline SVG and system-font fallbacks in `docs/diagrams/`, with standalone SVG when requested. Preserve the required Mermaid diagrams in `ARCHITECTURE.md`. Do not add application dependencies for diagram authoring.
- Use **MGMI** as the company/project label in repository text, demo product names, diagrams, and PR descriptions. Do not expand it to the company's real name. This repository is also intended for a portfolio.

## 8. Do not

- Do not use an ORM, TypeScript, GraphQL, microservices, queues, caches, or `setInterval`/in-process cron for business jobs (jobs are HTTP endpoints so they work on serverless).
- Do not add auth systems, user accounts, or payment gateway integrations (see Out of scope).
- Do not spend time on UI beyond Milestone M5.
- Do not mark a milestone complete with failing or skipped tests.
- Do not refactor finished milestones unless asked.
