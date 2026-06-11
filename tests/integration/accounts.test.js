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
