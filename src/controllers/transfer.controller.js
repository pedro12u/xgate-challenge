const transferService = require('../services/transfer.service')

function create(req, res, next) {
  try {
    const { result, statusCode } = transferService.transfer(req.body)
    res.status(statusCode).json(result)
  } catch (err) { next(err) }
}

module.exports = { create }
