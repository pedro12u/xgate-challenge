const store = {
  companies: new Map(),
  accounts:  new Map(),
  ledger:    new Map(),
  events:    new Map(),
}

store.reset = function () {
  this.companies.clear()
  this.accounts.clear()
  this.ledger.clear()
  this.events.clear()
}

module.exports = store
