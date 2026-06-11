const express = require('express')
const errorMiddleware = require('./middleware/error.middleware')

const companyRoutes = require('./routes/company.routes')
const accountRoutes = require('./routes/account.routes')
const eventRoutes = require('./routes/event.routes')
const transferRoutes = require('./routes/transfer.routes')

const app = express()
app.use(express.json())

app.get('/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() })
})

app.use('/companies', companyRoutes)
app.use('/accounts', accountRoutes)
app.use('/events', eventRoutes)
app.use('/transfers', transferRoutes)

app.use((req, res) => res.status(404).json({ error: 'Not found', statusCode: 404 }))
app.use(errorMiddleware)

module.exports = app
