const router = require('express').Router()
const c = require('../controllers/account.controller')

router.post('/', c.create)
router.get('/:id/balance', c.getBalance)
router.get('/:id/statement', c.getStatement)
router.post('/:id/adjustments', c.createAdjustment)
router.get('/:id', c.getById)

module.exports = router
