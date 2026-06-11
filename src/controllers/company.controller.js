const companyService = require('../services/company.service')

function create(req, res, next) {
  try {
    const company = companyService.createCompany(req.body)
    res.status(201).json(company)
  } catch (err) { next(err) }
}

function getById(req, res, next) {
  try {
    const company = companyService.getCompany(req.params.id)
    res.json(company)
  } catch (err) { next(err) }
}

module.exports = { create, getById }
