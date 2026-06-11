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
