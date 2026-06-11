jest.mock('../../src/storage/store', () => ({
  companies: new Map(),
  accounts: new Map(),
  ledger: new Map(),
  events: new Map(),
}))

jest.mock('../../src/providers/external.fake', () => ({
  createGlobalAccount: jest.fn().mockReturnValue({
    externalId: 'ext_1', provider: 'fake-global-bank', status: 'active',
  }),
}))

const store = require('../../src/storage/store')
const companyService = require('../../src/services/company.service')
const AppError = require('../../src/errors/AppError')

beforeEach(() => { store.companies.clear() })

describe('createCompany', () => {
  it('creates and stores a company', () => {
    const c = companyService.createCompany({ name: 'Acme', document: '00.000.000/0001-00' })
    expect(c.id).toBeTruthy()
    expect(c.name).toBe('Acme')
    expect(c.document).toBe('00.000.000/0001-00')
    expect(c.status).toBe('active')
    expect(c.externalAccount).toBeTruthy()
    expect(store.companies.has(c.id)).toBe(true)
  })

  it('throws 400 when name is missing', () => {
    expect(() => companyService.createCompany({ document: '00.000.000/0001-00' }))
      .toThrow(new AppError('name is required and must be a non-empty string', 400))
  })

  it('throws 400 when document is missing', () => {
    expect(() => companyService.createCompany({ name: 'Acme' }))
      .toThrow(new AppError('document is required and must be a non-empty string', 400))
  })

  it('throws 409 when document already exists', () => {
    companyService.createCompany({ name: 'Acme', document: 'DUP' })
    expect(() => companyService.createCompany({ name: 'Acme 2', document: 'DUP' }))
      .toThrow(new AppError('A company with this document already exists', 409))
  })

  it('sets externalAccount to null when provider throws', () => {
    const externalProvider = require('../../src/providers/external.fake')
    externalProvider.createGlobalAccount.mockImplementationOnce(() => { throw new Error('fail') })
    const c = companyService.createCompany({ name: 'Safe', document: 'SAFE-1' })
    expect(c.externalAccount).toBeNull()
  })
})

describe('getCompany', () => {
  it('returns company by id', () => {
    const c = companyService.createCompany({ name: 'Acme', document: 'DOC-1' })
    expect(companyService.getCompany(c.id)).toEqual(c)
  })

  it('throws 404 when not found', () => {
    expect(() => companyService.getCompany('nope')).toThrow(new AppError('Company not found', 404))
  })
})
