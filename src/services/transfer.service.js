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
  requireString(fromAccountId, 'fromAccountId')
  requireString(toAccountId, 'toAccountId')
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
