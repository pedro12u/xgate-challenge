const router = require('express').Router()
const controller = require('../controllers/transfer.controller')

router.post('/', controller.create)

module.exports = router
