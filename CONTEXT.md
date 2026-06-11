# XGate Ledger Challenge - Context para o Agente

## Sobre o projeto
Desafio tecnico da XGate Global para vaga de Backend Senior no Squad Summary & Conta Global.
Prazo: 48h a partir de 10/06/2026 16:11 = entrega ate 12/06/2026 16:11.

## Stack obrigatoria
- Node.js + Express
- Dados em memoria (Map, arrays) - SEM banco de dados
- SEM Docker
- SEM libs externas de validacao (Joi, Zod, Yup) - validacao manual
- uuid ja esta no package.json

## Estrutura criada
```
src/
  server.js              - entry point, rotas registradas
  domain/models.js       - documentacao dos modelos de dados
  storage/store.js       - Maps em memoria (companies, accounts, ledger, events)
  errors/AppError.js     - classe de erro customizado
  middleware/
    error.middleware.js  - handler global de erros
  providers/
    external.fake.js     - provider externo simulado (isolado do negocio)
  routes/                - VAZIO, precisa criar
  controllers/           - VAZIO, precisa criar
  services/              - VAZIO, precisa criar
```

## O que precisa ser implementado

### Rotas necessarias
- POST   /companies                          - cadastrar empresa
- POST   /accounts                           - criar conta operacional
- GET    /accounts/:id/balance               - consultar saldo por moeda
- GET    /accounts/:id/statement             - extrato/movimentacoes
- POST   /events                             - receber evento financeiro externo
- POST   /transfers                          - transferencia entre contas
- POST   /accounts/:id/adjustments          - ajuste manual de saldo

### Services necessarios
- company.service.js
- account.service.js
- ledger.service.js
- event.service.js
- transfer.service.js

### Controllers necessarios (um por rota/recurso)
- company.controller.js
- account.controller.js
- event.controller.js
- transfer.controller.js

## Decisoes tecnicas ja definidas

### Saldo: snapshot + ledger
- Saldo materializado no account (snapshot) para leitura O(1)
- Ledger append-only para auditoria completa
- A cada evento: atualiza snapshot E insere entrada no ledger de forma atomica (sincrono em memoria)

### Idempotencia
- Cada evento recebe idempotency_key
- Antes de processar: verifica se chave ja existe no store.events
- Se existir: retorna resultado anterior sem reprocessar
- Previne duplicatas mesmo com retries

### Transferencia
- Debita conta A e credita conta B na mesma funcao sincrona
- Se debito passar e credito falhar: rollback manual no mesmo bloco try/catch
- Gera 2 entradas no ledger: TRANSFER_OUT (conta A) e TRANSFER_IN (conta B)

### Valores monetarios
- NUNCA float
- Inteiro em centavos para BRL/USD
- Para crypto (USDT, USDC): inteiro representando 6 casas decimais (1 USDT = 1_000_000)

### Moedas suportadas
- BRL, USD, USDT, USDC (e qualquer string que o cliente mandar)

### Status de conta
- active, suspended, closed

### Tipos de lancamento no ledger
- CREDIT, DEBIT, TRANSFER_IN, TRANSFER_OUT, REVERSAL, ADJUSTMENT

### Tipos de evento externo
- DEPOSIT_PAID -> credito na conta
- WITHDRAWAL_CREATED -> bloqueia saldo
- WITHDRAWAL_CONFIRMED -> efetiva o debito
- WITHDRAWAL_FAILED -> desbloqueia saldo
- REVERSAL -> estorno (credito de volta)
- ADJUSTMENT -> ajuste operacional manual

## O que NAO precisa ser feito
- Autenticacao/JWT
- Docker
- Banco de dados
- Integracao real com provedor externo

## README precisa explicar
1. Como rodar
2. Rotas implementadas
3. Como os dados sao armazenados
4. Como funciona o ledger
5. Como funciona calculo de saldo (snapshot + ledger - explicar o porque)
6. Como funcionam eventos financeiros externos
7. Como funciona transferencia entre contas
8. Como funciona ajuste manual
9. Decisoes para evitar inconsistencias (idempotencia, atomicidade, nunca float)
10. O que mudaria em producao (banco de dados real, filas, locks distribuidos, etc)

## Exemplos de request esperados (para collection Postman/README)

### Criar empresa
POST /companies
{ "name": "Acme Corp", "document": "12.345.678/0001-00" }

### Criar conta
POST /accounts
{ "companyId": "uuid", "name": "Conta Principal", "currencies": ["BRL", "USDT"] }

### Consultar saldo
GET /accounts/:id/balance

### Receber evento
POST /events
{
  "type": "DEPOSIT_PAID",
  "accountId": "uuid",
  "amount": 100000,
  "currency": "BRL",
  "idempotencyKey": "dep_001",
  "description": "Deposito via Pix"
}

### Transferencia
POST /transfers
{
  "fromAccountId": "uuid",
  "toAccountId": "uuid",
  "amount": 50000,
  "currency": "BRL",
  "description": "Transferencia interna"
}

### Ajuste manual
POST /accounts/:id/adjustments
{
  "amount": 1000,
  "currency": "BRL",
  "type": "CREDIT",
  "reason": "Correcao de divergencia operacional"
}
