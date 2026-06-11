const eventService = require('../services/event.service')

function process(req, res, next) {
  try { res.status(200).json(eventService.processEvent(req.body)) }
  catch (err) { next(err) }
}

module.exports = { process }
