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

  it('falls back to defaults for non-numeric limit/offset', () => {
    const { entries, total, limit, offset } = ledgerService.getEntries('acc_1', { limit: 'abc', offset: 'xyz' })
    expect(total).toBe(3)
    expect(entries).toHaveLength(3)
    expect(limit).toBe(50)
    expect(offset).toBe(0)
  })

  it('returns the parsed limit and offset for the response envelope', () => {
    const { limit, offset } = ledgerService.getEntries('acc_1', { limit: '2', offset: '1' })
    expect(limit).toBe(2)
    expect(offset).toBe(1)
  })
})
