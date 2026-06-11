const accountService = require('../services/account.service')

function create(req, res, next) {
  try { res.status(201).json(accountService.createAccount(req.body)) }
  catch (err) { next(err) }
}

function getById(req, res, next) {
  try { res.json(accountService.getAccount(req.params.id)) }
  catch (err) { next(err) }
}

function getBalance(req, res, next) {
  try { res.json(accountService.getBalance(req.params.id)) }
  catch (err) { next(err) }
}

function getStatement(req, res, next) {
  try { res.json(accountService.getStatement(req.params.id, req.query)) }
  catch (err) { next(err) }
}

function createAdjustment(req, res, next) {
  try { res.status(201).json(accountService.createAdjustment(req.params.id, req.body)) }
  catch (err) { next(err) }
}

module.exports = { create, getById, getBalance, getStatement, createAdjustment }
