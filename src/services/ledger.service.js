const { v4: uuidv4 } = require('uuid')
const store = require('../storage/store')

function appendEntry({ accountId, type, amount, currency, balanceBefore, balanceAfter, description, eventId = null, metadata = {} }) {
  const entry = {
    id: uuidv4(),
    accountId,
    type,
    amount,
    currency,
    balanceBefore,
    balanceAfter,
    eventId,
    description,
    metadata,
    createdAt: new Date().toISOString(),
  }
  store.ledger.get(accountId).push(entry)
  return entry
}

function getEntries(accountId, { currency, from, to, limit, offset } = {}) {
  const all = store.ledger.get(accountId) || []

  let filtered = all
  if (currency) filtered = filtered.filter(e => e.currency === currency)
  if (from)     filtered = filtered.filter(e => new Date(e.createdAt) >= new Date(from))
  if (to)       filtered = filtered.filter(e => new Date(e.createdAt) <= new Date(to))

  const total = filtered.length
  const parsedLimit  = Math.min(Number.isInteger(limit)  ? limit  : parseInt(limit  ?? '50', 10), 200)
  const parsedOffset = Math.max(Number.isInteger(offset) ? offset : parseInt(offset ?? '0',  10), 0)

  const entries = filtered.slice(parsedOffset, parsedOffset + parsedLimit)
  return { entries, total }
}

module.exports = { appendEntry, getEntries }
