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

// non-numeric input falls back to the default instead of producing NaN,
// which would silently slice an empty page
function toInt(value, fallback) {
  const n = Number.parseInt(value, 10)
  return Number.isNaN(n) ? fallback : n
}

function getEntries(accountId, { currency, from, to, limit, offset } = {}) {
  const all = store.ledger.get(accountId) || []

  let filtered = all
  if (currency) filtered = filtered.filter(e => e.currency === currency)
  if (from)     filtered = filtered.filter(e => new Date(e.createdAt) >= new Date(from))
  if (to)       filtered = filtered.filter(e => new Date(e.createdAt) <= new Date(to))

  const total = filtered.length
  const parsedLimit  = Math.min(Math.max(toInt(limit ?? 50, 50), 1), 200)
  const parsedOffset = Math.max(toInt(offset ?? 0, 0), 0)

  const entries = filtered.slice(parsedOffset, parsedOffset + parsedLimit)
  return { entries, total, limit: parsedLimit, offset: parsedOffset }
}

module.exports = { appendEntry, getEntries }
