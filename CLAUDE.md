# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm start        # production start (node src/server.js)
npm run dev      # development with nodemon (auto-restart on changes)
```

No test runner is configured. No linter is configured. No build step required.

## Architecture

Node.js + Express REST API. All state lives in `src/storage/store.js` — four in-memory Maps (`companies`, `accounts`, `ledger`, `events`). No database, no external libs for validation.

**Layer structure:**
- `src/server.js` — Express app, route mounting, error middleware
- `src/routes/` — Express routers (one file per resource)
- `src/controllers/` — HTTP layer only (parse req, call service, send res)
- `src/services/` — Business logic (company, account, ledger, event, transfer)
- `src/storage/store.js` — Single shared store object, imported directly
- `src/errors/AppError.js` — Custom error class with `statusCode`; throw this for all domain errors
- `src/middleware/error.middleware.js` — Catches AppError and unhandled errors, formats JSON response
- `src/providers/external.fake.js` — Simulated external bank provider, isolated from business logic
- `src/domain/models.js` — Data shape documentation (comments only, not runtime)

## Key invariants

**Monetary values are always integers.** BRL/USD use centavos/cents. USDT/USDC use 6-decimal integer (1 USDT = 1_000_000). Never use floats.

**Balance model is snapshot + ledger.** Each `Account` holds a `balances` map `{ [currency]: { available, blocked } }` for O(1) reads. Every mutation also appends to `store.ledger` (keyed by `accountId`) atomically in the same synchronous call. The ledger is append-only and is the source of truth for audit.

**Idempotency.** Before processing any event, check `store.events` by `idempotencyKey`. If found, return the cached result without reprocessing.

**Transfer atomicity.** Debit account A and credit account B in the same synchronous function. If the credit fails, rollback the debit manually in the same `try/catch`. Generates two ledger entries: `TRANSFER_OUT` (A) and `TRANSFER_IN` (B).

**Account status enforcement.** Only `active` accounts may transact. Status values: `active`, `suspended`, `closed`.

## Ledger entry types

`CREDIT`, `DEBIT`, `TRANSFER_IN`, `TRANSFER_OUT`, `REVERSAL`, `ADJUSTMENT`

## External event types → ledger effect

| Event type             | Effect                              |
|------------------------|-------------------------------------|
| `DEPOSIT_PAID`         | CREDIT available balance            |
| `WITHDRAWAL_CREATED`   | Move amount from available → blocked|
| `WITHDRAWAL_CONFIRMED` | Remove from blocked (debit finalized)|
| `WITHDRAWAL_FAILED`    | Move amount from blocked → available|
| `REVERSAL`             | CREDIT available (reversal of prior debit) |
| `ADJUSTMENT`           | Manual CREDIT or DEBIT on available |

## Routes to implement

```
POST   /companies
POST   /accounts
GET    /accounts/:id/balance
GET    /accounts/:id/statement
POST   /events
POST   /transfers
POST   /accounts/:id/adjustments
```

The `POST /adjustments` body requires `{ amount, currency, type: "CREDIT"|"DEBIT", reason }`.

## Constraints

- No Docker, no database, no auth/JWT
- No validation libraries (Joi, Zod, Yup) — all validation is manual
- `uuid` (v4) is the only approved external dep beyond Express
