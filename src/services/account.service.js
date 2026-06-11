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
