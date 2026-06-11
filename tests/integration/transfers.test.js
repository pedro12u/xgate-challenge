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
