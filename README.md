# XGate Ledger API

API de ledger financeiro com suporte a múltiplas moedas, eventos externos, transferências entre contas e ajustes manuais — construída com Node.js + Express e armazenamento em memória.

## Como rodar

```bash
npm install
npm start          # porta 3000 (node src/server.js)
npm run dev        # modo desenvolvimento com nodemon
npm test           # suite completa (jest)
npm run test:coverage  # com relatório de cobertura
```

### Verificação rápida

```bash
curl http://localhost:3000/health
# {"status":"ok","uptime":...}
```

## Rotas implementadas

| Método | Path | Status | Descrição |
|--------|------|--------|-----------|
| GET | /health | 200 | Liveness check |
| POST | /companies | 201 | Criar empresa |
| GET | /companies/:id | 200 | Buscar empresa |
| POST | /accounts | 201 | Criar conta operacional |
| GET | /accounts/:id | 200 | Buscar conta |
| GET | /accounts/:id/balance | 200 | Saldo atual (snapshot) |
| GET | /accounts/:id/statement | 200 | Extrato paginado |
| POST | /events | 200 | Processar evento financeiro externo |
| POST | /transfers | 201/200 | Transferência entre contas (201 criação, 200 replay) |
| POST | /accounts/:id/adjustments | 201 | Ajuste manual de saldo |

### Parâmetros do extrato (`GET /accounts/:id/statement`)

| Param | Tipo | Descrição |
|-------|------|-----------|
| currency | string | Filtro por moeda |
| from | ISO 8601 | Data inicial (inclusiva) |
| to | ISO 8601 | Data final (inclusiva) |
| limit | int | Máximo de entradas (padrão 50, máximo 200) |
| offset | int | Pular N entradas para paginação |

## Como os dados são armazenados

Quatro `Map` em memória em `src/storage/store.js`:

| Map | Chave | Valor |
|-----|-------|-------|
| `companies` | `id` (UUID) | Objeto Company |
| `accounts` | `id` (UUID) | Objeto Account |
| `ledger` | `accountId` | Array de LedgerEntry |
| `events` | `idempotencyKey` | Evento processado (com resultado cacheado) |

Os dados existem apenas durante o processo. `store.reset()` limpa todos os Maps — usado em cada teste de integração via `beforeEach`.

## Como funciona o ledger

O ledger é **append-only**: cada movimentação financeira relevante gera uma `LedgerEntry` com:

- `type`: CREDIT | DEBIT | TRANSFER_IN | TRANSFER_OUT | REVERSAL | ADJUSTMENT
- `amount` e `currency`
- `balanceBefore` / `balanceAfter` (referem-se ao saldo `available`)
- `eventId`: UUID do evento de origem (para rastreabilidade cruzada)
- `metadata`: objeto estruturado por tipo (ex: `{ source: 'external' }`, `{ counterpartAccountId: '...' }`)
- `createdAt`: timestamp ISO 8601

**Por que `WITHDRAWAL_CONFIRMED` não gera entrada de ledger?**

O saldo `available` não muda nesse evento — apenas o `blocked` é decrementado. O DEBIT já foi registrado em `WITHDRAWAL_CREATED`. Criar uma entrada com `balanceBefore === balanceAfter` seria enganoso para auditoria e quebraria a invariante de que cada entrada reflete uma mutação real no saldo disponível.

## Cálculo de saldo — snapshot + ledger

O saldo é mantido como **snapshot materializado** diretamente no objeto `account.balances`:

```json
{
  "BRL": { "available": 150000, "blocked": 30000 },
  "USDT": { "available": 2000000, "blocked": 0 }
}
```

**Por que snapshot e não recalcular do ledger?**

`O(1)` vs `O(n)` para leituras de saldo. Em produção, uma conta pode ter milhões de entradas de ledger. Recalcular em tempo real tornaria a leitura de saldo proibitivamente lenta. O snapshot serve a leitura operacional; o ledger serve auditoria, rastreabilidade e reconciliação.

A cada evento, snapshot e ledger são atualizados **na mesma chamada síncrona** — Node.js single-thread garante ausência de race conditions em memória.

## Eventos financeiros externos (`POST /events`)

### Tipos suportados

| Tipo | Efeito no saldo | Entrada no ledger |
|------|----------------|-------------------|
| DEPOSIT_PAID | `available += amount` | CREDIT |
| WITHDRAWAL_CREATED | `available -= amount`; `blocked += amount` | DEBIT |
| WITHDRAWAL_CONFIRMED | `blocked -= amount` | nenhuma |
| WITHDRAWAL_FAILED | `blocked -= amount`; `available += amount` | CREDIT |
| REVERSAL | `available += amount` | REVERSAL |
| ADJUSTMENT (CREDIT) | `available += amount` | ADJUSTMENT |
| ADJUSTMENT (DEBIT) | `available -= amount` | ADJUSTMENT |

### Campos obrigatórios

| Campo | Tipos que requerem |
|-------|-------------------|
| `type` | todos |
| `accountId` | todos |
| `amount` | todos (inteiro positivo) |
| `currency` | todos |
| `idempotencyKey` | todos |
| `description` | todos |
| `referenceId` | WITHDRAWAL_CONFIRMED, WITHDRAWAL_FAILED — deve ser o `idempotencyKey` do evento `WITHDRAWAL_CREATED` original (não o `eventId` retornado pela API) |
| `originalEventId` | REVERSAL — referência livre (não precisa existir no store; aceita eventos históricos) |
| `adjustmentType` | ADJUSTMENT (CREDIT ou DEBIT) |
| `reason` | ADJUSTMENT |

### Idempotência

Antes de qualquer processamento, verifica `store.events.has(idempotencyKey)`. Se existir, retorna o resultado cacheado sem reprocessar — protege contra retries e duplicatas de rede. O check ocorre **antes das validações** para garantir que um retry de um evento já processado nunca retorne erro.

### Política de moeda estrita

Operações em moedas não declaradas em `account.currencies` são rejeitadas com 422. Isso previne entradas de ledger "órfãs" em moedas que a conta não suporta oficialmente.

## Transferência entre contas (`POST /transfers`)

### Fluxo

1. Validações upfront: ambas as contas ativas, saldo suficiente na origem, moeda suportada por ambas
2. Debita conta A (`available -= amount`) e registra `TRANSFER_OUT` no ledger de A
3. Credita conta B (`available += amount`) e registra `TRANSFER_IN` no ledger de B — dentro de um bloco `try/catch`
4. Se o crédito falhar: rollback manual — restaura `available` de A, remove a última entrada do ledger de A com `pop()`
5. Salva resultado em `store.events` com chave `trf:{idempotencyKey}` para idempotência

### Idempotência em transferências

O replay retorna HTTP 200 (vs 201 na criação). O `statusCode` é armazenado junto com o resultado no store para que o controller possa reproduzir exatamente a resposta original.

### Por que o rollback manual é seguro?

Node.js é single-threaded — não há mutação concorrente entre o débito e o crédito durante uma mesma chamada de função. Em produção com múltiplas instâncias, seria necessário lock distribuído (ex: Redis Redlock) ou transação de banco de dados.

## Ajuste manual (`POST /accounts/:id/adjustments`)

Destinado a operadores internos (não a sistemas externos). Diferenciado do evento ADJUSTMENT externo por:

- Rota diferente (`/accounts/:id/adjustments` vs `/events`)
- `metadata.source: 'manual'` na entrada de ledger (vs `'external'`)
- **Sem idempotência por chave** — o controle fica na camada de operações; múltiplas chamadas geram múltiplas entradas no ledger

`reason` é obrigatório para garantir rastreabilidade: cada ajuste deve ter justificativa registrada.

## Decisões para evitar inconsistências

| Decisão | Motivação |
|---------|-----------|
| **Nunca float** | Todos os valores são inteiros. BRL/USD em centavos, USDT/USDC como inteiro com 6 casas decimais (1 USDT = 1.000.000). Elimina erros de arredondamento de ponto flutuante |
| **Idempotência por chave** | Eventos e transferências são idempotentes. Retries nunca processam duas vezes |
| **Política de moeda estrita** | Operações rejeitadas se a moeda não está em `account.currencies` — previne entradas órfãs |
| **Snapshot + ledger atômicos** | Atualizados na mesma chamada síncrona — sem divergência possível em memória single-thread |
| **Ledger append-only** | Entradas nunca deletadas ou editadas — `eventId` liga cada entrada ao evento de origem |
| **Rollback explícito em transferências** | Desfaz débito se crédito falhar — consistência garantida mesmo sem transação de BD |

## O que mudaria em produção

| Componente | Solução em produção |
|------------|---------------------|
| **Armazenamento** | PostgreSQL com row-level locking (`SELECT FOR UPDATE`) para transferências; índices em `accountId`, `idempotencyKey`, `createdAt` |
| **Idempotência** | Redis com TTL (ex: 24h) para chaves de eventos; UNIQUE constraint no banco como segunda linha de defesa |
| **Eventos externos** | Kafka/SQS com particionamento por `accountId` — garante ordering por conta e elimina eventos fora de ordem |
| **Concorrência em transferências** | Redis Redlock (lock distribuído por par de contas) ou serialização via fila por `accountId` |
| **Autenticação/autorização** | JWT + RBAC — separação entre sistema externo, cliente final e operador interno |
| **Observabilidade** | Structured logging (pino/winston), métricas (Prometheus), tracing distribuído (OpenTelemetry) |
| **Event sourcing** | Considerar armazenar apenas eventos e reconstruir estado sob demanda — elimina divergência snapshot/ledger por design |
| **Auditoria** | Tabela de audit log imutável com hash encadeado (similar a blockchain) para detectar adulteração |
