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

describe('CONVERSION', () => {
  it('converts between two currencies on the same account', async () => {
    const c = createCompany()
    const a = createAccount(c.id, { currencies: ['BRL', 'USD'] })
    seedBalance(a.id, 'BRL', 100000)

    const res = await postEvent({ type: 'CONVERSION', accountId: a.id, amount: 100000, currency: 'BRL', toCurrency: 'USD', idempotencyKey: 'cv1', description: 'cambio' })
    expect(res.status).toBe(200)
    expect(res.body.conversion.toCurrency).toBe('USD')
    expect(res.body.balances.BRL.available).toBe(0)
    expect(res.body.balances.USD.available).toBe(res.body.conversion.toAmount)

    const statement = await request(app).get(`/accounts/${a.id}/statement`)
    expect(statement.body.total).toBe(2) // one DEBIT (BRL) + one CREDIT (USD)
  })

  it('returns 422 when destination currency is not on the account', async () => {
    const c = createCompany()
    const a = createAccount(c.id, { currencies: ['BRL'] })
    seedBalance(a.id, 'BRL', 100000)
    const res = await postEvent({ type: 'CONVERSION', accountId: a.id, amount: 1000, currency: 'BRL', toCurrency: 'USD', idempotencyKey: 'cv2', description: 'cambio' })
    expect(res.status).toBe(422)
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
