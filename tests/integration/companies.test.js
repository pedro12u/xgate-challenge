// tests/integration/companies.test.js
const request = require('supertest')
const app = require('../../src/app')
const store = require('../../src/storage/store')

beforeEach(() => store.reset())

describe('POST /companies', () => {
  it('returns 201 with company object', async () => {
    const res = await request(app).post('/companies').send({ name: 'Acme', document: '11.111.111/0001-11' })
    expect(res.status).toBe(201)
    expect(res.body.id).toBeTruthy()
    expect(res.body.status).toBe('active')
    expect(res.body.document).toBe('11.111.111/0001-11')
  })

  it('returns 400 when name missing', async () => {
    const res = await request(app).post('/companies').send({ document: 'DOC' })
    expect(res.status).toBe(400)
    expect(res.body.error).toBeTruthy()
  })

  it('returns 409 on duplicate document', async () => {
    await request(app).post('/companies').send({ name: 'A', document: 'DUP' })
    const res = await request(app).post('/companies').send({ name: 'B', document: 'DUP' })
    expect(res.status).toBe(409)
  })
})

describe('GET /companies/:id', () => {
  it('returns company by id', async () => {
    const created = await request(app).post('/companies').send({ name: 'X', document: 'X-DOC' })
    const res = await request(app).get(`/companies/${created.body.id}`)
    expect(res.status).toBe(200)
    expect(res.body.id).toBe(created.body.id)
  })

  it('returns 404 for unknown id', async () => {
    const res = await request(app).get('/companies/nope')
    expect(res.status).toBe(404)
  })
})
