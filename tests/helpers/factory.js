const companyService = require('../../src/services/company.service')
const accountService = require('../../src/services/account.service')

let docCounter = 0

function createCompany(overrides = {}) {
  docCounter++
  return companyService.createCompany({
    name: 'Test Company',
    document: `DOC-${docCounter}`,
    ...overrides,
  })
}

function createAccount(companyId, overrides = {}) {
  return accountService.createAccount({
    companyId,
    name: 'Test Account',
    currencies: ['BRL'],
    ...overrides,
  })
}

module.exports = { createCompany, createAccount }
