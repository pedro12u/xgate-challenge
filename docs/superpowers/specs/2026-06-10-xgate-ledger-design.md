# XGate Ledger Challenge — Design Spec

**Date:** 2026-06-10  
**Deadline:** 2026-06-12 16:11  
**Stack:** Node.js + Express, in-memory storage, Jest + Supertest

---

## 1. Architecture

Strict layered architecture. No logic leaks across layers.

```
src/
  app.js                       # Express app factory — NO listen() call; exported for tests
  server.js                    # entry point only: imports app, calls app.listen()
  domain/models.js             # data shape docs (comments only, no runtime code)
  storage/
    store.js                   # singleton Maps + reset() method
  errors/
    AppError.js
  middleware/
    error.middleware.js
  providers/
    external.fake.js           # fake external provider, called only by event.service + company.service
  routes/
    company.routes.js
    account.routes.js          # handles /accounts, /accounts/:id, /balance, /statement, /adjustments
    event.routes.js
    transfer.routes.js
  controllers/
    company.controller.js
    account.controller.js
    event.controller.js
    transfer.controller.js
  services/
    company.service.js
    account.service.js
    ledger.service.js
    event.service.js
    transfer.service.js
tests/
  helpers/
    factory.js                 # creates entities via service layer for fast test setup
    seedBalance.js             # writes directly to store.accounts — bypasses validation intentionally
  unit/
    company.service.test.js
    account.service.test.js
    ledger.service.test.js
    event.service.test.js
    transfer.service.test.js
  integration/
    companies.test.js
    accounts.test.js
    events.test.js
    transfers.test.js
jest.config.js
```

**app.js vs server.js split is mandatory.** `app.js` exports the configured Express app without ever calling `listen()`. `server.js` imports it and calls `listen()`. Supertest imports `app.js` directly. This is non-negotiable for test isolation.

---

## 2. Data Models

### Company
```js
{
  id: uuid,
  name: string,                  // required, non-empty; NOT unique (two companies can share a name)
  document: string,              // required, non-empty, stored as-is; UNIQUE — reject 409 if duplicate
  status: 'active',              // always active on creation; no route to change it
  externalAccount: {             // result of externalProvider.createGlobalAccount(); null if provider fails
    externalId: string,
    provider: string,
    status: string
  } | null,
  createdAt: ISO8601
}
```

### Account
```js
{
  id: uuid,
  companyId: uuid,               // must reference existing company
  name: string,                  // required, non-empty
  status: 'active' | 'suspended' | 'closed',  // default: 'active'
  currencies: string[],          // non-empty array; strict policy — see below
  balances: {
    [currency]: {
      available: integer,        // smallest unit (centavos / 6-decimal int for crypto)
      blocked: integer           // funds locked in pending withdrawals only
    }
  },
  createdAt: ISO8601
}
```

**Currency policy — strict:** any financial operation on a currency not in `account.currencies` is rejected with 422. Currencies cannot be added to an existing account (no PATCH /accounts/:id). This is intentional: account scope is defined at creation.

**Ledger initialization:** when an account is created, `store.ledger.set(account.id, [])` is called immediately. The ledger array is never null or undefined.

### LedgerEntry
```js
{
  id: uuid,
  accountId: uuid,
  type: 'CREDIT' | 'DEBIT' | 'TRANSFER_IN' | 'TRANSFER_OUT' | 'REVERSAL' | 'ADJUSTMENT',
  amount: integer,               // always positive; direction encoded in type
  currency: string,
  balanceBefore: integer,        // account.balances[currency].available BEFORE this mutation
  balanceAfter: integer,         // account.balances[currency].available AFTER this mutation
  eventId: uuid | null,          // id of ProcessedEvent that originated this entry; null for manual adjustments
  description: string,           // passed through from the originating request's description field
  metadata: object,              // shape defined per type — see section 4
  createdAt: ISO8601
}
```

> `balanceBefore` and `balanceAfter` track `available` only — never `blocked`. Blocked balance changes (WITHDRAWAL_CREATED/CONFIRMED/FAILED) do NOT produce ledger entries where available is unchanged.

### ProcessedEvent
```js
{
  id: uuid,
  type: string,
  accountId: uuid,
  amount: integer,
  currency: string,
  idempotencyKey: string,        // the key used as the Map key in store.events
  status: 'processed',
  result: object,                // full HTTP response body; replayed verbatim on duplicate requests
  processedAt: ISO8601
}
```

---

## 3. Routes & Contracts

All request bodies: `Content-Type: application/json`.  
All monetary amounts in requests **and** responses: integers always. Clients handle display formatting.

| Method | Path | Status (success) | Description |
|--------|------|-----------------|-------------|
| GET | /health | 200 | Liveness check |
| POST | /companies | 201 | Create company |
| GET | /companies/:id | 200 | Get company |
| POST | /accounts | 201 | Create account |
| GET | /accounts/:id | 200 | Get account |
| GET | /accounts/:id/balance | 200 | Current balance by currency |
| GET | /accounts/:id/statement | 200 | Paginated ledger entries |
| POST | /events | 200 | Process external financial event (always 200 — see note) |
| POST | /transfers | 201 | Transfer between accounts |
| POST | /accounts/:id/adjustments | 201 | Manual balance adjustment |

> **Why POST /events always returns 200:** events are commands, not resources. The client's concern is whether the event was processed, not whether a resource was "created". Idempotency replay returns the exact same 200 body — the client cannot distinguish first processing from replay, which is the correct behavior for idempotent commands.

> **POST /transfers idempotency replay returns 200**, not 201. Only the first call returns 201. The `result` cached in `store.events` always stores the response body; the controller uses the HTTP status from the cached result metadata.

---

### GET /health
```json
{ "status": "ok", "uptime": 123.45 }
```
`uptime` from `process.uptime()`.

---

### POST /companies
**Request:**
```json
{ "name": "Acme Corp", "document": "12.345.678/0001-00" }
```
**Response 201:**
```json
{
  "id": "uuid",
  "name": "Acme Corp",
  "document": "12.345.678/0001-00",
  "status": "active",
  "externalAccount": { "externalId": "ext_xxx", "provider": "fake-global-bank", "status": "active" },
  "createdAt": "2026-06-10T12:00:00.000Z"
}
```
`externalAccount` is null if the provider call fails (non-blocking).

**Errors:** 400 missing/empty fields; 409 duplicate `document`.

---

### GET /companies/:id
**Response 200:** Company object (same shape as POST 201).  
**Errors:** 404.

---

### POST /accounts
**Request:**
```json
{ "companyId": "uuid", "name": "Conta Principal", "currencies": ["BRL", "USDT"] }
```
**Response 201:**
```json
{
  "id": "uuid",
  "companyId": "uuid",
  "name": "Conta Principal",
  "status": "active",
  "currencies": ["BRL", "USDT"],
  "balances": {
    "BRL":  { "available": 0, "blocked": 0 },
    "USDT": { "available": 0, "blocked": 0 }
  },
  "createdAt": "2026-06-10T12:00:00.000Z"
}
```
**Errors:** 400 missing fields or empty `currencies`; 404 `companyId` not found.

---

### GET /accounts/:id
**Response 200:** Account object (same shape as POST 201).  
**Errors:** 404.

---

### GET /accounts/:id/balance
**Response 200:**
```json
{
  "accountId": "uuid",
  "balances": {
    "BRL":  { "available": 150000, "blocked": 50000 },
    "USDT": { "available": 2000000, "blocked": 0 }
  }
}
```
**Errors:** 404.

---

### GET /accounts/:id/statement

**Query params:**

| Param | Type | Default | Rule |
|-------|------|---------|------|
| `currency` | string | — | optional |
| `from` | ISO8601 string | — | inclusive; `new Date(v)` must not be Invalid Date |
| `to` | ISO8601 string | — | inclusive; same validation |
| `limit` | integer string | `"50"` | parsed as int; capped at 200 silently (no error — out-of-range becomes 200) |
| `offset` | integer string | `"0"` | parsed as int; negative becomes 0 silently |

**Response 200:**
```json
{
  "accountId": "uuid",
  "total": 42,
  "limit": 50,
  "offset": 0,
  "entries": [ ...LedgerEntry objects... ]
}
```
`total` = count of entries matching the filters, **before** pagination. Client uses `total`, `limit`, `offset` to determine remaining pages.

**Errors:** 404 account not found; 400 if `from` or `to` fails `new Date()` parsing.

---

### POST /events

**Common required fields for all types:**

| Field | Type | Notes |
|-------|------|-------|
| `type` | string | one of 6 valid types |
| `accountId` | uuid | must exist |
| `amount` | integer | > 0 |
| `currency` | string | non-empty |
| `idempotencyKey` | string | non-empty |
| `description` | string | non-empty; passed through to ledger entry |

**Type-specific required fields:**

| Type | Extra required fields |
|------|-----------------------|
| `WITHDRAWAL_CONFIRMED` | `referenceId` — idempotencyKey of the original WITHDRAWAL_CREATED |
| `WITHDRAWAL_FAILED` | `referenceId` — same as above |
| `REVERSAL` | `originalEventId` — UUID string, presence required, existence NOT validated against store (reversals can be historical) |
| `ADJUSTMENT` | `adjustmentType` (`CREDIT`\|`DEBIT`), `reason` (non-empty string) |

**`referenceId` validation for WITHDRAWAL_CONFIRMED/FAILED:** must (1) exist in `store.events` AND (2) reference an event with `type === 'WITHDRAWAL_CREATED'`. A `referenceId` pointing to a DEPOSIT_PAID event is rejected with 400.

**Response 200** (first processing and idempotency replay — identical body):
```json
{
  "eventId": "uuid",
  "idempotencyKey": "dep_001",
  "status": "processed",
  "ledgerEntryId": "uuid | null",
  "balances": { "BRL": { "available": 100000, "blocked": 0 } }
}
```
`ledgerEntryId` is null for WITHDRAWAL_CONFIRMED (no ledger entry generated — see section 4).

**Errors:** 400 missing/invalid fields, unknown type, referenceId points to wrong event type;  
404 accountId not found, referenceId not found in store;  
422 account inactive, currency not in account.currencies, insufficient available balance, blocked balance < amount.

---

### POST /transfers

**Request:**
```json
{
  "fromAccountId": "uuid",
  "toAccountId": "uuid",
  "amount": 50000,
  "currency": "BRL",
  "idempotencyKey": "trf_001",
  "description": "Transferência interna"
}
```

**Response 201** (first call) / **200** (idempotency replay):
```json
{
  "transferId": "uuid",
  "fromAccountId": "uuid",
  "toAccountId": "uuid",
  "amount": 50000,
  "currency": "BRL",
  "description": "Transferência interna",
  "ledgerEntries": {
    "debit":  { "id": "uuid", "type": "TRANSFER_OUT" },
    "credit": { "id": "uuid", "type": "TRANSFER_IN" }
  },
  "createdAt": "2026-06-10T12:00:00.000Z"
}
```

`store.events` entry for transfers uses key `trf:{idempotencyKey}` and stores `{ result, statusCode }` so the controller can replay the correct HTTP status.

**Errors:** 400 missing fields, `fromAccountId === toAccountId`;  
404 either account not found;  
422 either account inactive, currency not in source or destination currencies, insufficient available in source.

---

### POST /accounts/:id/adjustments

No idempotency key. Manual ops adjustments are intentionally not idempotent at the API level — the ops UI is responsible for preventing double-submit. This is documented in README as a deliberate tradeoff (ops tooling is assumed controlled; adding idempotency adds complexity without proportional safety in a supervised flow).

**Request:**
```json
{
  "amount": 1000,
  "currency": "BRL",
  "type": "CREDIT",
  "reason": "Correção de divergência operacional"
}
```

**Response 201:**
```json
{
  "accountId": "uuid",
  "type": "CREDIT",
  "amount": 1000,
  "currency": "BRL",
  "reason": "Correção de divergência operacional",
  "ledgerEntryId": "uuid",
  "balances": { "BRL": { "available": 101000, "blocked": 0 } },
  "createdAt": "2026-06-10T12:00:00.000Z"
}
```

No separate `adjustmentId` — the `ledgerEntryId` is the durable identifier for this operation.

**Errors:** 400 missing fields, invalid `type`;  
404 account not found;  
422 account inactive, currency not in currencies, DEBIT exceeds available balance.

---

## 4. Event Processing Logic

### Idempotency

```
key = idempotencyKey                     (for POST /events)
key = "trf:" + idempotencyKey            (for POST /transfers)

if store.events.has(key):
  cached = store.events.get(key)
  return { body: cached.result, status: cached.statusCode }   ← early return, no processing

... process ...

store.events.set(key, {
  id, type, accountId, amount, currency,
  idempotencyKey: key,
  status: 'processed',
  result: responseBody,
  statusCode: httpStatus,
  processedAt: ISO8601
})
```

### DEPOSIT_PAID
- Validate: account active, currency in currencies, amount positive integer
- `available += amount`
- Append **CREDIT** ledger entry: `metadata: { source: 'external' }`
- `externalProvider.simulateDeposit({ accountId, amount, currency })` — fire-and-forget; result discarded (provider is notification-only)

### WITHDRAWAL_CREATED
- Validate: account active, currency in currencies, `available >= amount`
- `available -= amount` ; `blocked += amount`
- Append **DEBIT** ledger entry: `balanceBefore` = available before, `balanceAfter` = available after; `metadata: { source: 'external' }`
- `externalProvider.simulateWithdrawal(...)` — fire-and-forget

### WITHDRAWAL_CONFIRMED
- Validate: `referenceId` exists in `store.events` AND referenced event type is `WITHDRAWAL_CREATED`
- Validate: `blocked >= amount`
- `blocked -= amount`
- **No ledger entry.** `available` did not change — a ledger entry with `balanceBefore === balanceAfter` would be meaningless and misleading. The DEBIT at WITHDRAWAL_CREATED time is the permanent record. The ProcessedEvent stored for WITHDRAWAL_CONFIRMED is the audit trail for confirmation.
- Response `ledgerEntryId` is `null`.

### WITHDRAWAL_FAILED
- Validate: `referenceId` exists in `store.events` AND type is `WITHDRAWAL_CREATED`
- Validate: `blocked >= amount`
- `blocked -= amount` ; `available += amount`
- Append **CREDIT** ledger entry: `metadata: { source: 'external', referenceId }`

### REVERSAL
- `originalEventId` must be present (non-empty string) but is NOT looked up in `store.events` — reversals can reference historical events that predate the service. It is stored as metadata only.
- `available += amount`
- Append **REVERSAL** ledger entry: `metadata: { source: 'external', originalEventId }`

### ADJUSTMENT (external, via POST /events)
- `adjustmentType` must be `CREDIT` or `DEBIT`; `reason` non-empty
- If DEBIT: `available >= amount` required
- Apply to `available`
- Append **ADJUSTMENT** ledger entry: `metadata: { source: 'external', reason }`

### ADJUSTMENT (manual, via POST /accounts/:id/adjustments)
- Same balance logic as external ADJUSTMENT
- Append **ADJUSTMENT** ledger entry: `metadata: { source: 'manual', reason }`
- No `eventId` on this ledger entry (null) — manual adjustments have no ProcessedEvent record

### Out-of-order events
Stateless: each event validates only the current snapshot. WITHDRAWAL_CONFIRMED before WITHDRAWAL_CREATED → `blocked` is 0 → 422. If WITHDRAWAL_CREATED eventually arrives and CONFIRMED is retried (no idempotency hit yet), it succeeds. This is correct for in-memory; README documents what changes in production (ordered queues per accountId).

---

## 5. LedgerEntry metadata shapes by type

| Type | metadata |
|------|----------|
| CREDIT (deposit) | `{ source: 'external' }` |
| DEBIT (withdrawal created) | `{ source: 'external' }` |
| CREDIT (withdrawal failed) | `{ source: 'external', referenceId: string }` |
| REVERSAL | `{ source: 'external', originalEventId: string }` |
| ADJUSTMENT (external) | `{ source: 'external', reason: string }` |
| ADJUSTMENT (manual) | `{ source: 'manual', reason: string }` |
| TRANSFER_OUT | `{ source: 'transfer', counterpartAccountId: uuid }` |
| TRANSFER_IN | `{ source: 'transfer', counterpartAccountId: uuid }` |

---

## 6. Transfer Atomicity

```js
function transfer({ fromAccountId, toAccountId, amount, currency, idempotencyKey, description }) {
  const idemKey = `trf:${idempotencyKey}`
  const cached = store.events.get(idemKey)
  if (cached) return { body: cached.result, statusCode: cached.statusCode }

  // all validations upfront — throw AppError before any mutation
  const accountA = getActiveAccount(fromAccountId)
  const accountB = getActiveAccount(toAccountId)
  assertCurrency(accountA, currency)
  assertCurrency(accountB, currency)
  assertSufficientBalance(accountA, currency, amount)

  // debit source
  accountA.balances[currency].available -= amount
  const debitEntry = ledgerService.appendEntry({
    type: 'TRANSFER_OUT', accountId: fromAccountId,
    amount, currency, description,
    metadata: { source: 'transfer', counterpartAccountId: toAccountId }
  })

  try {
    accountB.balances[currency].available += amount
    const creditEntry = ledgerService.appendEntry({
      type: 'TRANSFER_IN', accountId: toAccountId,
      amount, currency, description,
      metadata: { source: 'transfer', counterpartAccountId: fromAccountId }
    })

    const result = buildResponse({ debitEntry, creditEntry, ... })
    store.events.set(idemKey, { result, statusCode: 201, ... })
    return { body: result, statusCode: 201 }

  } catch (err) {
    // rollback — safe because Node.js is single-threaded; no async gap between debit and credit
    accountA.balances[currency].available += amount
    store.ledger.get(fromAccountId).pop()
    throw err
  }
}
```

---

## 7. Store Architecture

```js
// storage/store.js
const store = {
  companies: new Map(),   // id → Company
  accounts:  new Map(),   // id → Account
  ledger:    new Map(),   // accountId → LedgerEntry[] (initialized to [] on account creation)
  events:    new Map(),   // idempotencyKey|"trf:<key>" → ProcessedEvent (with statusCode)
}

store.reset = function () {
  this.companies.clear()
  this.accounts.clear()
  this.ledger.clear()
  this.events.clear()
}

module.exports = store
```

---

## 8. External Provider Integration

`external.fake.js` is called by services. Results are fire-and-forget — logged to `console.log` in development; never block the main operation path.

| Caller | Method | When | Mode |
|--------|--------|------|------|
| `company.service.createCompany` | `createGlobalAccount(companyId)` | after company is saved to store | result stored in `company.externalAccount`; null on error |
| `event.service` — DEPOSIT_PAID | `simulateDeposit(...)` | after ledger entry written | fire-and-forget |
| `event.service` — WITHDRAWAL_CREATED | `simulateWithdrawal(...)` | after ledger entry written | fire-and-forget |

`simulateConversion` is not called by any service — it exists in the provider for completeness and README explanation of extensibility.

---

## 9. Validation Rules

Applied in order: (1) required fields → (2) type/format → (3) business rules.

| Field | Rule | Error |
|-------|------|-------|
| `name`, `document`, `reason`, `description` | `typeof v === 'string' && v.trim().length > 0` | 400 |
| `amount` | `Number.isInteger(v) && v > 0` | 400 |
| `currency` | `typeof v === 'string' && v.trim().length > 0` | 400 |
| `currencies` | array, length ≥ 1, each item passes currency rule | 400 |
| `idempotencyKey` | non-empty string | 400 |
| `type` (events) | one of 6 known types | 400 |
| `type` (adjustment route) | `CREDIT` or `DEBIT` | 400 |
| `adjustmentType` | `CREDIT` or `DEBIT` (ADJUSTMENT event only) | 400 |
| `referenceId` | required for WITHDRAWAL_CONFIRMED/FAILED; exists in store.events AND type is WITHDRAWAL_CREATED | 400/404 |
| `originalEventId` | required for REVERSAL; non-empty string; NOT looked up | 400 |
| `document` uniqueness | reject if `store.companies` already has an entry with same document | 409 |
| `fromAccountId !== toAccountId` | | 400 |
| account status | must be `active` | 422 |
| currency in account | must be in `account.currencies` | 422 |
| available ≥ amount | before DEBIT, TRANSFER_OUT, WITHDRAWAL_CREATED, ADJUSTMENT(DEBIT) | 422 |
| blocked ≥ amount | before WITHDRAWAL_CONFIRMED, WITHDRAWAL_FAILED | 422 |

---

## 10. Test Strategy

### package.json scripts to add
```json
{
  "test": "jest",
  "test:coverage": "jest --coverage"
}
```

### jest.config.js
```js
module.exports = {
  testEnvironment: 'node',
  coverageThreshold: {
    global: { branches: 80, functions: 85, lines: 85, statements: 85 }
  },
  collectCoverageFrom: ['src/**/*.js'],
  coveragePathIgnorePatterns: ['/node_modules/']
}
```

**Branch coverage (80%) is the primary metric.** It catches untested conditionals — insufficient balance paths, idempotency replay, rollback — that line coverage alone misses. Providers are included in coverage since they're called from services.

### Unit tests (`tests/unit/`)

Services `require` store directly. Unit tests use inline `jest.mock`:

```js
jest.mock('../../src/storage/store', () => ({
  companies: new Map(),
  accounts: new Map(),
  ledger: new Map(),
  events: new Map(),
  reset: jest.fn()
}))
```

Each `beforeEach` clears all Maps manually. Tests verify:
- Happy path for every operation
- One test per validation rule (400, 404, 422)
- Idempotency replay: store pre-seeded with cached result → service returns cache, no mutations
- Transfer rollback: spy on `ledgerService.appendEntry` for the credit call, make it throw → assert `available` on source is restored, ledger array length unchanged
- WITHDRAWAL_CONFIRMED: no ledger entry appended to ledger array
- WITHDRAWAL_CONFIRMED/FAILED with referenceId pointing to non-WITHDRAWAL_CREATED event → 400
- REVERSAL: `originalEventId` not in store → still succeeds (no existence check)

### Integration tests (`tests/integration/`)

Import `app` from `src/app.js` (not `server.js`). Call `store.reset()` in `beforeEach`:

```js
const app = require('../../src/app')
const store = require('../../src/storage/store')
const request = require('supertest')

beforeEach(() => store.reset())
```

Scenarios (minimum — implement more):

| Scenario | Assertions |
|----------|------------|
| Full deposit flow | POST company → POST account → POST event (DEPOSIT_PAID) → GET balance shows credit |
| Full withdrawal flow | seed balance → WITHDRAWAL_CREATED → GET balance (blocked=amount) → WITHDRAWAL_CONFIRMED → GET balance (blocked=0, available unchanged) |
| Withdrawal failure | seed → WITHDRAWAL_CREATED → WITHDRAWAL_FAILED → GET balance (available restored) |
| Transfer | seed both accounts → POST transfer → GET balance on both (source debited, dest credited) |
| Idempotency: event | POST event twice with same key → both return 200 with identical body → GET balance shows one credit |
| Idempotency: transfer | POST transfer twice → first 201, second 200, same body → one debit on source |
| Insufficient balance | POST transfer with amount > available → 422 |
| Inactive account | seed account with status=suspended → POST event → 422 |
| Self-transfer | POST transfer with same fromAccountId and toAccountId → 400 |
| Statement pagination | seed 10 entries → GET ?limit=3&offset=6 → 3 entries, total=10 |
| Statement filter | seed BRL and USDT entries → GET ?currency=BRL → only BRL entries |

### Test helpers

**`tests/helpers/factory.js`** — creates entities via service layer (goes through validation):
```js
createCompany(overrides = {})     // returns Company
createAccount(companyId, overrides = {})  // returns Account
```

**`tests/helpers/seedBalance.js`** — writes directly to store for fast balance setup (bypasses validation intentionally — tests that need a pre-funded account shouldn't go through the event layer):
```js
seedBalance(accountId, currency, available, blocked = 0)
```

---

## 11. Monetary Precision

| Currency | Unit | Example |
|----------|------|---------|
| BRL | centavos | R$ 100,00 = `10000` |
| USD | cents | $100.00 = `10000` |
| USDT | 6-decimal int | 1 USDT = `1000000` |
| USDC | 6-decimal int | 1 USDC = `1000000` |

Rule: `Number.isInteger(v) && v > 0` enforced at every entry point.  
`balanceBefore` and `balanceAfter` = `available` balance only.  
Never use float arithmetic anywhere — not in calculations, not in responses.

---

## 12. Error Response Format

```json
{ "error": "Insufficient available balance", "statusCode": 422 }
```

Also handle malformed JSON body (Express parse error) in `error.middleware.js`:
```js
if (err.type === 'entity.parse.failed') {
  return res.status(400).json({ error: 'Invalid JSON body', statusCode: 400 })
}
```

| Code | Condition |
|------|-----------|
| 400 | Missing/invalid fields, self-transfer, malformed JSON, referenceId wrong event type |
| 404 | Entity not found |
| 409 | Duplicate company document |
| 422 | Business rule violation |

---

## 13. README Sections

1. Como rodar (`npm install` → `npm start` / `npm run dev` / `npm test` / `npm run test:coverage`)
2. Rotas (tabela completa: método, path, descrição, sucesso, erros possíveis)
3. Armazenamento em memória (Maps, lifecycle, por que reset() existe)
4. Como funciona o ledger (append-only, tipos, `balanceBefore/After = available only`, metadata por tipo)
5. Cálculo de saldo — snapshot + ledger (O(1) read via snapshot; ledger para auditoria; por que não recalcular do ledger em tempo real)
6. Eventos financeiros externos (tabela tipo → mutação de saldo → ledger entry; idempotência; out-of-order; WITHDRAWAL_CONFIRMED sem ledger entry e por quê)
7. Transferência (atomicidade síncrona, rollback, idempotência, Node.js single-thread como garantia local)
8. Ajuste manual (diferença externa/manual por `metadata.source`; `reason` obrigatório; sem idempotência e por quê)
9. Decisões anti-inconsistência (inteiros nunca float; idempotência por chave; política de moeda estrita; atomicidade; ledger append-only)
10. O que mudaria em produção (PostgreSQL + row-level lock; Redis para idempotência com TTL; Kafka particionado por accountId; locks distribuídos; separação event sourcing vs CQRS; auth/authz)

---

## 14. Postman Collection

File: `docs/xgate-ledger.postman_collection.json`

One folder per resource. Each request includes:
- Example request body
- Pre-request script using `pm.collectionVariables.set('companyId', ...)` to chain IDs
- Tests tab with `pm.test` assertions on status code and response shape

Environment variable: `baseUrl` = `http://localhost:3000`.
