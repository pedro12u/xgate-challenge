const store = require('../../src/storage/store')

function seedBalance(accountId, currency, available, blocked = 0) {
  const account = store.accounts.get(accountId)
  if (!account.balances[currency]) {
    account.balances[currency] = { available: 0, blocked: 0 }
  }
  account.balances[currency].available = available
  account.balances[currency].blocked = blocked
}

module.exports = seedBalance
