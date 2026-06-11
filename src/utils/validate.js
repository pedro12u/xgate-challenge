const AppError = require('../errors/AppError')

function requireString(val, name) {
  if (typeof val !== 'string' || !val.trim()) {
    throw new AppError(`${name} is required and must be a non-empty string`, 400)
  }
}

function requirePositiveInt(val, name) {
  if (!Number.isInteger(val) || val <= 0) {
    throw new AppError(`${name} must be a positive integer`, 400)
  }
}

function requireOneOf(val, options, name) {
  if (!options.includes(val)) {
    throw new AppError(`${name} must be one of: ${options.join(', ')}`, 400)
  }
}

function requireCurrencies(val, name) {
  if (!Array.isArray(val) || val.length === 0) {
    throw new AppError(`${name} must be a non-empty array`, 400)
  }
  val.forEach((c, i) => {
    if (typeof c !== 'string' || !c.trim()) {
      throw new AppError(`${name}[${i}] must be a non-empty string`, 400)
    }
  })
}

module.exports = { requireString, requirePositiveInt, requireOneOf, requireCurrencies }
