const { v4: uuidv4 } = require('uuid')
const store = require('../storage/store')
const AppError = require('../errors/AppError')
const { requireString, requirePositiveInt, requireOneOf } = require('../utils/validate')
const ledgerService = require('./ledger.service')
const externalProvider = require('../providers/external.fake')

const VALID_TYPES = ['DEPOSIT_PAID', 'WITHDRAWAL_CREATED', 'WITHDRAWAL_CONFIRMED', 'WITHDRAWAL_FAILED', 'CONVERSION', 'REVERSAL', 'ADJUSTMENT']

// referenceId is the idempotencyKey of the original WITHDRAWAL_CREATED.
// Account, currency and amount must match it, otherwise a confirm/fail could
// move blocked balance against the wrong withdrawal.
function resolveWithdrawalReference(referenceId, { accountId, amount, currency }) {
  requireString(referenceId, 'referenceId')
  const refEvent = store.events.get(referenceId)
  if (!refEvent) throw new AppError('Referenced event not found', 404)
  if (refEvent.type !== 'WITHDRAWAL_CREATED') throw new AppError('referenceId must point to a WITHDRAWAL_CREATED event', 400)
  if (refEvent.accountId !== accountId) throw new AppError('referenceId belongs to a different account', 422)
  if (refEvent.currency !== currency) throw new AppError('referenceId currency does not match', 422)
  if (refEvent.amount !== amount) throw new AppError('amount does not match the referenced withdrawal', 422)
  return refEvent
}

function processEvent(data) {
  const { type, accountId, amount, currency, toCurrency, idempotencyKey, description, referenceId, originalEventId, adjustmentType, reason } = data

  // check idempotency before validating: a processed retry must replay even if
  // the account state changed since it was first handled
  const cached = store.events.get(idempotencyKey)
  if (cached) return cached.result

  requireOneOf(type, VALID_TYPES, 'type')
  requireString(accountId, 'accountId')
  requirePositiveInt(amount, 'amount')
  requireString(currency, 'currency')
  requireString(idempotencyKey, 'idempotencyKey')
  requireString(description, 'description')

  const account = store.accounts.get(accountId)
  if (!account) throw new AppError('Account not found', 404)
  if (account.status !== 'active') throw new AppError('Account is not active', 422)
  if (!account.currencies.includes(currency)) throw new AppError(`Currency ${currency} is not supported by this account`, 422)

  const ledgerEntries = []
  let conversion = null

  if (type === 'DEPOSIT_PAID') {
    const balanceBefore = account.balances[currency].available
    account.balances[currency].available += amount
    ledgerEntries.push(ledgerService.appendEntry({
      accountId, type: 'CREDIT', amount, currency,
      balanceBefore, balanceAfter: account.balances[currency].available,
      description, eventId: null, metadata: { source: 'external' },
    }))
    try { externalProvider.simulateDeposit({ accountId, amount, currency }) } catch (_) {}
  }

  else if (type === 'WITHDRAWAL_CREATED') {
    if (account.balances[currency].available < amount) throw new AppError('Insufficient available balance', 422)
    const balanceBefore = account.balances[currency].available
    account.balances[currency].available -= amount
    account.balances[currency].blocked += amount
    ledgerEntries.push(ledgerService.appendEntry({
      accountId, type: 'DEBIT', amount, currency,
      balanceBefore, balanceAfter: account.balances[currency].available,
      description, eventId: null, metadata: { source: 'external' },
    }))
    try { externalProvider.simulateWithdrawal({ accountId, amount, currency }) } catch (_) {}
  }

  else if (type === 'WITHDRAWAL_CONFIRMED') {
    resolveWithdrawalReference(referenceId, { accountId, amount, currency })
    if (account.balances[currency].blocked < amount) throw new AppError('Insufficient blocked balance', 422)
    account.balances[currency].blocked -= amount
    // no ledger entry: available did not move, the DEBIT was already booked on create
  }

  else if (type === 'WITHDRAWAL_FAILED') {
    resolveWithdrawalReference(referenceId, { accountId, amount, currency })
    if (account.balances[currency].blocked < amount) throw new AppError('Insufficient blocked balance', 422)
    const balanceBefore = account.balances[currency].available
    account.balances[currency].blocked -= amount
    account.balances[currency].available += amount
    ledgerEntries.push(ledgerService.appendEntry({
      accountId, type: 'CREDIT', amount, currency,
      balanceBefore, balanceAfter: account.balances[currency].available,
      description, eventId: null, metadata: { source: 'external', referenceId },
    }))
  }

  else if (type === 'CONVERSION') {
    requireString(toCurrency, 'toCurrency')
    if (toCurrency === currency) throw new AppError('toCurrency must differ from source currency', 400)
    if (!account.currencies.includes(toCurrency)) throw new AppError(`Currency ${toCurrency} is not supported by this account`, 422)
    if (account.balances[currency].available < amount) throw new AppError('Insufficient available balance', 422)

    // the provider owns the FX rate, so this call is not fire-and-forget: we need
    // its result. Called before mutating, so a provider failure leaves state clean.
    const quote = externalProvider.simulateConversion({ fromCurrency: currency, toCurrency, amount })
    if (quote.toAmount <= 0) throw new AppError('Conversion amount is too small for the current rate', 422)

    const fromBefore = account.balances[currency].available
    account.balances[currency].available -= amount
    ledgerEntries.push(ledgerService.appendEntry({
      accountId, type: 'DEBIT', amount, currency,
      balanceBefore: fromBefore, balanceAfter: account.balances[currency].available,
      description, eventId: null,
      metadata: { source: 'external', conversion: { toCurrency, toAmount: quote.toAmount, rate: quote.rate } },
    }))

    const toBefore = account.balances[toCurrency].available
    account.balances[toCurrency].available += quote.toAmount
    ledgerEntries.push(ledgerService.appendEntry({
      accountId, type: 'CREDIT', amount: quote.toAmount, currency: toCurrency,
      balanceBefore: toBefore, balanceAfter: account.balances[toCurrency].available,
      description, eventId: null,
      metadata: { source: 'external', conversion: { fromCurrency: currency, fromAmount: amount, rate: quote.rate } },
    }))

    conversion = { fromCurrency: currency, fromAmount: amount, toCurrency, toAmount: quote.toAmount, rate: quote.rate }
  }

  else if (type === 'REVERSAL') {
    requireString(originalEventId, 'originalEventId')
    const balanceBefore = account.balances[currency].available
    account.balances[currency].available += amount
    ledgerEntries.push(ledgerService.appendEntry({
      accountId, type: 'REVERSAL', amount, currency,
      balanceBefore, balanceAfter: account.balances[currency].available,
      description, eventId: null, metadata: { source: 'external', originalEventId },
    }))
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
    ledgerEntries.push(ledgerService.appendEntry({
      accountId, type: 'ADJUSTMENT', amount, currency,
      balanceBefore, balanceAfter: account.balances[currency].available,
      description, eventId: null, metadata: { source: 'external', reason },
    }))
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

  ledgerEntries.forEach(entry => { entry.eventId = event.id })

  const result = {
    eventId: event.id,
    idempotencyKey,
    status: 'processed',
    ledgerEntryId: ledgerEntries.length ? ledgerEntries[0].id : null,
    // snapshot the balances so a later event can't mutate this cached replay
    balances: structuredClone(account.balances),
  }
  if (conversion) result.conversion = conversion

  event.result = result
  store.events.set(idempotencyKey, event)
  return result
}

module.exports = { processEvent }
