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
