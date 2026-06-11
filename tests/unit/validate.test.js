// tests/unit/validate.test.js
const { requireString, requirePositiveInt, requireOneOf, requireCurrencies } = require('../../src/utils/validate')
const AppError = require('../../src/errors/AppError')

describe('requireString', () => {
  it('throws 400 for undefined', () => {
    expect(() => requireString(undefined, 'name')).toThrow(AppError)
  })
  it('throws 400 for empty string', () => {
    expect(() => requireString('  ', 'name')).toThrow(AppError)
  })
  it('passes for non-empty string', () => {
    expect(() => requireString('hello', 'name')).not.toThrow()
  })
})

describe('requirePositiveInt', () => {
  it('throws for float', () => {
    expect(() => requirePositiveInt(1.5, 'amount')).toThrow(AppError)
  })
  it('throws for zero', () => {
    expect(() => requirePositiveInt(0, 'amount')).toThrow(AppError)
  })
  it('throws for negative', () => {
    expect(() => requirePositiveInt(-1, 'amount')).toThrow(AppError)
  })
  it('passes for positive integer', () => {
    expect(() => requirePositiveInt(100, 'amount')).not.toThrow()
  })
})

describe('requireOneOf', () => {
  it('throws for unknown value', () => {
    expect(() => requireOneOf('X', ['A', 'B'], 'type')).toThrow(AppError)
  })
  it('passes for known value', () => {
    expect(() => requireOneOf('A', ['A', 'B'], 'type')).not.toThrow()
  })
})

describe('requireCurrencies', () => {
  it('throws for empty array', () => {
    expect(() => requireCurrencies([], 'currencies')).toThrow(AppError)
  })
  it('throws for non-array', () => {
    expect(() => requireCurrencies('BRL', 'currencies')).toThrow(AppError)
  })
  it('throws for array with empty string', () => {
    expect(() => requireCurrencies(['BRL', ''], 'currencies')).toThrow(AppError)
  })
  it('passes for valid array', () => {
    expect(() => requireCurrencies(['BRL', 'USDT'], 'currencies')).not.toThrow()
  })
})
