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
  simulateConversion: jest.fn(({ amount }) => ({ toAmount: Math.floor(amount * 0.19), rate: 0.19 })),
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

  it('cached result preserves balances at processing time, not a live reference', () => {
    makeAccount()
    const first = eventService.processEvent(baseEvent({ idempotencyKey: 'snap1', amount: 10000 }))
    expect(first.balances.BRL.available).toBe(110000)

    // a later event mutates the account balance
    eventService.processEvent(baseEvent({ idempotencyKey: 'snap2', amount: 50000 }))

    // replaying the first key must return the balance as it was at processing time
    const replay = eventService.processEvent(baseEvent({ idempotencyKey: 'snap1' }))
    expect(replay.balances.BRL.available).toBe(110000)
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

  it('throws 422 when referenced withdrawal belongs to a different account', () => {
    makeAccount('acc_2', { balances: { BRL: { available: 0, blocked: 50000 } } })
    expect(() => eventService.processEvent(baseEvent({
      type: 'WITHDRAWAL_CONFIRMED', accountId: 'acc_2', idempotencyKey: 'conf4', referenceId: 'wc1',
    }))).toThrow(new AppError('referenceId belongs to a different account', 422))
  })

  it('throws 422 when amount differs from the referenced withdrawal', () => {
    expect(() => eventService.processEvent(baseEvent({
      type: 'WITHDRAWAL_CONFIRMED', idempotencyKey: 'conf5', referenceId: 'wc1', amount: 5000,
    }))).toThrow(new AppError('amount does not match the referenced withdrawal', 422))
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

// --- CONVERSION ---
describe('CONVERSION', () => {
  const externalProvider = require('../../src/providers/external.fake')

  function makeMultiCurrencyAccount() {
    return makeAccount('acc_1', {
      currencies: ['BRL', 'USD'],
      balances: { BRL: { available: 100000, blocked: 0 }, USD: { available: 0, blocked: 0 } },
    })
  }

  it('debits source and credits destination at the provider rate', () => {
    const acc = makeMultiCurrencyAccount()
    eventService.processEvent(baseEvent({ type: 'CONVERSION', idempotencyKey: 'cv1', amount: 100000, currency: 'BRL', toCurrency: 'USD' }))
    expect(acc.balances.BRL.available).toBe(0)
    expect(acc.balances.USD.available).toBe(19000) // floor(100000 * 0.19)
  })

  it('generates a DEBIT on source and a CREDIT on destination', () => {
    makeMultiCurrencyAccount()
    eventService.processEvent(baseEvent({ type: 'CONVERSION', idempotencyKey: 'cv1', amount: 100000, currency: 'BRL', toCurrency: 'USD' }))
    const entries = store.ledger.get('acc_1')
    expect(entries).toHaveLength(2)
    expect(entries[0]).toMatchObject({ type: 'DEBIT', currency: 'BRL', amount: 100000 })
    expect(entries[1]).toMatchObject({ type: 'CREDIT', currency: 'USD', amount: 19000 })
    expect(entries[0].eventId).toBe(entries[1].eventId) // both linked to the same event
  })

  it('returns a conversion summary with the rate', () => {
    makeMultiCurrencyAccount()
    const result = eventService.processEvent(baseEvent({ type: 'CONVERSION', idempotencyKey: 'cv1', amount: 100000, currency: 'BRL', toCurrency: 'USD' }))
    expect(result.conversion).toEqual({ fromCurrency: 'BRL', fromAmount: 100000, toCurrency: 'USD', toAmount: 19000, rate: 0.19 })
  })

  it('throws 400 when toCurrency is missing', () => {
    makeMultiCurrencyAccount()
    expect(() => eventService.processEvent(baseEvent({ type: 'CONVERSION', idempotencyKey: 'cv1', currency: 'BRL' }))).toThrow(AppError)
  })

  it('throws 400 when toCurrency equals source currency', () => {
    makeMultiCurrencyAccount()
    expect(() => eventService.processEvent(baseEvent({ type: 'CONVERSION', idempotencyKey: 'cv1', currency: 'BRL', toCurrency: 'BRL' })))
      .toThrow(new AppError('toCurrency must differ from source currency', 400))
  })

  it('throws 422 when destination currency is not supported by the account', () => {
    makeMultiCurrencyAccount()
    expect(() => eventService.processEvent(baseEvent({ type: 'CONVERSION', idempotencyKey: 'cv1', currency: 'BRL', toCurrency: 'USDT' })))
      .toThrow(new AppError('Currency USDT is not supported by this account', 422))
  })

  it('throws 422 on insufficient source balance', () => {
    makeMultiCurrencyAccount()
    expect(() => eventService.processEvent(baseEvent({ type: 'CONVERSION', idempotencyKey: 'cv1', amount: 999999, currency: 'BRL', toCurrency: 'USD' })))
      .toThrow(new AppError('Insufficient available balance', 422))
  })

  it('throws 422 when the converted amount rounds down to zero', () => {
    makeMultiCurrencyAccount()
    externalProvider.simulateConversion.mockReturnValueOnce({ toAmount: 0, rate: 0.19 })
    expect(() => eventService.processEvent(baseEvent({ type: 'CONVERSION', idempotencyKey: 'cv1', amount: 1, currency: 'BRL', toCurrency: 'USD' })))
      .toThrow(new AppError('Conversion amount is too small for the current rate', 422))
  })

  it('is idempotent on replay', () => {
    const acc = makeMultiCurrencyAccount()
    eventService.processEvent(baseEvent({ type: 'CONVERSION', idempotencyKey: 'dup', amount: 100000, currency: 'BRL', toCurrency: 'USD' }))
    eventService.processEvent(baseEvent({ type: 'CONVERSION', idempotencyKey: 'dup', amount: 100000, currency: 'BRL', toCurrency: 'USD' }))
    expect(acc.balances.BRL.available).toBe(0)
    expect(acc.balances.USD.available).toBe(19000)
    expect(store.ledger.get('acc_1')).toHaveLength(2)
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
