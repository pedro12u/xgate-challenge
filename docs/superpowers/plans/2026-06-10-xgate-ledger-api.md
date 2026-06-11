# XGate Ledger API — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a production-quality Node.js/Express ledger API with in-memory storage covering companies, accounts, multi-currency balances, financial events, transfers, and manual adjustments — with full unit + integration test coverage.

**Architecture:** Strict layered architecture (routes → controllers → services → store). All business logic lives in services. The store is an in-memory singleton with `reset()` for test isolation. `app.js` exports the Express app without binding a port; `server.js` is the entry point only.

**Tech Stack:** Node.js, Express 4, uuid v9, Jest 29, Supertest 6

---

## File Map

**Create:**
- `src/app.js` — Express app factory, no `listen()`
- `src/utils/validate.js` — manual validation helpers
- `src/routes/company.routes.js`
- `src/routes/account.routes.js`
- `src/routes/event.routes.js`
- `src/routes/transfer.routes.js`
- `src/controllers/company.controller.js`
- `src/controllers/account.controller.js`
- `src/controllers/event.controller.js`
- `src/controllers/transfer.controller.js`
- `src/services/company.service.js`
- `src/services/account.service.js`
- `src/services/ledger.service.js`
- `src/services/event.service.js`
- `src/services/transfer.service.js`
- `tests/helpers/factory.js`
- `tests/helpers/seedBalance.js`
- `tests/unit/validate.test.js`
- `tests/unit/ledger.service.test.js`
- `tests/unit/company.service.test.js`
- `tests/unit/account.service.test.js`
- `tests/unit/event.service.test.js`
- `tests/unit/transfer.service.test.js`
- `tests/integration/companies.test.js`
- `tests/integration/accounts.test.js`
- `tests/integration/events.test.js`
- `tests/integration/transfers.test.js`
- `jest.config.js`
- `README.md`
- `docs/xgate-ledger.postman_collection.json`

**Modify:**
- `src/server.js` — remove app logic, only call `listen()`
- `src/storage/store.js` — add `reset()`
- `src/middleware/error.middleware.js` — add malformed JSON handling
- `package.json` — add jest + supertest devDeps, add test scripts

---

## Task 1: Foundation

**Files:** `src/app.js`, `src/server.js`, `src/storage/store.js`, `src/middleware/error.middleware.js`, `package.json`, `jest.config.js`

- [ ] **Step 1: Install test dependencies**

```bash
npm install --save-dev jest supertest
```

- [ ] **Step 2: Update `package.json` scripts**

```json
"scripts": {
  "start": "node src/server.js",
  "dev": "nodemon src/server.js",
  "test": "jest",
  "test:coverage": "jest --coverage"
}
```

- [ ] **Step 3: Create `jest.config.js`**

```js
module.exports = {
  testEnvironment: 'node',
  collectCoverageFrom: ['src/**/*.js'],
  coverageThreshold: {
    global: { branches: 80, functions: 85, lines: 85, statements: 85 }
  }
}
```

- [ ] **Step 4: Create `src/app.js`**

```js
const express = require('express')
const errorMiddleware = require('./middleware/error.middleware')

const companyRoutes = require('./routes/company.routes')
const accountRoutes = require('./routes/account.routes')
const eventRoutes = require('./routes/event.routes')
const transferRoutes = require('./routes/transfer.routes')

const app = express()
app.use(express.json())

app.get('/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() })
})

app.use('/companies', companyRoutes)
app.use('/accounts', accountRoutes)
app.use('/events', eventRoutes)
app.use('/transfers', transferRoutes)

app.use(errorMiddleware)

module.exports = app
```

- [ ] **Step 5: Rewrite `src/server.js`**

```js
const app = require('./app')

const PORT = process.env.PORT || 3000
app.listen(PORT, () => {
  console.log(`XGate Ledger API running on port ${PORT}`)
})
```

- [ ] **Step 6: Update `src/storage/store.js`**

```js
const store = {
  companies: new Map(),
  accounts:  new Map(),
  ledger:    new Map(),
  events:    new Map(),
}

store.reset = function () {
  this.companies.clear()
  this.accounts.clear()
  this.ledger.clear()
  this.events.clear()
}

module.exports = store
```

- [ ] **Step 7: Update `src/middleware/error.middleware.js`**

```js
const AppError = require('../errors/AppError')

function errorMiddleware(err, req, res, next) {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body', statusCode: 400 })
  }
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({ error: err.message, statusCode: err.statusCode })
  }
  console.error(err)
  return res.status(500).json({ error: 'Internal server error', statusCode: 500 })
}

module.exports = errorMiddleware
```

- [ ] **Step 8: Create stub route files so `app.js` doesn't crash on require**

Create each of the four route files with just an empty router:

`src/routes/company.routes.js`:
```js
const router = require('express').Router()
module.exports = router
```

Repeat identically for `account.routes.js`, `event.routes.js`, `transfer.routes.js`.

- [ ] **Step 9: Verify server starts**

```bash
npm start
```
Expected: `XGate Ledger API running on port 3000`  
Hit `Ctrl+C`.

- [ ] **Step 10: Commit**

```bash
git init
git add .
git commit -m "feat: foundation — app/server split, store reset, jest config"
```

---

## Task 2: Validation Utility

**Files:** `src/utils/validate.js`, `tests/unit/validate.test.js`

- [ ] **Step 1: Write failing tests**

```js
// tests/unit/validate.test.js
const { requireString, requirePositiveInt, requireOneOf, requireCurrencies } = require('../../src/utils/validate')
const AppError = require('../../src/errors/AppError')

describe('requireString', () => {
  it('throws 400 for undefined', () => {
    expect(() => requireString(undefined, 'name')).toThrow(AppError)
  })
  it('throws 400 for empty string', () => {
    expect(() => requireString('  ', 'name')).toThrow(AppError)
  })
  it('passes for non-empty string', () => {
    expect(() => requireString('hello', 'name')).not.toThrow()
  })
})

describe('requirePositiveInt', () => {
  it('throws for float', () => {
    expect(() => requirePositiveInt(1.5, 'amount')).toThrow(AppError)
  })
  it('throws for zero', () => {
    expect(() => requirePositiveInt(0, 'amount')).toThrow(AppError)
  })
  it('throws for negative', () => {
    expect(() => requirePositiveInt(-1, 'amount')).toThrow(AppError)
  })
  it('passes for positive integer', () => {
    expect(() => requirePositiveInt(100, 'amount')).not.toThrow()
  })
})

describe('requireOneOf', () => {
  it('throws for unknown value', () => {
    expect(() => requireOneOf('X', ['A', 'B'], 'type')).toThrow(AppError)
  })
  it('passes for known value', () => {
    expect(() => requireOneOf('A', ['A', 'B'], 'type')).not.toThrow()
  })
})

describe('requireCurrencies', () => {
  it('throws for empty array', () => {
    expect(() => requireCurrencies([], 'currencies')).toThrow(AppError)
  })
  it('throws for non-array', () => {
    expect(() => requireCurrencies('BRL', 'currencies')).toThrow(AppError)
  })
  it('throws for array with empty string', () => {
    expect(() => requireCurrencies(['BRL', ''], 'currencies')).toThrow(AppError)
  })
  it('passes for valid array', () => {
    expect(() => requireCurrencies(['BRL', 'USDT'], 'currencies')).not.toThrow()
  })
})
```

- [ ] **Step 2: Run — verify all fail**

```bash
npx jest tests/unit/validate.test.js
```
Expected: all tests fail with "Cannot find module"

- [ ] **Step 3: Implement `src/utils/validate.js`**

```js
const AppError = require('../errors/AppError')

function requireString(val, name) {
  if (typeof val !== 'string' || !val.trim()) {
    throw new AppError(`${name} is required and must be a non-empty string`, 400)
  }
}

function requirePositiveInt(val, name) {
  if (!Number.isInteger(val) || val <= 0) {
    throw new AppError(`${name} must be a positive integer`, 400)
  }
}

function requireOneOf(val, options, name) {
  if (!options.includes(val)) {
    throw new AppError(`${name} must be one of: ${options.join(', ')}`, 400)
  }
}

function requireCurrencies(val, name) {
  if (!Array.isArray(val) || val.length === 0) {
    throw new AppError(`${name} must be a non-empty array`, 400)
  }
  val.forEach((c, i) => {
    if (typeof c !== 'string' || !c.trim()) {
      throw new AppError(`${name}[${i}] must be a non-empty string`, 400)
    }
  })
}

module.exports = { requireString, requirePositiveInt, requireOneOf, requireCurrencies }
```

- [ ] **Step 4: Run — verify all pass**

```bash
npx jest tests/unit/validate.test.js
```
Expected: 10 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/utils/validate.js tests/unit/validate.test.js
git commit -m "feat: validation utility with tests"
```

---

## Task 3: Ledger Service

**Files:** `src/services/ledger.service.js`, `tests/unit/ledger.service.test.js`

- [ ] **Step 1: Write failing tests**

```js
// tests/unit/ledger.service.test.js
jest.mock('../../src/storage/store', () => ({
  accounts: new Map(),
  ledger: new Map(),
  companies: new Map(),
  events: new Map(),
}))

const store = require('../../src/storage/store')
const ledgerService = require('../../src/services/ledger.service')

beforeEach(() => {
  store.accounts.clear()
  store.ledger.clear()
})

describe('appendEntry', () => {
  it('pushes a well-formed entry into the ledger array', () => {
    store.ledger.set('acc_1', [])
    const entry = ledgerService.appendEntry({
      accountId: 'acc_1', type: 'CREDIT', amount: 1000, currency: 'BRL',
      balanceBefore: 0, balanceAfter: 1000,
      description: 'test', eventId: 'evt_1', metadata: { source: 'external' }
    })
    expect(store.ledger.get('acc_1')).toHaveLength(1)
    expect(entry.id).toBeTruthy()
    expect(entry.type).toBe('CREDIT')
    expect(entry.balanceBefore).toBe(0)
    expect(entry.balanceAfter).toBe(1000)
    expect(entry.createdAt).toBeTruthy()
  })
})

describe('getEntries', () => {
  beforeEach(() => {
    store.ledger.set('acc_1', [
      { id: '1', currency: 'BRL', createdAt: '2026-01-01T00:00:00.000Z', type: 'CREDIT', amount: 100 },
      { id: '2', currency: 'USDT', createdAt: '2026-02-01T00:00:00.000Z', type: 'DEBIT', amount: 50 },
      { id: '3', currency: 'BRL', createdAt: '2026-03-01T00:00:00.000Z', type: 'CREDIT', amount: 200 },
    ])
  })

  it('returns all entries when no filters', () => {
    const { entries, total } = ledgerService.getEntries('acc_1', {})
    expect(total).toBe(3)
    expect(entries).toHaveLength(3)
  })

  it('filters by currency', () => {
    const { entries, total } = ledgerService.getEntries('acc_1', { currency: 'BRL' })
    expect(total).toBe(2)
    expect(entries.every(e => e.currency === 'BRL')).toBe(true)
  })

  it('filters by from date (inclusive)', () => {
    const { entries, total } = ledgerService.getEntries('acc_1', { from: '2026-02-01T00:00:00.000Z' })
    expect(total).toBe(2)
  })

  it('filters by to date (inclusive)', () => {
    const { entries, total } = ledgerService.getEntries('acc_1', { to: '2026-02-01T00:00:00.000Z' })
    expect(total).toBe(2)
  })

  it('paginates with limit and offset', () => {
    const { entries, total } = ledgerService.getEntries('acc_1', { limit: 2, offset: 1 })
    expect(total).toBe(3)
    expect(entries).toHaveLength(2)
    expect(entries[0].id).toBe('2')
  })

  it('caps limit at 200', () => {
    const { entries } = ledgerService.getEntries('acc_1', { limit: 500 })
    expect(entries).toHaveLength(3)
  })

  it('returns empty array when offset exceeds total', () => {
    const { entries, total } = ledgerService.getEntries('acc_1', { offset: 10 })
    expect(total).toBe(3)
    expect(entries).toHaveLength(0)
  })
})
```

- [ ] **Step 2: Run — verify fail**

```bash
npx jest tests/unit/ledger.service.test.js
```
Expected: fail with "Cannot find module"

- [ ] **Step 3: Implement `src/services/ledger.service.js`**

```js
const { v4: uuidv4 } = require('uuid')
const store = require('../storage/store')

function appendEntry({ accountId, type, amount, currency, balanceBefore, balanceAfter, description, eventId = null, metadata = {} }) {
  const entry = {
    id: uuidv4(),
    accountId,
    type,
    amount,
    currency,
    balanceBefore,
    balanceAfter,
    eventId,
    description,
    metadata,
    createdAt: new Date().toISOString(),
  }
  store.ledger.get(accountId).push(entry)
  return entry
}

function getEntries(accountId, { currency, from, to, limit, offset } = {}) {
  const all = store.ledger.get(accountId) || []

  let filtered = all
  if (currency) filtered = filtered.filter(e => e.currency === currency)
  if (from)     filtered = filtered.filter(e => new Date(e.createdAt) >= new Date(from))
  if (to)       filtered = filtered.filter(e => new Date(e.createdAt) <= new Date(to))

  const total = filtered.length
  const parsedLimit  = Math.min(Number.isInteger(limit)  ? limit  : parseInt(limit  ?? '50', 10), 200)
  const parsedOffset = Math.max(Number.isInteger(offset) ? offset : parseInt(offset ?? '0',  10), 0)

  const entries = filtered.slice(parsedOffset, parsedOffset + parsedLimit)
  return { entries, total }
}

module.exports = { appendEntry, getEntries }
```

- [ ] **Step 4: Run — verify pass**

```bash
npx jest tests/unit/ledger.service.test.js
```
Expected: all 8 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/services/ledger.service.js tests/unit/ledger.service.test.js
git commit -m "feat: ledger service with tests"
```

---

## Task 4: Company Service + Routes

**Files:** `src/services/company.service.js`, `src/controllers/company.controller.js`, `src/routes/company.routes.js`, `tests/unit/company.service.test.js`

- [ ] **Step 1: Write failing unit tests**

```js
// tests/unit/company.service.test.js
jest.mock('../../src/storage/store', () => ({
  companies: new Map(),
  accounts: new Map(),
  ledger: new Map(),
  events: new Map(),
}))

jest.mock('../../src/providers/external.fake', () => ({
  createGlobalAccount: jest.fn().mockReturnValue({
    externalId: 'ext_1', provider: 'fake-global-bank', status: 'active',
  }),
}))

const store = require('../../src/storage/store')
const companyService = require('../../src/services/company.service')
const AppError = require('../../src/errors/AppError')

beforeEach(() => { store.companies.clear() })

describe('createCompany', () => {
  it('creates and stores a company', () => {
    const c = companyService.createCompany({ name: 'Acme', document: '00.000.000/0001-00' })
    expect(c.id).toBeTruthy()
    expect(c.name).toBe('Acme')
    expect(c.document).toBe('00.000.000/0001-00')
    expect(c.status).toBe('active')
    expect(c.externalAccount).toBeTruthy()
    expect(store.companies.has(c.id)).toBe(true)
  })

  it('throws 400 when name is missing', () => {
    expect(() => companyService.createCompany({ document: '00.000.000/0001-00' }))
      .toThrow(new AppError('name is required and must be a non-empty string', 400))
  })

  it('throws 400 when document is missing', () => {
    expect(() => companyService.createCompany({ name: 'Acme' }))
      .toThrow(new AppError('document is required and must be a non-empty string', 400))
  })

  it('throws 409 when document already exists', () => {
    companyService.createCompany({ name: 'Acme', document: 'DUP' })
    expect(() => companyService.createCompany({ name: 'Acme 2', document: 'DUP' }))
      .toThrow(new AppError('A company with this document already exists', 409))
  })

  it('sets externalAccount to null when provider throws', () => {
    const externalProvider = require('../../src/providers/external.fake')
    externalProvider.createGlobalAccount.mockImplementationOnce(() => { throw new Error('fail') })
    const c = companyService.createCompany({ name: 'Safe', document: 'SAFE-1' })
    expect(c.externalAccount).toBeNull()
  })
})

describe('getCompany', () => {
  it('returns company by id', () => {
    const c = companyService.createCompany({ name: 'Acme', document: 'DOC-1' })
    expect(companyService.getCompany(c.id)).toEqual(c)
  })

  it('throws 404 when not found', () => {
    expect(() => companyService.getCompany('nope')).toThrow(new AppError('Company not found', 404))
  })
})
```

- [ ] **Step 2: Run — verify fail**

```bash
npx jest tests/unit/company.service.test.js
```

- [ ] **Step 3: Implement `src/services/company.service.js`**

```js
const { v4: uuidv4 } = require('uuid')
const store = require('../storage/store')
const AppError = require('../errors/AppError')
const { requireString } = require('../utils/validate')
const externalProvider = require('../providers/external.fake')

function createCompany({ name, document }) {
  requireString(name, 'name')
  requireString(document, 'document')

  for (const c of store.companies.values()) {
    if (c.document === document.trim()) {
      throw new AppError('A company with this document already exists', 409)
    }
  }

  let externalAccount = null
  try {
    externalAccount = externalProvider.createGlobalAccount(uuidv4())
  } catch (_) {}

  const company = {
    id: uuidv4(),
    name: name.trim(),
    document: document.trim(),
    status: 'active',
    externalAccount,
    createdAt: new Date().toISOString(),
  }
  store.companies.set(company.id, company)
  return company
}

function getCompany(id) {
  const company = store.companies.get(id)
  if (!company) throw new AppError('Company not found', 404)
  return company
}

module.exports = { createCompany, getCompany }
```

- [ ] **Step 4: Run — verify pass**

```bash
npx jest tests/unit/company.service.test.js
```
Expected: 7 tests pass.

- [ ] **Step 5: Implement `src/controllers/company.controller.js`**

```js
const companyService = require('../services/company.service')

function create(req, res, next) {
  try {
    const company = companyService.createCompany(req.body)
    res.status(201).json(company)
  } catch (err) { next(err) }
}

function getById(req, res, next) {
  try {
    const company = companyService.getCompany(req.params.id)
    res.json(company)
  } catch (err) { next(err) }
}

module.exports = { create, getById }
```

- [ ] **Step 6: Implement `src/routes/company.routes.js`**

```js
const router = require('express').Router()
const controller = require('../controllers/company.controller')

router.post('/', controller.create)
router.get('/:id', controller.getById)

module.exports = router
```

- [ ] **Step 7: Commit**

```bash
git add src/services/company.service.js src/controllers/company.controller.js src/routes/company.routes.js tests/unit/company.service.test.js
git commit -m "feat: company service, controller, and routes with tests"
```

---

## Task 5: Account Service — Core

**Files:** `src/services/account.service.js`, `src/controllers/account.controller.js`, `src/routes/account.routes.js`, `tests/unit/account.service.test.js`

- [ ] **Step 1: Write failing unit tests**

```js
// tests/unit/account.service.test.js
jest.mock('../../src/storage/store', () => ({
  companies: new Map(),
  accounts: new Map(),
  ledger: new Map(),
  events: new Map(),
}))

const store = require('../../src/storage/store')
const accountService = require('../../src/services/account.service')
const AppError = require('../../src/errors/AppError')

beforeEach(() => {
  store.companies.clear()
  store.accounts.clear()
  store.ledger.clear()
})

function seedCompany(id = 'co_1') {
  store.companies.set(id, { id, name: 'Acme', document: 'DOC', status: 'active', createdAt: new Date().toISOString() })
}

describe('createAccount', () => {
  it('creates account with zeroed balances for each currency', () => {
    seedCompany()
    const acc = accountService.createAccount({ companyId: 'co_1', name: 'Main', currencies: ['BRL', 'USDT'] })
    expect(acc.id).toBeTruthy()
    expect(acc.status).toBe('active')
    expect(acc.balances.BRL).toEqual({ available: 0, blocked: 0 })
    expect(acc.balances.USDT).toEqual({ available: 0, blocked: 0 })
    expect(store.accounts.has(acc.id)).toBe(true)
  })

  it('initializes ledger array on creation', () => {
    seedCompany()
    const acc = accountService.createAccount({ companyId: 'co_1', name: 'Main', currencies: ['BRL'] })
    expect(store.ledger.get(acc.id)).toEqual([])
  })

  it('throws 404 when companyId not found', () => {
    expect(() => accountService.createAccount({ companyId: 'missing', name: 'X', currencies: ['BRL'] }))
      .toThrow(new AppError('Company not found', 404))
  })

  it('throws 400 when currencies is empty', () => {
    seedCompany()
    expect(() => accountService.createAccount({ companyId: 'co_1', name: 'X', currencies: [] }))
      .toThrow(AppError)
  })

  it('throws 400 when name is missing', () => {
    seedCompany()
    expect(() => accountService.createAccount({ companyId: 'co_1', currencies: ['BRL'] }))
      .toThrow(AppError)
  })
})

describe('getAccount', () => {
  it('returns account by id', () => {
    seedCompany()
    const acc = accountService.createAccount({ companyId: 'co_1', name: 'Main', currencies: ['BRL'] })
    expect(accountService.getAccount(acc.id)).toEqual(acc)
  })
  it('throws 404 when not found', () => {
    expect(() => accountService.getAccount('nope')).toThrow(new AppError('Account not found', 404))
  })
})

describe('getBalance', () => {
  it('returns accountId and balances', () => {
    seedCompany()
    const acc = accountService.createAccount({ companyId: 'co_1', name: 'Main', currencies: ['BRL'] })
    const result = accountService.getBalance(acc.id)
    expect(result.accountId).toBe(acc.id)
    expect(result.balances).toEqual({ BRL: { available: 0, blocked: 0 } })
  })
})

describe('getStatement', () => {
  it('delegates to ledgerService.getEntries and returns envelope', () => {
    seedCompany()
    const acc = accountService.createAccount({ companyId: 'co_1', name: 'Main', currencies: ['BRL'] })
    const result = accountService.getStatement(acc.id, {})
    expect(result.accountId).toBe(acc.id)
    expect(result.entries).toEqual([])
    expect(result.total).toBe(0)
  })
})
```

- [ ] **Step 2: Run — verify fail**

```bash
npx jest tests/unit/account.service.test.js
```

- [ ] **Step 3: Implement `src/services/account.service.js`**

```js
const { v4: uuidv4 } = require('uuid')
const store = require('../storage/store')
const AppError = require('../errors/AppError')
const { requireString, requirePositiveInt, requireOneOf, requireCurrencies } = require('../utils/validate')
const ledgerService = require('./ledger.service')

function createAccount({ companyId, name, currencies }) {
  requireString(name, 'name')
  requireCurrencies(currencies, 'currencies')
  if (!store.companies.has(companyId)) throw new AppError('Company not found', 404)

  const balances = {}
  currencies.forEach(c => { balances[c] = { available: 0, blocked: 0 } })

  const account = {
    id: uuidv4(),
    companyId,
    name: name.trim(),
    status: 'active',
    currencies: [...currencies],
    balances,
    createdAt: new Date().toISOString(),
  }
  store.accounts.set(account.id, account)
  store.ledger.set(account.id, [])
  return account
}

function getAccount(id) {
  const account = store.accounts.get(id)
  if (!account) throw new AppError('Account not found', 404)
  return account
}

function getBalance(accountId) {
  const account = getAccount(accountId)
  return { accountId: account.id, balances: account.balances }
}

function getStatement(accountId, filters) {
  const account = getAccount(accountId)
  const { entries, total } = ledgerService.getEntries(accountId, filters)
  return {
    accountId: account.id,
    total,
    limit: Math.min(parseInt(filters.limit ?? '50', 10), 200),
    offset: Math.max(parseInt(filters.offset ?? '0', 10), 0),
    entries,
  }
}

function createAdjustment(accountId, { amount, currency, type, reason }) {
  requirePositiveInt(amount, 'amount')
  requireString(currency, 'currency')
  requireOneOf(type, ['CREDIT', 'DEBIT'], 'type')
  requireString(reason, 'reason')

  const account = getAccount(accountId)
  if (account.status !== 'active') throw new AppError('Account is not active', 422)
  if (!account.currencies.includes(currency)) throw new AppError(`Currency ${currency} is not supported by this account`, 422)
  if (type === 'DEBIT' && account.balances[currency].available < amount) {
    throw new AppError('Insufficient available balance', 422)
  }

  const balanceBefore = account.balances[currency].available
  if (type === 'CREDIT') account.balances[currency].available += amount
  else account.balances[currency].available -= amount
  const balanceAfter = account.balances[currency].available

  const entry = ledgerService.appendEntry({
    accountId, type: 'ADJUSTMENT', amount, currency,
    balanceBefore, balanceAfter,
    description: reason,
    eventId: null,
    metadata: { source: 'manual', reason },
  })

  return {
    accountId,
    type,
    amount,
    currency,
    reason,
    ledgerEntryId: entry.id,
    balances: account.balances,
    createdAt: entry.createdAt,
  }
}

module.exports = { createAccount, getAccount, getBalance, getStatement, createAdjustment }
```

- [ ] **Step 4: Run — verify pass**

```bash
npx jest tests/unit/account.service.test.js
```
Expected: all tests pass.

- [ ] **Step 5: Implement `src/controllers/account.controller.js`**

```js
const accountService = require('../services/account.service')

function create(req, res, next) {
  try { res.status(201).json(accountService.createAccount(req.body)) }
  catch (err) { next(err) }
}

function getById(req, res, next) {
  try { res.json(accountService.getAccount(req.params.id)) }
  catch (err) { next(err) }
}

function getBalance(req, res, next) {
  try { res.json(accountService.getBalance(req.params.id)) }
  catch (err) { next(err) }
}

function getStatement(req, res, next) {
  try { res.json(accountService.getStatement(req.params.id, req.query)) }
  catch (err) { next(err) }
}

function createAdjustment(req, res, next) {
  try { res.status(201).json(accountService.createAdjustment(req.params.id, req.body)) }
  catch (err) { next(err) }
}

module.exports = { create, getById, getBalance, getStatement, createAdjustment }
```

- [ ] **Step 6: Implement `src/routes/account.routes.js`**

```js
const router = require('express').Router()
const c = require('../controllers/account.controller')

router.post('/', c.create)
router.get('/:id', c.getById)
router.get('/:id/balance', c.getBalance)
router.get('/:id/statement', c.getStatement)
router.post('/:id/adjustments', c.createAdjustment)

module.exports = router
```

- [ ] **Step 7: Commit**

```bash
git add src/services/account.service.js src/controllers/account.controller.js src/routes/account.routes.js tests/unit/account.service.test.js
git commit -m "feat: account service (create, balance, statement, adjustment) with tests"
```

---

## Task 6: Event Service

**Files:** `src/services/event.service.js`, `tests/unit/event.service.test.js`

- [ ] **Step 1: Write failing unit tests**

```js
// tests/unit/event.service.test.js
jest.mock('../../src/storage/store', () => ({
  companies: new Map(),
  accounts: new Map(),
  ledger: new Map(),
  events: new Map(),
}))

jest.mock('../../src/providers/external.fake', () => ({
  simulateDeposit: jest.fn(),
  simulateWithdrawal: jest.fn(),
}))

const store = require('../../src/storage/store')
const eventService = require('../../src/services/event.service')
const AppError = require('../../src/errors/AppError')

beforeEach(() => {
  store.accounts.clear()
  store.ledger.clear()
  store.events.clear()
})

function makeAccount(id = 'acc_1', overrides = {}) {
  const acc = {
    id,
    status: 'active',
    currencies: ['BRL'],
    balances: { BRL: { available: 100000, blocked: 0 } },
    ...overrides,
  }
  store.accounts.set(id, acc)
  store.ledger.set(id, [])
  return acc
}

function baseEvent(overrides = {}) {
  return {
    type: 'DEPOSIT_PAID', accountId: 'acc_1', amount: 10000,
    currency: 'BRL', idempotencyKey: 'k1', description: 'test',
    ...overrides,
  }
}

// --- DEPOSIT_PAID ---
describe('DEPOSIT_PAID', () => {
  it('credits available balance', () => {
    const acc = makeAccount()
    eventService.processEvent(baseEvent())
    expect(acc.balances.BRL.available).toBe(110000)
  })

  it('appends a CREDIT ledger entry with correct balanceBefore/After', () => {
    makeAccount()
    eventService.processEvent(baseEvent({ amount: 5000 }))
    const entry = store.ledger.get('acc_1')[0]
    expect(entry.type).toBe('CREDIT')
    expect(entry.balanceBefore).toBe(100000)
    expect(entry.balanceAfter).toBe(105000)
  })

  it('returns eventId, ledgerEntryId, and updated balances', () => {
    makeAccount()
    const result = eventService.processEvent(baseEvent())
    expect(result.eventId).toBeTruthy()
    expect(result.ledgerEntryId).toBeTruthy()
    expect(result.balances.BRL.available).toBe(110000)
  })
})

// --- IDEMPOTENCY ---
describe('idempotency', () => {
  it('returns cached result on duplicate key without re-processing', () => {
    const acc = makeAccount()
    eventService.processEvent(baseEvent({ idempotencyKey: 'dup' }))
    const balanceAfterFirst = acc.balances.BRL.available

    eventService.processEvent(baseEvent({ idempotencyKey: 'dup', amount: 99999 }))
    expect(acc.balances.BRL.available).toBe(balanceAfterFirst) // no second mutation
    expect(store.ledger.get('acc_1')).toHaveLength(1) // no second ledger entry
  })
})

// --- VALIDATION ---
describe('validation', () => {
  it('throws 404 when account not found', () => {
    expect(() => eventService.processEvent(baseEvent({ accountId: 'nope' }))).toThrow(new AppError('Account not found', 404))
  })
  it('throws 422 when account is suspended', () => {
    makeAccount('acc_1', { status: 'suspended' })
    expect(() => eventService.processEvent(baseEvent())).toThrow(new AppError('Account is not active', 422))
  })
  it('throws 422 when currency not in account', () => {
    makeAccount()
    expect(() => eventService.processEvent(baseEvent({ currency: 'USD' }))).toThrow(new AppError('Currency USD is not supported by this account', 422))
  })
  it('throws 400 for unknown event type', () => {
    makeAccount()
    expect(() => eventService.processEvent(baseEvent({ type: 'UNKNOWN' }))).toThrow(AppError)
  })
  it('throws 400 when amount is a float', () => {
    makeAccount()
    expect(() => eventService.processEvent(baseEvent({ amount: 1.5 }))).toThrow(AppError)
  })
})

// --- WITHDRAWAL flow ---
describe('WITHDRAWAL_CREATED', () => {
  it('moves amount from available to blocked', () => {
    const acc = makeAccount()
    eventService.processEvent(baseEvent({ type: 'WITHDRAWAL_CREATED', idempotencyKey: 'w1' }))
    expect(acc.balances.BRL.available).toBe(90000)
    expect(acc.balances.BRL.blocked).toBe(10000)
  })
  it('appends a DEBIT ledger entry', () => {
    makeAccount()
    eventService.processEvent(baseEvent({ type: 'WITHDRAWAL_CREATED', idempotencyKey: 'w1' }))
    expect(store.ledger.get('acc_1')[0].type).toBe('DEBIT')
  })
  it('throws 422 on insufficient balance', () => {
    makeAccount('acc_1', { balances: { BRL: { available: 100, blocked: 0 } } })
    expect(() => eventService.processEvent(baseEvent({ type: 'WITHDRAWAL_CREATED', amount: 200, idempotencyKey: 'w1' }))).toThrow(new AppError('Insufficient available balance', 422))
  })
})

describe('WITHDRAWAL_CONFIRMED', () => {
  beforeEach(() => {
    makeAccount()
    eventService.processEvent(baseEvent({ type: 'WITHDRAWAL_CREATED', idempotencyKey: 'wc1' }))
  })

  it('removes amount from blocked, does NOT change available', () => {
    const acc = store.accounts.get('acc_1')
    const availableBefore = acc.balances.BRL.available
    eventService.processEvent(baseEvent({ type: 'WITHDRAWAL_CONFIRMED', idempotencyKey: 'conf1', referenceId: 'wc1' }))
    expect(acc.balances.BRL.blocked).toBe(0)
    expect(acc.balances.BRL.available).toBe(availableBefore)
  })

  it('does NOT append a ledger entry (available unchanged)', () => {
    const countBefore = store.ledger.get('acc_1').length
    eventService.processEvent(baseEvent({ type: 'WITHDRAWAL_CONFIRMED', idempotencyKey: 'conf1', referenceId: 'wc1' }))
    expect(store.ledger.get('acc_1').length).toBe(countBefore)
  })

  it('returns ledgerEntryId as null', () => {
    const result = eventService.processEvent(baseEvent({ type: 'WITHDRAWAL_CONFIRMED', idempotencyKey: 'conf1', referenceId: 'wc1' }))
    expect(result.ledgerEntryId).toBeNull()
  })

  it('throws 404 when referenceId not found', () => {
    expect(() => eventService.processEvent(baseEvent({ type: 'WITHDRAWAL_CONFIRMED', idempotencyKey: 'conf2', referenceId: 'NOPE' }))).toThrow(new AppError('Referenced event not found', 404))
  })

  it('throws 400 when referenceId points to non-WITHDRAWAL_CREATED event', () => {
    eventService.processEvent(baseEvent({ idempotencyKey: 'dep1' }))
    expect(() => eventService.processEvent(baseEvent({ type: 'WITHDRAWAL_CONFIRMED', idempotencyKey: 'conf3', referenceId: 'dep1' }))).toThrow(new AppError('referenceId must point to a WITHDRAWAL_CREATED event', 400))
  })
})

describe('WITHDRAWAL_FAILED', () => {
  beforeEach(() => {
    makeAccount()
    eventService.processEvent(baseEvent({ type: 'WITHDRAWAL_CREATED', idempotencyKey: 'wf1' }))
  })

  it('returns blocked amount to available', () => {
    const acc = store.accounts.get('acc_1')
    eventService.processEvent(baseEvent({ type: 'WITHDRAWAL_FAILED', idempotencyKey: 'fail1', referenceId: 'wf1' }))
    expect(acc.balances.BRL.blocked).toBe(0)
    expect(acc.balances.BRL.available).toBe(100000)
  })

  it('appends a CREDIT ledger entry', () => {
    eventService.processEvent(baseEvent({ type: 'WITHDRAWAL_FAILED', idempotencyKey: 'fail1', referenceId: 'wf1' }))
    const entries = store.ledger.get('acc_1')
    expect(entries[entries.length - 1].type).toBe('CREDIT')
  })
})

// --- REVERSAL ---
describe('REVERSAL', () => {
  it('credits available', () => {
    const acc = makeAccount()
    eventService.processEvent(baseEvent({ type: 'REVERSAL', idempotencyKey: 'rev1', originalEventId: 'some-uuid' }))
    expect(acc.balances.BRL.available).toBe(110000)
  })
  it('appends REVERSAL ledger entry', () => {
    makeAccount()
    eventService.processEvent(baseEvent({ type: 'REVERSAL', idempotencyKey: 'rev1', originalEventId: 'some-uuid' }))
    expect(store.ledger.get('acc_1')[0].type).toBe('REVERSAL')
  })
  it('does NOT require originalEventId to exist in store', () => {
    makeAccount()
    expect(() => eventService.processEvent(baseEvent({ type: 'REVERSAL', idempotencyKey: 'rev1', originalEventId: 'historical-uuid' }))).not.toThrow()
  })
  it('throws 400 when originalEventId is missing', () => {
    makeAccount()
    expect(() => eventService.processEvent(baseEvent({ type: 'REVERSAL', idempotencyKey: 'rev1' }))).toThrow(AppError)
  })
})

// --- ADJUSTMENT (external) ---
describe('ADJUSTMENT (external)', () => {
  it('credits available on CREDIT type', () => {
    const acc = makeAccount()
    eventService.processEvent(baseEvent({ type: 'ADJUSTMENT', idempotencyKey: 'adj1', adjustmentType: 'CREDIT', reason: 'fix' }))
    expect(acc.balances.BRL.available).toBe(110000)
  })
  it('debits available on DEBIT type', () => {
    const acc = makeAccount()
    eventService.processEvent(baseEvent({ type: 'ADJUSTMENT', idempotencyKey: 'adj1', adjustmentType: 'DEBIT', reason: 'fix' }))
    expect(acc.balances.BRL.available).toBe(90000)
  })
  it('throws 400 when adjustmentType missing', () => {
    makeAccount()
    expect(() => eventService.processEvent(baseEvent({ type: 'ADJUSTMENT', idempotencyKey: 'adj1', reason: 'fix' }))).toThrow(AppError)
  })
  it('throws 422 on DEBIT when balance insufficient', () => {
    makeAccount('acc_1', { balances: { BRL: { available: 5000, blocked: 0 } } })
    expect(() => eventService.processEvent(baseEvent({ type: 'ADJUSTMENT', idempotencyKey: 'adj1', amount: 10000, adjustmentType: 'DEBIT', reason: 'fix' }))).toThrow(new AppError('Insufficient available balance', 422))
  })
})
```

- [ ] **Step 2: Run — verify fail**

```bash
npx jest tests/unit/event.service.test.js
```

- [ ] **Step 3: Implement `src/services/event.service.js`**

```js
const { v4: uuidv4 } = require('uuid')
const store = require('../storage/store')
const AppError = require('../errors/AppError')
const { requireString, requirePositiveInt, requireOneOf } = require('../utils/validate')
const ledgerService = require('./ledger.service')
const externalProvider = require('../providers/external.fake')

const VALID_TYPES = ['DEPOSIT_PAID', 'WITHDRAWAL_CREATED', 'WITHDRAWAL_CONFIRMED', 'WITHDRAWAL_FAILED', 'REVERSAL', 'ADJUSTMENT']

function processEvent(data) {
  const { type, accountId, amount, currency, idempotencyKey, description, referenceId, originalEventId, adjustmentType, reason } = data

  // idempotency — check before any validation
  const cached = store.events.get(idempotencyKey)
  if (cached) return cached.result

  requireOneOf(type, VALID_TYPES, 'type')
  requirePositiveInt(amount, 'amount')
  requireString(currency, 'currency')
  requireString(idempotencyKey, 'idempotencyKey')
  requireString(description, 'description')

  const account = store.accounts.get(accountId)
  if (!account) throw new AppError('Account not found', 404)
  if (account.status !== 'active') throw new AppError('Account is not active', 422)
  if (!account.currencies.includes(currency)) throw new AppError(`Currency ${currency} is not supported by this account`, 422)

  let ledgerEntry = null

  if (type === 'DEPOSIT_PAID') {
    const balanceBefore = account.balances[currency].available
    account.balances[currency].available += amount
    ledgerEntry = ledgerService.appendEntry({
      accountId, type: 'CREDIT', amount, currency,
      balanceBefore, balanceAfter: account.balances[currency].available,
      description, eventId: null, metadata: { source: 'external' },
    })
    try { externalProvider.simulateDeposit({ accountId, amount, currency }) } catch (_) {}
  }

  else if (type === 'WITHDRAWAL_CREATED') {
    if (account.balances[currency].available < amount) throw new AppError('Insufficient available balance', 422)
    const balanceBefore = account.balances[currency].available
    account.balances[currency].available -= amount
    account.balances[currency].blocked += amount
    ledgerEntry = ledgerService.appendEntry({
      accountId, type: 'DEBIT', amount, currency,
      balanceBefore, balanceAfter: account.balances[currency].available,
      description, eventId: null, metadata: { source: 'external' },
    })
    try { externalProvider.simulateWithdrawal({ accountId, amount, currency }) } catch (_) {}
  }

  else if (type === 'WITHDRAWAL_CONFIRMED') {
    requireString(referenceId, 'referenceId')
    const refEvent = store.events.get(referenceId)
    if (!refEvent) throw new AppError('Referenced event not found', 404)
    if (refEvent.type !== 'WITHDRAWAL_CREATED') throw new AppError('referenceId must point to a WITHDRAWAL_CREATED event', 400)
    if (account.balances[currency].blocked < amount) throw new AppError('Insufficient blocked balance', 422)
    account.balances[currency].blocked -= amount
    // no ledger entry — available did not change
  }

  else if (type === 'WITHDRAWAL_FAILED') {
    requireString(referenceId, 'referenceId')
    const refEvent = store.events.get(referenceId)
    if (!refEvent) throw new AppError('Referenced event not found', 404)
    if (refEvent.type !== 'WITHDRAWAL_CREATED') throw new AppError('referenceId must point to a WITHDRAWAL_CREATED event', 400)
    if (account.balances[currency].blocked < amount) throw new AppError('Insufficient blocked balance', 422)
    const balanceBefore = account.balances[currency].available
    account.balances[currency].blocked -= amount
    account.balances[currency].available += amount
    ledgerEntry = ledgerService.appendEntry({
      accountId, type: 'CREDIT', amount, currency,
      balanceBefore, balanceAfter: account.balances[currency].available,
      description, eventId: null, metadata: { source: 'external', referenceId },
    })
  }

  else if (type === 'REVERSAL') {
    requireString(originalEventId, 'originalEventId')
    const balanceBefore = account.balances[currency].available
    account.balances[currency].available += amount
    ledgerEntry = ledgerService.appendEntry({
      accountId, type: 'REVERSAL', amount, currency,
      balanceBefore, balanceAfter: account.balances[currency].available,
      description, eventId: null, metadata: { source: 'external', originalEventId },
    })
  }

  else if (type === 'ADJUSTMENT') {
    requireOneOf(adjustmentType, ['CREDIT', 'DEBIT'], 'adjustmentType')
    requireString(reason, 'reason')
    if (adjustmentType === 'DEBIT' && account.balances[currency].available < amount) {
      throw new AppError('Insufficient available balance', 422)
    }
    const balanceBefore = account.balances[currency].available
    if (adjustmentType === 'CREDIT') account.balances[currency].available += amount
    else account.balances[currency].available -= amount
    ledgerEntry = ledgerService.appendEntry({
      accountId, type: 'ADJUSTMENT', amount, currency,
      balanceBefore, balanceAfter: account.balances[currency].available,
      description, eventId: null, metadata: { source: 'external', reason },
    })
  }

  const event = {
    id: uuidv4(),
    type,
    accountId,
    amount,
    currency,
    idempotencyKey,
    status: 'processed',
    processedAt: new Date().toISOString(),
  }

  if (ledgerEntry) ledgerEntry.eventId = event.id

  const result = {
    eventId: event.id,
    idempotencyKey,
    status: 'processed',
    ledgerEntryId: ledgerEntry ? ledgerEntry.id : null,
    balances: account.balances,
  }

  event.result = result
  store.events.set(idempotencyKey, event)
  return result
}

module.exports = { processEvent }
```

- [ ] **Step 4: Run — verify pass**

```bash
npx jest tests/unit/event.service.test.js
```
Expected: all tests pass.

- [ ] **Step 5: Implement `src/controllers/event.controller.js`**

```js
const eventService = require('../services/event.service')

function process(req, res, next) {
  try { res.status(200).json(eventService.processEvent(req.body)) }
  catch (err) { next(err) }
}

module.exports = { process }
```

- [ ] **Step 6: Implement `src/routes/event.routes.js`**

```js
const router = require('express').Router()
const controller = require('../controllers/event.controller')

router.post('/', controller.process)

module.exports = router
```

- [ ] **Step 7: Commit**

```bash
git add src/services/event.service.js src/controllers/event.controller.js src/routes/event.routes.js tests/unit/event.service.test.js
git commit -m "feat: event service (all types, idempotency) with tests"
```

---

## Task 7: Transfer Service + Routes

**Files:** `src/services/transfer.service.js`, `src/controllers/transfer.controller.js`, `src/routes/transfer.routes.js`, `tests/unit/transfer.service.test.js`

- [ ] **Step 1: Write failing unit tests**

```js
// tests/unit/transfer.service.test.js
jest.mock('../../src/storage/store', () => ({
  companies: new Map(),
  accounts: new Map(),
  ledger: new Map(),
  events: new Map(),
}))

const store = require('../../src/storage/store')
const transferService = require('../../src/services/transfer.service')
const AppError = require('../../src/errors/AppError')

beforeEach(() => {
  store.accounts.clear()
  store.ledger.clear()
  store.events.clear()
})

function makeAccount(id, available = 100000, currencies = ['BRL']) {
  const balances = {}
  currencies.forEach(c => { balances[c] = { available, blocked: 0 } })
  const acc = { id, status: 'active', currencies, balances }
  store.accounts.set(id, acc)
  store.ledger.set(id, [])
  return acc
}

function baseTransfer(overrides = {}) {
  return {
    fromAccountId: 'src', toAccountId: 'dst',
    amount: 5000, currency: 'BRL',
    idempotencyKey: 'trf1', description: 'test',
    ...overrides,
  }
}

describe('transfer', () => {
  it('debits source and credits destination', () => {
    const src = makeAccount('src')
    const dst = makeAccount('dst')
    transferService.transfer(baseTransfer())
    expect(src.balances.BRL.available).toBe(95000)
    expect(dst.balances.BRL.available).toBe(105000)
  })

  it('creates TRANSFER_OUT on source and TRANSFER_IN on destination', () => {
    makeAccount('src'); makeAccount('dst')
    transferService.transfer(baseTransfer())
    expect(store.ledger.get('src')[0].type).toBe('TRANSFER_OUT')
    expect(store.ledger.get('dst')[0].type).toBe('TRANSFER_IN')
  })

  it('cross-links counterpartAccountId in metadata', () => {
    makeAccount('src'); makeAccount('dst')
    transferService.transfer(baseTransfer())
    expect(store.ledger.get('src')[0].metadata.counterpartAccountId).toBe('dst')
    expect(store.ledger.get('dst')[0].metadata.counterpartAccountId).toBe('src')
  })

  it('returns transferId, ledgerEntries, status 201', () => {
    makeAccount('src'); makeAccount('dst')
    const { result, statusCode } = transferService.transfer(baseTransfer())
    expect(result.transferId).toBeTruthy()
    expect(result.ledgerEntries.debit.type).toBe('TRANSFER_OUT')
    expect(result.ledgerEntries.credit.type).toBe('TRANSFER_IN')
    expect(statusCode).toBe(201)
  })

  it('replays cached result on duplicate idempotencyKey', () => {
    makeAccount('src'); makeAccount('dst')
    transferService.transfer(baseTransfer({ idempotencyKey: 'dup' }))
    const srcAfterFirst = store.accounts.get('src').balances.BRL.available

    transferService.transfer(baseTransfer({ idempotencyKey: 'dup', amount: 99999 }))
    expect(store.accounts.get('src').balances.BRL.available).toBe(srcAfterFirst)
    expect(store.ledger.get('src')).toHaveLength(1)
  })

  it('idempotency replay returns statusCode 200', () => {
    makeAccount('src'); makeAccount('dst')
    transferService.transfer(baseTransfer({ idempotencyKey: 'dup2' }))
    const { statusCode } = transferService.transfer(baseTransfer({ idempotencyKey: 'dup2' }))
    expect(statusCode).toBe(200)
  })

  it('throws 400 for self-transfer', () => {
    makeAccount('src')
    expect(() => transferService.transfer(baseTransfer({ toAccountId: 'src' }))).toThrow(new AppError('fromAccountId and toAccountId must be different', 400))
  })

  it('throws 404 when source not found', () => {
    makeAccount('dst')
    expect(() => transferService.transfer(baseTransfer({ fromAccountId: 'nope' }))).toThrow(new AppError('Source account not found', 404))
  })

  it('throws 404 when destination not found', () => {
    makeAccount('src')
    expect(() => transferService.transfer(baseTransfer({ toAccountId: 'nope' }))).toThrow(new AppError('Destination account not found', 404))
  })

  it('throws 422 when source has insufficient balance', () => {
    makeAccount('src', 1000); makeAccount('dst')
    expect(() => transferService.transfer(baseTransfer({ amount: 5000 }))).toThrow(new AppError('Insufficient available balance', 422))
  })

  it('throws 422 when currency not in source account', () => {
    makeAccount('src', 100000, ['USDT']); makeAccount('dst')
    expect(() => transferService.transfer(baseTransfer({ currency: 'BRL' }))).toThrow(new AppError('Currency BRL is not supported by the source account', 422))
  })

  it('throws 422 when currency not in destination account', () => {
    makeAccount('src'); makeAccount('dst', 0, ['USDT'])
    expect(() => transferService.transfer(baseTransfer({ currency: 'BRL' }))).toThrow(new AppError('Currency BRL is not supported by the destination account', 422))
  })

  it('rolls back source debit if credit throws', () => {
    const src = makeAccount('src')
    const dst = makeAccount('dst')
    // sabotage dst so credit fails: remove its ledger array so appendEntry throws
    store.ledger.delete('dst')

    expect(() => transferService.transfer(baseTransfer())).toThrow()
    expect(src.balances.BRL.available).toBe(100000) // restored
    expect(store.ledger.get('src')).toHaveLength(0) // entry popped
  })
})
```

- [ ] **Step 2: Run — verify fail**

```bash
npx jest tests/unit/transfer.service.test.js
```

- [ ] **Step 3: Implement `src/services/transfer.service.js`**

```js
const { v4: uuidv4 } = require('uuid')
const store = require('../storage/store')
const AppError = require('../errors/AppError')
const { requireString, requirePositiveInt } = require('../utils/validate')
const ledgerService = require('./ledger.service')

function transfer({ fromAccountId, toAccountId, amount, currency, idempotencyKey, description }) {
  const idemKey = `trf:${idempotencyKey}`
  const cached = store.events.get(idemKey)
  if (cached) return { result: cached.result, statusCode: 200 }

  requireString(idempotencyKey, 'idempotencyKey')
  requirePositiveInt(amount, 'amount')
  requireString(currency, 'currency')
  requireString(description, 'description')

  if (fromAccountId === toAccountId) {
    throw new AppError('fromAccountId and toAccountId must be different', 400)
  }

  const accountA = store.accounts.get(fromAccountId)
  if (!accountA) throw new AppError('Source account not found', 404)

  const accountB = store.accounts.get(toAccountId)
  if (!accountB) throw new AppError('Destination account not found', 404)

  if (accountA.status !== 'active') throw new AppError('Source account is not active', 422)
  if (accountB.status !== 'active') throw new AppError('Destination account is not active', 422)
  if (!accountA.currencies.includes(currency)) throw new AppError(`Currency ${currency} is not supported by the source account`, 422)
  if (!accountB.currencies.includes(currency)) throw new AppError(`Currency ${currency} is not supported by the destination account`, 422)
  if (accountA.balances[currency].available < amount) throw new AppError('Insufficient available balance', 422)

  const balanceBeforeA = accountA.balances[currency].available
  accountA.balances[currency].available -= amount
  const debitEntry = ledgerService.appendEntry({
    accountId: fromAccountId, type: 'TRANSFER_OUT', amount, currency,
    balanceBefore: balanceBeforeA, balanceAfter: accountA.balances[currency].available,
    description, eventId: null,
    metadata: { source: 'transfer', counterpartAccountId: toAccountId },
  })

  let creditEntry
  try {
    const balanceBeforeB = accountB.balances[currency].available
    accountB.balances[currency].available += amount
    creditEntry = ledgerService.appendEntry({
      accountId: toAccountId, type: 'TRANSFER_IN', amount, currency,
      balanceBefore: balanceBeforeB, balanceAfter: accountB.balances[currency].available,
      description, eventId: null,
      metadata: { source: 'transfer', counterpartAccountId: fromAccountId },
    })
  } catch (err) {
    accountA.balances[currency].available += amount
    store.ledger.get(fromAccountId).pop()
    throw err
  }

  const transferId = uuidv4()
  const createdAt = new Date().toISOString()
  const result = {
    transferId,
    fromAccountId,
    toAccountId,
    amount,
    currency,
    description,
    ledgerEntries: {
      debit:  { id: debitEntry.id,  type: 'TRANSFER_OUT' },
      credit: { id: creditEntry.id, type: 'TRANSFER_IN'  },
    },
    createdAt,
  }

  store.events.set(idemKey, { result, statusCode: 201, type: 'TRANSFER', processedAt: createdAt })
  return { result, statusCode: 201 }
}

module.exports = { transfer }
```

- [ ] **Step 4: Run — verify pass**

```bash
npx jest tests/unit/transfer.service.test.js
```
Expected: all 13 tests pass.

- [ ] **Step 5: Implement controller and routes**

`src/controllers/transfer.controller.js`:
```js
const transferService = require('../services/transfer.service')

function create(req, res, next) {
  try {
    const { result, statusCode } = transferService.transfer(req.body)
    res.status(statusCode).json(result)
  } catch (err) { next(err) }
}

module.exports = { create }
```

`src/routes/transfer.routes.js`:
```js
const router = require('express').Router()
const controller = require('../controllers/transfer.controller')

router.post('/', controller.create)

module.exports = router
```

- [ ] **Step 6: Commit**

```bash
git add src/services/transfer.service.js src/controllers/transfer.controller.js src/routes/transfer.routes.js tests/unit/transfer.service.test.js
git commit -m "feat: transfer service with atomicity, rollback, idempotency and tests"
```

---

## Task 8: Integration Tests

**Files:** `tests/helpers/factory.js`, `tests/helpers/seedBalance.js`, `tests/integration/companies.test.js`, `tests/integration/accounts.test.js`, `tests/integration/events.test.js`, `tests/integration/transfers.test.js`

- [ ] **Step 1: Create test helpers**

`tests/helpers/factory.js`:
```js
const companyService = require('../../src/services/company.service')
const accountService = require('../../src/services/account.service')

let docCounter = 0

function createCompany(overrides = {}) {
  docCounter++
  return companyService.createCompany({
    name: 'Test Company',
    document: `DOC-${docCounter}`,
    ...overrides,
  })
}

function createAccount(companyId, overrides = {}) {
  return accountService.createAccount({
    companyId,
    name: 'Test Account',
    currencies: ['BRL'],
    ...overrides,
  })
}

module.exports = { createCompany, createAccount }
```

`tests/helpers/seedBalance.js`:
```js
const store = require('../../src/storage/store')

function seedBalance(accountId, currency, available, blocked = 0) {
  const account = store.accounts.get(accountId)
  if (!account.balances[currency]) {
    account.balances[currency] = { available: 0, blocked: 0 }
  }
  account.balances[currency].available = available
  account.balances[currency].blocked = blocked
}

module.exports = seedBalance
```

- [ ] **Step 2: Write companies integration tests**

```js
// tests/integration/companies.test.js
const request = require('supertest')
const app = require('../../src/app')
const store = require('../../src/storage/store')

beforeEach(() => store.reset())

describe('POST /companies', () => {
  it('returns 201 with company object', async () => {
    const res = await request(app).post('/companies').send({ name: 'Acme', document: '11.111.111/0001-11' })
    expect(res.status).toBe(201)
    expect(res.body.id).toBeTruthy()
    expect(res.body.status).toBe('active')
    expect(res.body.document).toBe('11.111.111/0001-11')
  })

  it('returns 400 when name missing', async () => {
    const res = await request(app).post('/companies').send({ document: 'DOC' })
    expect(res.status).toBe(400)
    expect(res.body.error).toBeTruthy()
  })

  it('returns 409 on duplicate document', async () => {
    await request(app).post('/companies').send({ name: 'A', document: 'DUP' })
    const res = await request(app).post('/companies').send({ name: 'B', document: 'DUP' })
    expect(res.status).toBe(409)
  })
})

describe('GET /companies/:id', () => {
  it('returns company by id', async () => {
    const created = await request(app).post('/companies').send({ name: 'X', document: 'X-DOC' })
    const res = await request(app).get(`/companies/${created.body.id}`)
    expect(res.status).toBe(200)
    expect(res.body.id).toBe(created.body.id)
  })

  it('returns 404 for unknown id', async () => {
    const res = await request(app).get('/companies/nope')
    expect(res.status).toBe(404)
  })
})
```

- [ ] **Step 3: Write accounts integration tests**

```js
// tests/integration/accounts.test.js
const request = require('supertest')
const app = require('../../src/app')
const store = require('../../src/storage/store')
const { createCompany, createAccount } = require('../helpers/factory')
const seedBalance = require('../helpers/seedBalance')

beforeEach(() => store.reset())

describe('POST /accounts', () => {
  it('returns 201 with zero balances', async () => {
    const company = createCompany()
    const res = await request(app).post('/accounts').send({ companyId: company.id, name: 'Main', currencies: ['BRL', 'USDT'] })
    expect(res.status).toBe(201)
    expect(res.body.balances.BRL).toEqual({ available: 0, blocked: 0 })
    expect(res.body.balances.USDT).toEqual({ available: 0, blocked: 0 })
  })

  it('returns 404 when companyId not found', async () => {
    const res = await request(app).post('/accounts').send({ companyId: 'nope', name: 'X', currencies: ['BRL'] })
    expect(res.status).toBe(404)
  })
})

describe('GET /accounts/:id/balance', () => {
  it('returns current balance', async () => {
    const company = createCompany()
    const account = createAccount(company.id)
    seedBalance(account.id, 'BRL', 50000)
    const res = await request(app).get(`/accounts/${account.id}/balance`)
    expect(res.status).toBe(200)
    expect(res.body.balances.BRL.available).toBe(50000)
  })
})

describe('GET /accounts/:id/statement', () => {
  it('returns paginated entries with total', async () => {
    const company = createCompany()
    const account = createAccount(company.id)
    // create 3 entries via events
    for (let i = 1; i <= 3; i++) {
      await request(app).post('/events').send({
        type: 'DEPOSIT_PAID', accountId: account.id,
        amount: 1000, currency: 'BRL',
        idempotencyKey: `dep_${i}`, description: 'test'
      })
    }
    const res = await request(app).get(`/accounts/${account.id}/statement?limit=2&offset=0`)
    expect(res.status).toBe(200)
    expect(res.body.total).toBe(3)
    expect(res.body.entries).toHaveLength(2)
  })

  it('filters by currency', async () => {
    const company = createCompany()
    const account = createAccount(company.id, { currencies: ['BRL', 'USDT'] })
    await request(app).post('/events').send({ type: 'DEPOSIT_PAID', accountId: account.id, amount: 1000, currency: 'BRL', idempotencyKey: 'b1', description: 't' })
    await request(app).post('/events').send({ type: 'DEPOSIT_PAID', accountId: account.id, amount: 1000, currency: 'USDT', idempotencyKey: 'u1', description: 't' })
    const res = await request(app).get(`/accounts/${account.id}/statement?currency=BRL`)
    expect(res.body.total).toBe(1)
    expect(res.body.entries[0].currency).toBe('BRL')
  })
})

describe('POST /accounts/:id/adjustments', () => {
  it('credits available balance', async () => {
    const company = createCompany()
    const account = createAccount(company.id)
    const res = await request(app).post(`/accounts/${account.id}/adjustments`).send({ amount: 500, currency: 'BRL', type: 'CREDIT', reason: 'fix' })
    expect(res.status).toBe(201)
    expect(res.body.balances.BRL.available).toBe(500)
    expect(res.body.ledgerEntryId).toBeTruthy()
  })

  it('returns 422 on DEBIT exceeding balance', async () => {
    const company = createCompany()
    const account = createAccount(company.id)
    const res = await request(app).post(`/accounts/${account.id}/adjustments`).send({ amount: 100, currency: 'BRL', type: 'DEBIT', reason: 'fix' })
    expect(res.status).toBe(422)
  })
})
```

- [ ] **Step 4: Write events integration tests**

```js
// tests/integration/events.test.js
const request = require('supertest')
const app = require('../../src/app')
const store = require('../../src/storage/store')
const { createCompany, createAccount } = require('../helpers/factory')
const seedBalance = require('../helpers/seedBalance')

beforeEach(() => store.reset())

async function postEvent(body) {
  return request(app).post('/events').send(body)
}

describe('DEPOSIT_PAID', () => {
  it('returns 200 and credits balance', async () => {
    const c = createCompany(); const a = createAccount(c.id)
    const res = await postEvent({ type: 'DEPOSIT_PAID', accountId: a.id, amount: 100000, currency: 'BRL', idempotencyKey: 'd1', description: 'dep' })
    expect(res.status).toBe(200)
    expect(res.body.balances.BRL.available).toBe(100000)
  })

  it('is idempotent — second call returns same body, no double credit', async () => {
    const c = createCompany(); const a = createAccount(c.id)
    const body = { type: 'DEPOSIT_PAID', accountId: a.id, amount: 100000, currency: 'BRL', idempotencyKey: 'idem1', description: 'dep' }
    const r1 = await postEvent(body)
    const r2 = await postEvent(body)
    expect(r1.body).toEqual(r2.body)
    expect(r2.status).toBe(200)
    const balance = await request(app).get(`/accounts/${a.id}/balance`)
    expect(balance.body.balances.BRL.available).toBe(100000)
  })
})

describe('WITHDRAWAL flow', () => {
  it('CREATED blocks funds, CONFIRMED finalizes, balance unchanged', async () => {
    const c = createCompany(); const a = createAccount(c.id)
    seedBalance(a.id, 'BRL', 100000)

    await postEvent({ type: 'WITHDRAWAL_CREATED', accountId: a.id, amount: 30000, currency: 'BRL', idempotencyKey: 'w1', description: 'wdw' })
    const mid = await request(app).get(`/accounts/${a.id}/balance`)
    expect(mid.body.balances.BRL.available).toBe(70000)
    expect(mid.body.balances.BRL.blocked).toBe(30000)

    await postEvent({ type: 'WITHDRAWAL_CONFIRMED', accountId: a.id, amount: 30000, currency: 'BRL', idempotencyKey: 'wc1', referenceId: 'w1', description: 'conf' })
    const final = await request(app).get(`/accounts/${a.id}/balance`)
    expect(final.body.balances.BRL.available).toBe(70000)
    expect(final.body.balances.BRL.blocked).toBe(0)
  })

  it('FAILED returns funds to available', async () => {
    const c = createCompany(); const a = createAccount(c.id)
    seedBalance(a.id, 'BRL', 100000)
    await postEvent({ type: 'WITHDRAWAL_CREATED', accountId: a.id, amount: 40000, currency: 'BRL', idempotencyKey: 'wf1', description: 'wdw' })
    await postEvent({ type: 'WITHDRAWAL_FAILED', accountId: a.id, amount: 40000, currency: 'BRL', idempotencyKey: 'fail1', referenceId: 'wf1', description: 'fail' })
    const bal = await request(app).get(`/accounts/${a.id}/balance`)
    expect(bal.body.balances.BRL.available).toBe(100000)
    expect(bal.body.balances.BRL.blocked).toBe(0)
  })

  it('CONFIRMED returns 404 when referenceId not found', async () => {
    const c = createCompany(); const a = createAccount(c.id)
    const res = await postEvent({ type: 'WITHDRAWAL_CONFIRMED', accountId: a.id, amount: 1000, currency: 'BRL', idempotencyKey: 'cx', referenceId: 'missing', description: 't' })
    expect(res.status).toBe(404)
  })
})

describe('REVERSAL', () => {
  it('credits balance and returns REVERSAL ledger entry', async () => {
    const c = createCompany(); const a = createAccount(c.id)
    seedBalance(a.id, 'BRL', 50000)
    const res = await postEvent({ type: 'REVERSAL', accountId: a.id, amount: 10000, currency: 'BRL', idempotencyKey: 'rv1', originalEventId: 'hist-uuid', description: 'estorno' })
    expect(res.status).toBe(200)
    expect(res.body.balances.BRL.available).toBe(60000)
  })
})

describe('ADJUSTMENT (external)', () => {
  it('credits balance', async () => {
    const c = createCompany(); const a = createAccount(c.id)
    const res = await postEvent({ type: 'ADJUSTMENT', accountId: a.id, amount: 500, currency: 'BRL', idempotencyKey: 'adj1', adjustmentType: 'CREDIT', reason: 'fix', description: 'adj' })
    expect(res.status).toBe(200)
    expect(res.body.balances.BRL.available).toBe(500)
  })

  it('returns 422 on DEBIT exceeding balance', async () => {
    const c = createCompany(); const a = createAccount(c.id)
    const res = await postEvent({ type: 'ADJUSTMENT', accountId: a.id, amount: 1000, currency: 'BRL', idempotencyKey: 'adj2', adjustmentType: 'DEBIT', reason: 'fix', description: 'adj' })
    expect(res.status).toBe(422)
  })
})

describe('error cases', () => {
  it('returns 404 for unknown accountId', async () => {
    const res = await postEvent({ type: 'DEPOSIT_PAID', accountId: 'nope', amount: 1000, currency: 'BRL', idempotencyKey: 'e1', description: 't' })
    expect(res.status).toBe(404)
  })
  it('returns 422 for currency not in account', async () => {
    const c = createCompany(); const a = createAccount(c.id, { currencies: ['BRL'] })
    const res = await postEvent({ type: 'DEPOSIT_PAID', accountId: a.id, amount: 1000, currency: 'USD', idempotencyKey: 'e2', description: 't' })
    expect(res.status).toBe(422)
  })
  it('returns 400 for float amount', async () => {
    const c = createCompany(); const a = createAccount(c.id)
    const res = await postEvent({ type: 'DEPOSIT_PAID', accountId: a.id, amount: 1.5, currency: 'BRL', idempotencyKey: 'e3', description: 't' })
    expect(res.status).toBe(400)
  })
})
```

- [ ] **Step 5: Write transfers integration tests**

```js
// tests/integration/transfers.test.js
const request = require('supertest')
const app = require('../../src/app')
const store = require('../../src/storage/store')
const { createCompany, createAccount } = require('../helpers/factory')
const seedBalance = require('../helpers/seedBalance')

beforeEach(() => store.reset())

describe('POST /transfers', () => {
  it('debits source and credits destination', async () => {
    const c = createCompany()
    const src = createAccount(c.id)
    const dst = createAccount(c.id)
    seedBalance(src.id, 'BRL', 100000)

    const res = await request(app).post('/transfers').send({
      fromAccountId: src.id, toAccountId: dst.id,
      amount: 30000, currency: 'BRL',
      idempotencyKey: 'trf1', description: 'test'
    })
    expect(res.status).toBe(201)
    expect(res.body.transferId).toBeTruthy()

    const srcBal = await request(app).get(`/accounts/${src.id}/balance`)
    const dstBal = await request(app).get(`/accounts/${dst.id}/balance`)
    expect(srcBal.body.balances.BRL.available).toBe(70000)
    expect(dstBal.body.balances.BRL.available).toBe(30000)
  })

  it('is idempotent — second call returns 200 and no double debit', async () => {
    const c = createCompany()
    const src = createAccount(c.id); const dst = createAccount(c.id)
    seedBalance(src.id, 'BRL', 100000)

    const body = { fromAccountId: src.id, toAccountId: dst.id, amount: 10000, currency: 'BRL', idempotencyKey: 'dup', description: 'x' }
    const r1 = await request(app).post('/transfers').send(body)
    const r2 = await request(app).post('/transfers').send(body)
    expect(r1.status).toBe(201)
    expect(r2.status).toBe(200)
    expect(r1.body.transferId).toBe(r2.body.transferId)

    const srcBal = await request(app).get(`/accounts/${src.id}/balance`)
    expect(srcBal.body.balances.BRL.available).toBe(90000)
  })

  it('returns 400 for self-transfer', async () => {
    const c = createCompany(); const a = createAccount(c.id)
    const res = await request(app).post('/transfers').send({ fromAccountId: a.id, toAccountId: a.id, amount: 100, currency: 'BRL', idempotencyKey: 'self', description: 'x' })
    expect(res.status).toBe(400)
  })

  it('returns 422 for insufficient balance', async () => {
    const c = createCompany()
    const src = createAccount(c.id); const dst = createAccount(c.id)
    const res = await request(app).post('/transfers').send({ fromAccountId: src.id, toAccountId: dst.id, amount: 99999, currency: 'BRL', idempotencyKey: 'insuf', description: 'x' })
    expect(res.status).toBe(422)
  })

  it('returns 422 when currency not in source account', async () => {
    const c = createCompany()
    const src = createAccount(c.id, { currencies: ['USDT'] })
    const dst = createAccount(c.id)
    seedBalance(src.id, 'USDT', 100000)
    const res = await request(app).post('/transfers').send({ fromAccountId: src.id, toAccountId: dst.id, amount: 1000, currency: 'BRL', idempotencyKey: 'cur1', description: 'x' })
    expect(res.status).toBe(422)
  })
})
```

- [ ] **Step 6: Run full test suite**

```bash
npm test
```
Expected: all tests pass with ≥ 80% branch coverage.

- [ ] **Step 7: Commit**

```bash
git add tests/
git commit -m "test: full integration and unit test suite"
```

---

## Task 9: README

**File:** `README.md`

- [ ] **Step 1: Create README.md**

Write `README.md` with these sections (prose — not stub):

```markdown
# XGate Ledger API

## Como rodar

\`\`\`bash
npm install
npm start          # porta 3000
npm run dev        # nodemon
npm test           # jest
npm run test:coverage
\`\`\`

## Rotas implementadas

| Método | Path | Sucesso | Descrição |
|--------|------|---------|-----------|
| GET | /health | 200 | Liveness |
| POST | /companies | 201 | Criar empresa |
| GET | /companies/:id | 200 | Buscar empresa |
| POST | /accounts | 201 | Criar conta |
| GET | /accounts/:id | 200 | Buscar conta |
| GET | /accounts/:id/balance | 200 | Saldo atual |
| GET | /accounts/:id/statement | 200 | Extrato (paginado) |
| POST | /events | 200 | Processar evento financeiro |
| POST | /transfers | 201/200 | Transferência entre contas |
| POST | /accounts/:id/adjustments | 201 | Ajuste manual |

## Como os dados são armazenados

Quatro Maps em memória em `src/storage/store.js`:
- `companies`: id → Company
- `accounts`: id → Account  
- `ledger`: accountId → LedgerEntry[]
- `events`: idempotencyKey → ProcessedEvent

Dados existem apenas durante o processo. `store.reset()` limpa tudo — usado nos testes.

## Como funciona o ledger

O ledger é **append-only**: cada movimentação financeira relevante gera uma entrada com `type`, `amount`, `currency`, `balanceBefore`, `balanceAfter` (ambos referem-se ao saldo `available`), `metadata` estruturada por tipo, e `eventId` que liga à origem.

`WITHDRAWAL_CONFIRMED` não gera entrada de ledger — o `available` não muda nesse evento. O DEBIT foi registrado em `WITHDRAWAL_CREATED`. Criar uma entrada com `balanceBefore === balanceAfter` seria enganoso para auditoria.

## Cálculo de saldo — snapshot + ledger

O saldo é mantido como **snapshot** direto no objeto `account.balances`. A cada evento, o snapshot é atualizado atomicamente junto com a entrada de ledger.

Por que não recalcular do ledger em tempo real? `O(1)` vs `O(n)`. Em produção, uma conta pode ter milhões de entradas. O snapshot serve a leitura operacional; o ledger serve auditoria e rastreabilidade.

## Eventos financeiros externos

| Tipo | Efeito no saldo | Ledger |
|------|----------------|--------|
| DEPOSIT_PAID | available += amount | CREDIT |
| WITHDRAWAL_CREATED | available -= amount; blocked += amount | DEBIT |
| WITHDRAWAL_CONFIRMED | blocked -= amount | nenhum |
| WITHDRAWAL_FAILED | blocked -= amount; available += amount | CREDIT |
| REVERSAL | available += amount | REVERSAL |
| ADJUSTMENT (CREDIT) | available += amount | ADJUSTMENT |
| ADJUSTMENT (DEBIT) | available -= amount | ADJUSTMENT |

**Idempotência**: antes de processar, verifica `store.events.has(idempotencyKey)`. Se existir, retorna o resultado cacheado sem reprocessar. Protege contra retries e duplicatas.

**Eventos fora de ordem**: tratamento stateless. `WITHDRAWAL_CONFIRMED` antes de `WITHDRAWAL_CREATED` → `blocked` está em 0 → rejeita com 422. Em produção, filas com ordering por `accountId` eliminariam esse problema na camada de infraestrutura.

## Transferência entre contas

1. Validações upfront (ambas as contas ativas, saldo suficiente, moeda suportada por ambas)
2. Debita conta A
3. Credita conta B (em bloco try/catch)
4. Se o crédito falhar: rollback manual — restaura `available` de A, remove última entrada do ledger de A
5. Resultado salvo em `store.events` com chave `trf:{idempotencyKey}` para idempotência

O rollback é seguro porque Node.js é single-threaded — não há mutação concorrente entre o débito e o crédito.

## Ajuste manual

`POST /accounts/:id/adjustments` destina-se a operadores (não sistemas externos). Diferenciado do evento externo ADJUSTMENT por `metadata.source: 'manual'` na entrada de ledger, e por não gerar um `ProcessedEvent` (não há idempotência por chave — o controle fica na UI de operações).

`reason` é obrigatório para garantir rastreabilidade: cada ajuste tem justificativa registrada no ledger.

## Decisões para evitar inconsistências

- **Nunca float**: todos os valores são inteiros. BRL/USD em centavos, USDT/USDC com 6 casas decimais como inteiro.
- **Idempotência por chave**: eventos e transferências são idempotentes. Retries nunca processam duas vezes.
- **Política de moeda estrita**: operações em moedas não declaradas na conta são rejeitadas com 422.
- **Atomicidade síncrona**: snapshot e ledger são atualizados na mesma chamada síncrona. Node.js single-thread garante ausência de race conditions em memória.
- **Ledger append-only**: entradas nunca são deletadas ou editadas. `eventId` liga a entrada ao evento de origem.

## O que mudaria em produção

- **Banco de dados**: PostgreSQL com row-level locking (`SELECT FOR UPDATE`) para garantir atomicidade nas transferências sem race conditions reais.
- **Idempotência**: Redis com TTL (ex: 24h) para armazenar chaves processadas.
- **Eventos externos**: Kafka/SQS com particionamento por `accountId` — garante ordering por conta e elimina o problema de eventos fora de ordem.
- **Locks distribuídos**: Redis Redlock para transferências que envolvem contas em múltiplas instâncias do serviço.
- **Autenticação/autorização**: JWT + RBAC (separação entre sistema externo, cliente, operador).
- **Observabilidade**: structured logging (pino/winston), métricas (Prometheus), tracing distribuído (OpenTelemetry).
- **Event sourcing**: considerar armazenar apenas eventos e reconstruir o estado — elimina o problema de divergência entre snapshot e ledger.
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: complete README with all required sections"
```

---

## Task 10: Postman Collection

**File:** `docs/xgate-ledger.postman_collection.json`

- [ ] **Step 1: Create Postman collection JSON**

```json
{
  "info": {
    "name": "XGate Ledger API",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "variable": [
    { "key": "baseUrl", "value": "http://localhost:3000" },
    { "key": "companyId", "value": "" },
    { "key": "accountId", "value": "" },
    { "key": "accountId2", "value": "" }
  ],
  "item": [
    {
      "name": "Health",
      "request": { "method": "GET", "url": "{{baseUrl}}/health" }
    },
    {
      "name": "Create Company",
      "event": [{ "listen": "test", "script": { "exec": ["pm.collectionVariables.set('companyId', pm.response.json().id)"] } }],
      "request": {
        "method": "POST",
        "header": [{ "key": "Content-Type", "value": "application/json" }],
        "url": "{{baseUrl}}/companies",
        "body": { "mode": "raw", "raw": "{\"name\": \"Acme Corp\", \"document\": \"12.345.678/0001-00\"}" }
      }
    },
    {
      "name": "Create Account",
      "event": [{ "listen": "test", "script": { "exec": ["pm.collectionVariables.set('accountId', pm.response.json().id)"] } }],
      "request": {
        "method": "POST",
        "header": [{ "key": "Content-Type", "value": "application/json" }],
        "url": "{{baseUrl}}/accounts",
        "body": { "mode": "raw", "raw": "{\"companyId\": \"{{companyId}}\", \"name\": \"Conta Principal\", \"currencies\": [\"BRL\", \"USDT\"]}" }
      }
    },
    {
      "name": "Create Account 2",
      "event": [{ "listen": "test", "script": { "exec": ["pm.collectionVariables.set('accountId2', pm.response.json().id)"] } }],
      "request": {
        "method": "POST",
        "header": [{ "key": "Content-Type", "value": "application/json" }],
        "url": "{{baseUrl}}/accounts",
        "body": { "mode": "raw", "raw": "{\"companyId\": \"{{companyId}}\", \"name\": \"Conta Secundária\", \"currencies\": [\"BRL\"]}" }
      }
    },
    {
      "name": "Deposit",
      "request": {
        "method": "POST",
        "header": [{ "key": "Content-Type", "value": "application/json" }],
        "url": "{{baseUrl}}/events",
        "body": { "mode": "raw", "raw": "{\"type\": \"DEPOSIT_PAID\", \"accountId\": \"{{accountId}}\", \"amount\": 100000, \"currency\": \"BRL\", \"idempotencyKey\": \"dep_001\", \"description\": \"Depósito via Pix\"}" }
      }
    },
    {
      "name": "Get Balance",
      "request": { "method": "GET", "url": "{{baseUrl}}/accounts/{{accountId}}/balance" }
    },
    {
      "name": "Get Statement",
      "request": { "method": "GET", "url": "{{baseUrl}}/accounts/{{accountId}}/statement?currency=BRL&limit=10&offset=0" }
    },
    {
      "name": "Withdrawal Created",
      "request": {
        "method": "POST",
        "header": [{ "key": "Content-Type", "value": "application/json" }],
        "url": "{{baseUrl}}/events",
        "body": { "mode": "raw", "raw": "{\"type\": \"WITHDRAWAL_CREATED\", \"accountId\": \"{{accountId}}\", \"amount\": 20000, \"currency\": \"BRL\", \"idempotencyKey\": \"wdw_001\", \"description\": \"Saque\"}" }
      }
    },
    {
      "name": "Withdrawal Confirmed",
      "request": {
        "method": "POST",
        "header": [{ "key": "Content-Type", "value": "application/json" }],
        "url": "{{baseUrl}}/events",
        "body": { "mode": "raw", "raw": "{\"type\": \"WITHDRAWAL_CONFIRMED\", \"accountId\": \"{{accountId}}\", \"amount\": 20000, \"currency\": \"BRL\", \"idempotencyKey\": \"conf_001\", \"referenceId\": \"wdw_001\", \"description\": \"Saque confirmado\"}" }
      }
    },
    {
      "name": "Transfer",
      "request": {
        "method": "POST",
        "header": [{ "key": "Content-Type", "value": "application/json" }],
        "url": "{{baseUrl}}/transfers",
        "body": { "mode": "raw", "raw": "{\"fromAccountId\": \"{{accountId}}\", \"toAccountId\": \"{{accountId2}}\", \"amount\": 10000, \"currency\": \"BRL\", \"idempotencyKey\": \"trf_001\", \"description\": \"Transferência\"}" }
      }
    },
    {
      "name": "Manual Adjustment",
      "request": {
        "method": "POST",
        "header": [{ "key": "Content-Type", "value": "application/json" }],
        "url": "{{baseUrl}}/accounts/{{accountId}}/adjustments",
        "body": { "mode": "raw", "raw": "{\"amount\": 1000, \"currency\": \"BRL\", \"type\": \"CREDIT\", \"reason\": \"Correção operacional\"}" }
      }
    }
  ]
}
```

- [ ] **Step 2: Commit**

```bash
git add docs/xgate-ledger.postman_collection.json
git commit -m "docs: postman collection with chained requests"
```

---

## Task 11: Final Verification

- [ ] **Step 1: Run full test suite with coverage**

```bash
npm run test:coverage
```

Expected output includes:
```
Test Suites: X passed
Tests:       X passed
Branch coverage: ≥ 80%
```

- [ ] **Step 2: Smoke test the running server**

```bash
npm start
```

In another terminal:
```bash
curl -s http://localhost:3000/health
```
Expected: `{"status":"ok","uptime":...}`

- [ ] **Step 3: Final commit**

```bash
git add .
git commit -m "chore: final verification pass"
```
