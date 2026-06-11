const { v4: uuidv4 } = require('uuid')
const store = require('../storage/store')
const AppError = require('../errors/AppError')
const { requireString } = require('../utils/validate')
const externalProvider = require('../providers/external.fake')

function createCompany({ name, document }) {
  requireString(name, 'name')
  requireString(document, 'document')

  for (const c of store.companies.values()) {
    if (c.document === document.trim()) {
      throw new AppError('A company with this document already exists', 409)
    }
  }

  let externalAccount = null
  try {
    externalAccount = externalProvider.createGlobalAccount(uuidv4())
  } catch (_) {}

  const company = {
    id: uuidv4(),
    name: name.trim(),
    document: document.trim(),
    status: 'active',
    externalAccount,
    createdAt: new Date().toISOString(),
  }
  store.companies.set(company.id, company)
  return company
}

function getCompany(id) {
  const company = store.companies.get(id)
  if (!company) throw new AppError('Company not found', 404)
  return company
}

module.exports = { createCompany, getCompany }
