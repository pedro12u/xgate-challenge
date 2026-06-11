const AppError = require('../errors/AppError')

function errorMiddleware(err, req, res, next) {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body', statusCode: 400 })
  }
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({ error: err.message, statusCode: err.statusCode })
  }
  console.error(err)
  return res.status(500).json({ error: 'Internal server error', statusCode: 500 })
}

module.exports = errorMiddleware
