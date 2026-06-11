# XGate Ledger API — Explicação parte a parte

Este documento percorre o código camada por camada, explicando **o que cada parte faz** e **por que foi feita dessa maneira**. Serve como guia de estudo e como material de defesa técnica do projeto.

---

## 1. Visão geral da arquitetura

```
HTTP Request
    │
    ▼
src/routes/        →  registra URL + método, nada mais
    │
    ▼
src/controllers/   →  extrai req.body/params/query, chama service, envia res.json()
    │
    ▼
src/services/      →  TODA a lógica de negócio
    │
    ▼
src/storage/store.js  →  quatro Maps em memória (estado único da aplicação)
```

**Por que camadas?** Cada camada tem uma responsabilidade única e testável isoladamente:

- Se a regra de negócio muda, mexe-se só no service.
- Se o formato HTTP muda (ex: GraphQL no lugar de REST), mexe-se só em routes/controllers.
- Os services não conhecem `req`/`res` — podem ser testados com chamadas de função puras, sem subir servidor.

**Por que não usar classes/injeção de dependência?** Para o escopo do desafio, módulos CommonJS com funções exportadas são mais simples e igualmente testáveis (Jest permite mockar módulos com `jest.mock`). DI containers seriam over-engineering aqui.

---

## 2. `src/app.js` vs `src/server.js` — por que dois arquivos?

```js
// app.js — monta o Express e EXPORTA sem chamar listen()
module.exports = app

// server.js — único ponto que liga a porta
const app = require('./app')
app.listen(PORT, ...)
```

**Razão:** o Supertest (biblioteca de testes de integração) precisa importar o app **sem** abrir uma porta real. Se `app.js` chamasse `listen()`, cada arquivo de teste tentaria abrir a porta 3000 e os testes colidiriam. Com a separação:

- Testes: `request(app).post('/companies')...` — sem porta, sem rede.
- Produção: `node src/server.js` — abre a porta normalmente.

Este é um padrão consagrado em aplicações Express testáveis.

Detalhes do `app.js`:

- `express.json()` antes das rotas — parseia o body JSON de todas as requests.
- `GET /health` — liveness check; útil para load balancers e verificação rápida.
- Handler 404 **antes** do error middleware — sem ele, o Express devolve HTML ("Cannot GET /foo") para rotas inexistentes, quebrando o contrato de API JSON.
- `errorMiddleware` por último — middlewares de erro no Express precisam ser os últimos registrados.

---

## 3. `src/storage/store.js` — o "banco de dados"

```js
const store = {
  companies: new Map(),  // id → Company
  accounts:  new Map(),  // id → Account
  ledger:    new Map(),  // accountId → [LedgerEntry, ...]
  events:    new Map(),  // idempotencyKey → ProcessedEvent
}

store.reset = function () { /* limpa os 4 Maps */ }
```

**Por que `Map` e não objeto literal?** `Map` tem `get/set/has/delete` com semântica clara, aceita qualquer chave sem risco de colisão com propriedades herdadas (`__proto__`, `constructor`), e `map.size` é O(1).

**Por que `ledger` é um Map separado e não um array dentro do account?** Separação entre **estado atual** (account, mutável) e **histórico** (ledger, append-only). Conceitualmente são coisas diferentes: o ledger nunca é editado, só recebe appends. Manter separado reforça essa invariante e facilita, em produção, mover o ledger para uma tabela/stream próprio.

**Por que `reset()`?** Isolamento de testes. O store é um singleton (o `require` do Node cacheia o módulo — todos os arquivos importam a MESMA instância). Os testes de integração chamam `store.reset()` no `beforeEach` para que cada teste comece do zero. Importante: `reset()` **muta** os Maps existentes (via `.clear()`) em vez de criar novos — assim, qualquer módulo que já importou o store vê o estado limpo.

**Trade-off assumido:** dados morrem com o processo. O desafio pede explicitamente armazenamento em memória; o README documenta o que mudaria em produção (PostgreSQL, Redis, etc).

---

## 4. `src/errors/AppError.js` + `src/middleware/error.middleware.js`

```js
class AppError extends Error {
  constructor(message, statusCode = 400) { ... }
}
```

**Por que uma classe de erro customizada?** Para distinguir **erros de domínio** (esperados: saldo insuficiente, conta não encontrada) de **erros de programação** (inesperados: bug, null pointer). O middleware trata cada um diferente:

```js
function errorMiddleware(err, req, res, next) {
  if (err.type === 'entity.parse.failed')  → 400 "Invalid JSON body"
  if (err instanceof AppError)             → err.statusCode + err.message
  // qualquer outra coisa                  → 500 genérico + console.error
}
```

**Decisões:**

- `entity.parse.failed` é o erro que o `express.json()` lança para body malformado — sem esse tratamento, o cliente receberia um 500 confuso para um erro que é dele (400).
- Erros desconhecidos retornam mensagem **genérica** ("Internal server error") — nunca vazar stack trace ou detalhes internos para o cliente. O stack vai para `console.error` (log do servidor).
- Os controllers fazem `try { ... } catch (err) { next(err) }` — todo erro converge para um único ponto de formatação. Nenhum controller monta resposta de erro manualmente.

**Por que o fluxo de erro é por exceção e não por retorno (`{ ok, error }`)?** Em código síncrono, `throw` simplifica: o caminho feliz fica linear, sem checagem de erro a cada chamada, e o middleware centraliza a formatação. Exceções de domínio são lançadas com `AppError` e param exatamente onde devem.

---

## 5. `src/utils/validate.js` — validação manual

```js
requireString(val, name)       // não-vazio após trim
requirePositiveInt(val, name)  // Number.isInteger && > 0
requireOneOf(val, opts, name)  // enum
requireCurrencies(val, name)   // array não-vazio de strings
```

**Por que não Joi/Zod?** Restrição do desafio (sem libs de validação). Mas a abordagem tem mérito próprio: quatro funções de ~5 linhas cobrem 100% das necessidades do domínio, sem dependência externa, sem schema DSL para aprender.

**Detalhes que importam:**

- `requirePositiveInt` usa `Number.isInteger(val)` — isso rejeita `1.5`, `"100"` (string), `NaN`, `Infinity` de uma vez. É a barreira que garante a invariante "dinheiro é sempre inteiro".
- `requireString` usa `!val.trim()` — rejeita `"   "` (só espaços), não apenas string vazia.
- Mensagens incluem o **nome do campo** (`"amount must be a positive integer"`) — o cliente sabe exatamente o que corrigir.
- As funções **lançam** em vez de retornar booleano — integram-se ao fluxo de erro por exceção descrito acima.

---

## 6. Modelo de dinheiro — por que inteiros?

```
R$ 1.000,00  →  100000   (centavos)
1 USDT       →  1000000  (6 casas decimais como inteiro)
```

**O problema com float:**

```js
0.1 + 0.2 === 0.30000000000000004  // IEEE 754
```

Em sistema financeiro, erros de arredondamento acumulam e geram divergência contábil real. A solução universal (usada por Stripe, bancos, exchanges) é representar dinheiro na **menor unidade da moeda como inteiro**. Inteiros em JavaScript são exatos até `Number.MAX_SAFE_INTEGER` (9.007.199.254.740.991 — ~90 trilhões de reais em centavos), suficiente para o domínio.

A barreira de entrada é `requirePositiveInt` em todo `amount`: float é rejeitado com 400 antes de tocar qualquer saldo.

---

## 7. Saldo: snapshot + ledger — a decisão central do projeto

Cada conta carrega o saldo **materializado** (snapshot):

```js
account.balances = {
  BRL:  { available: 70000, blocked: 30000 },
  USDT: { available: 0,     blocked: 0 },
}
```

E cada mutação **também** gera uma entrada no ledger:

```js
{
  id, accountId,
  type: 'CREDIT',          // CREDIT | DEBIT | TRANSFER_IN | TRANSFER_OUT | REVERSAL | ADJUSTMENT
  amount, currency,
  balanceBefore: 100000,   // saldo available ANTES
  balanceAfter:  110000,   // saldo available DEPOIS
  eventId,                 // liga ao evento de origem
  metadata: { source: 'external' },
  createdAt,
}
```

**As alternativas eram:**

| Abordagem | Leitura de saldo | Auditoria | Risco |
|-----------|------------------|-----------|-------|
| Só snapshot | O(1) | nenhuma | sem rastreabilidade |
| Só ledger (event sourcing puro) | O(n) — soma todas as entradas | perfeita | leitura lenta com milhões de entradas |
| **Snapshot + ledger (escolhida)** | **O(1)** | **completa** | divergência snapshot/ledger se a atualização não for atômica |

O risco da abordagem escolhida (divergência) é eliminado pela **atomicidade síncrona**: snapshot e ledger são atualizados na mesma chamada de função, sem `await` no meio. Como Node.js é single-threaded, nenhuma outra request executa entre as duas escritas.

**Por que `balanceBefore`/`balanceAfter` em cada entrada?** Permite auditoria sem reprocessamento: percorrendo o ledger, cada entrada deve satisfazer `balanceAfter === balanceBefore ± amount`, e o `balanceAfter` de uma entrada deve igualar o `balanceBefore` da próxima (por moeda). Qualquer quebra dessa cadeia indica corrupção.

**`available` vs `blocked`:** saques são em duas fases (criar → confirmar/falhar). Entre as fases, o dinheiro não pode estar disponível (cliente gastaria duas vezes) nem sumir (a falha do saque precisa devolvê-lo). `blocked` é o estado intermediário — o equivalente ao "saldo bloqueado" de bancos reais.

---

## 8. `src/services/event.service.js` — o coração do sistema

### 8.1 Idempotência primeiro, sempre

```js
function processEvent(data) {
  const cached = store.events.get(idempotencyKey)
  if (cached) return cached.result      // ← ANTES de qualquer validação

  // ... validações e processamento
}
```

**Por que o check vem antes das validações?** Cenário: o provedor externo envia um evento, ele é processado com sucesso, mas a resposta se perde na rede. O provedor faz retry. Se a validação rodasse primeiro e algo tivesse mudado (ex: a conta foi suspensa entre as duas tentativas), o retry retornaria **erro** para um evento que **já foi processado** — o provedor entenderia que falhou e poderia tentar de novo eternamente, ou marcar como falha um depósito que aconteceu. O contrato correto de idempotência é: mesma chave ⇒ mesma resposta, sempre.

### 8.2 O resultado cacheado é um snapshot profundo

```js
const result = {
  ...,
  balances: structuredClone(account.balances),  // deep copy
}
```

**Por que `structuredClone`?** Bug sutil corrigido em auditoria: se o resultado cacheado guardasse a **referência** de `account.balances`, eventos posteriores mutariam o objeto, e um replay idempotente retornaria o saldo *atual* — não o saldo do momento do processamento. O replay deve ser uma fotografia fiel da resposta original.

### 8.3 Os seis tipos de evento

```
DEPOSIT_PAID          available += amount            ledger: CREDIT
WITHDRAWAL_CREATED    available -= amount            ledger: DEBIT
                      blocked   += amount
WITHDRAWAL_CONFIRMED  blocked   -= amount            ledger: NENHUM ←
WITHDRAWAL_FAILED     blocked   -= amount            ledger: CREDIT
                      available += amount
REVERSAL              available += amount            ledger: REVERSAL
ADJUSTMENT            available ±= amount            ledger: ADJUSTMENT
```

**A decisão mais defensável do projeto: WITHDRAWAL_CONFIRMED não gera ledger.**

O DEBIT do dinheiro já foi registrado no WITHDRAWAL_CREATED (quando saiu de `available`). Na confirmação, o `available` **não muda** — só o `blocked` zera. Se gerássemos uma entrada, ela teria `balanceBefore === balanceAfter`, quebrando a invariante de que cada entrada reflete uma mutação real, e um auditor somando DEBITs contaria o saque **duas vezes**.

**Validação do `referenceId` (CONFIRMED/FAILED):**

```js
const refEvent = store.events.get(referenceId)
if (!refEvent)                                → 404
if (refEvent.type !== 'WITHDRAWAL_CREATED')   → 400
if (refEvent.accountId !== accountId)         → 422  ← auditoria
if (refEvent.currency !== currency)           → 422  ← auditoria
if (refEvent.amount !== amount)               → 422  ← auditoria
```

Os três últimos checks foram adicionados em auditoria: sem eles, um CONFIRMED poderia referenciar o saque de **outra conta** e decrementar o `blocked` da própria — corrupção silenciosa de dados. Nota de semântica: `referenceId` é a **idempotencyKey** do WITHDRAWAL_CREATED original (é a chave natural que o sistema externo conhece — ele gerou essa chave).

**Por que REVERSAL não exige que `originalEventId` exista no store?** Assimetria deliberada: um estorno pode referenciar uma transação histórica anterior ao deploy deste sistema (ou processada por outro sistema). Já o fluxo de saque é interno e em duas fases — a primeira fase obrigatoriamente passou por aqui, então a referência **deve** existir. Exigência forte onde o sistema controla o ciclo completo; flexibilidade onde não controla.

### 8.4 Encadeamento evento ↔ ledger

```js
const event = { id: uuidv4(), ... }
if (ledgerEntry) ledgerEntry.eventId = event.id
event.result = result
store.events.set(idempotencyKey, event)
```

Cada entrada de ledger aponta para o evento que a originou (`eventId`), e o evento guarda o resultado completo para replay. Rastreabilidade nas duas direções.

---

## 9. `src/services/transfer.service.js` — atomicidade e rollback

### 9.1 Validar TUDO antes de mutar QUALQUER coisa

```js
// fase 1: validações (nenhuma mutação ainda)
self-transfer? contas existem? ativas? moeda suportada por ambas? saldo suficiente?

// fase 2: mutações
debita A → credita B
```

**Por que essa ordem?** A maioria das falhas acontece na validação. Se tudo é validado upfront, a janela em que o sistema está em estado intermediário (A debitada, B ainda não creditada) é mínima e só pode falhar por erro de programação — não por erro de negócio.

### 9.2 O rollback

```js
accountA.available -= amount
debitEntry = ledgerService.appendEntry({ type: 'TRANSFER_OUT', ... })

try {
  accountB.available += amount
  creditEntry = ledgerService.appendEntry({ type: 'TRANSFER_IN', ... })
} catch (err) {
  accountA.available += amount              // desfaz o débito
  store.ledger.get(fromAccountId).pop()     // remove a entrada TRANSFER_OUT
  throw err                                 // propaga o erro original
}
```

**Por que isso é seguro sem locks?** Node.js executa JavaScript em uma única thread. Entre o débito e o crédito não há `await` — nenhuma outra request pode executar no meio. O rollback manual é determinístico: exatamente uma mutação de saldo e um push de ledger a desfazer.

**O `pop()` não viola o "ledger append-only"?** Não conceitualmente: o rollback desfaz uma transação que **nunca se completou**. O ledger registra fatos; uma transferência que falhou no meio não é um fato — é um estado intermediário que não deve deixar rastro. (Em um banco real, isso seria o ROLLBACK de uma transação não commitada — as escritas nunca se tornam visíveis.)

**Em produção:** múltiplas instâncias do serviço quebrariam a premissa single-thread. A solução seria transação de banco com `SELECT FOR UPDATE` (lock pessimista nas duas contas, sempre na mesma ordem para evitar deadlock) ou serialização por fila.

### 9.3 Idempotência com status code

```js
const cached = store.events.get(`trf:${idempotencyKey}`)
if (cached) return { result: cached.result, statusCode: 200 }
...
return { result, statusCode: 201 }
```

**Duas decisões aqui:**

1. **Prefixo `trf:`** — eventos e transferências compartilham o Map `store.events`. O prefixo cria namespaces: a chave `"abc"` de um evento nunca colide com a chave `"abc"` de uma transferência.
2. **O service retorna `{ result, statusCode }`** — REST semântico: 201 Created na primeira chamada, 200 OK no replay (nada foi criado de novo). O controller repassa: `res.status(statusCode).json(result)`. O service decide a semântica; o controller só transporta.

### 9.4 Ledger cruzado

```js
TRANSFER_OUT (conta A) → metadata.counterpartAccountId = B
TRANSFER_IN  (conta B) → metadata.counterpartAccountId = A
```

Olhando o extrato de qualquer uma das contas, sabe-se de onde veio / para onde foi o dinheiro. Reconciliação: todo TRANSFER_OUT tem um TRANSFER_IN espelhado de mesmo valor.

---

## 10. `src/services/account.service.js`

### 10.1 `createAccount`

```js
const balances = {}
currencies.forEach(c => { balances[c] = { available: 0, blocked: 0 } })
...
store.accounts.set(account.id, account)
store.ledger.set(account.id, [])   // ← na criação, nunca depois
```

**Decisões:**

- **Saldos zerados para cada moeda declarada** — a conta nasce com estrutura completa; nenhum código posterior precisa de `if (!balances[currency]) balances[currency] = ...`.
- **`store.ledger.set(account.id, [])` na criação** — garante que `store.ledger.get(accountId)` **nunca** retorna `undefined` para conta válida. Sem isso, todo `appendEntry` precisaria de checagem defensiva.
- **`currencies: [...currencies]`** — cópia do array; o chamador não consegue mutar a lista de moedas da conta por referência compartilhada.

### 10.2 Política de moeda estrita

Toda operação valida `account.currencies.includes(currency)` → 422 se a moeda não foi declarada na criação.

**Por que não criar a moeda on-the-fly?** Um typo do provedor externo (`"BLR"` em vez de `"BRL"`) criaria silenciosamente um saldo em moeda inexistente — dinheiro "perdido" numa chave errada. Rejeitar com 422 expõe o erro imediatamente, onde ele pode ser corrigido.

### 10.3 `createAdjustment` (ajuste manual) vs ADJUSTMENT (evento externo)

São **dois fluxos distintos de propósito diferente**, e a duplicação parcial de lógica é deliberada:

| | Manual (`POST /accounts/:id/adjustments`) | Externo (`POST /events`) |
|---|---|---|
| Quem usa | operador interno (backoffice) | sistema externo |
| Idempotência | **não** tem | tem (idempotencyKey) |
| `metadata.source` | `'manual'` | `'external'` |
| Campos | amount, currency, type, reason | + idempotencyKey, description |

**Por que o manual não tem idempotência?** Idempotency keys protegem contra **retries automáticos de rede**. Um operador clicando "ajustar" duas vezes é uma decisão humana — se ele quis dois ajustes, são dois ajustes; se foi engano, o segundo é corrigível com um ajuste inverso (e ambos ficam auditáveis no ledger). O controle de duplo-clique pertence à UI de operações, não à API.

**`reason` obrigatório** — todo ajuste manual mexe em dinheiro sem evento externo que o justifique. A justificativa escrita vai para `metadata.reason` e para a `description` da entrada de ledger: nenhum centavo muda de lugar sem explicação registrada.

### 10.4 `getStatement` — paginação

```js
const { entries, total, limit, offset } = ledgerService.getEntries(accountId, filters)
return { accountId, total, limit, offset, entries }
```

O envelope retorna `total` (após filtro, antes da paginação) + `limit`/`offset` **efetivamente aplicados** — o cliente consegue calcular `totalPages` e sabe exatamente que página recebeu. O parsing de `limit`/`offset` mora em um único lugar (`ledger.service`) — antes da auditoria estava duplicado em dois arquivos, o que é convite para divergência.

---

## 11. `src/services/ledger.service.js`

```js
appendEntry({...})              // monta a entrada, push no array, retorna
getEntries(accountId, filtros)  // filtra (currency, from, to) + pagina (limit, offset)
```

**Decisões:**

- **`appendEntry` não valida nada** — é infraestrutura interna chamada apenas por services que já validaram. Validar duas vezes seria redundância sem ganho.
- **Filtros de data inclusivos** (`>=` / `<=`) — "extrato de 01/01 a 31/01" deve incluir ambas as pontas; é o que qualquer usuário espera.
- **`limit` máximo 200** — proteção contra `?limit=999999` derrubar a resposta. Padrão 50.
- **Fallback de NaN** (correção de auditoria): `?limit=abc` cai no default 50 em vez de `parseInt('abc')` = `NaN` → `slice(0, NaN)` → página vazia silenciosa. Input inválido não deve produzir resposta enganosa.
- **`total` calculado após filtros, antes da paginação** — é a contagem que faz sentido para o cliente paginar.

---

## 12. `src/services/company.service.js`

```js
// unicidade de documento — varredura O(n)
for (const c of store.companies.values()) {
  if (c.document === document.trim()) throw new AppError(..., 409)
}

// provider externo — fire-and-forget
let externalAccount = null
try {
  externalAccount = externalProvider.createGlobalAccount(uuidv4())
} catch (_) {}
```

**Decisões:**

- **409 Conflict para documento duplicado** — é o status semântico correto (conflito com estado existente do recurso), não 400 (request malformada) nem 422 (regra de negócio sobre o payload).
- **Varredura O(n) para unicidade** — para armazenamento em memória no escopo do desafio, é adequado. Em produção: UNIQUE constraint no banco (e a varredura nem existiria).
- **Provider externo em try/catch engolindo o erro** — a criação da conta global no "banco parceiro" é desejável mas não essencial. Se o provider falhar, a empresa é criada com `externalAccount: null` em vez de a operação inteira falhar. Princípio: **falha de integração externa não pode bloquear operação de domínio**. (Em produção: fila com retry para reprocessar a criação externa.)

---

## 13. `src/routes/` — um detalhe que derruba candidatos

```js
router.post('/', c.create)
router.get('/:id/balance', c.getBalance)      // específicas PRIMEIRO
router.get('/:id/statement', c.getStatement)
router.post('/:id/adjustments', c.createAdjustment)
router.get('/:id', c.getById)                 // genérica POR ÚLTIMO
```

O Express casa rotas **na ordem de registro**. Se `GET /:id` viesse antes, `GET /abc/balance` ainda funcionaria (paths com mais segmentos não casam com `/:id`), mas a ordem específico→genérico é a convenção defensiva que evita a classe inteira de bugs de shadowing quando rotas novas são adicionadas.

---

## 14. `src/providers/external.fake.js`

Simula o provedor bancário externo (criar conta global, simular depósito/saque). **Por que existe como módulo separado?**

1. **Isolamento**: nenhuma lógica de negócio vive nele, nenhum service depende dos seus detalhes — só da sua interface (`createGlobalAccount`, `simulateDeposit`, `simulateWithdrawal`).
2. **Substituível**: em produção, troca-se este arquivo por um client HTTP real sem tocar em nenhum service.
3. **Mockável**: os testes unitários fazem `jest.mock('../providers/external.fake')` e controlam o comportamento (inclusive simulando falha, para testar o fire-and-forget).

Todas as chamadas a ele nos services são **fire-and-forget** (`try/catch` vazio): a falha do mundo externo não pode corromper ou bloquear o estado interno.

---

## 15. Estratégia de testes (110 testes, 10 suites)

### Duas camadas, propósitos diferentes

| | Unit (`tests/unit/`) | Integração (`tests/integration/`) |
|---|---|---|
| Testa | services puros | stack HTTP completo |
| Store | mockado via `jest.mock` | real, com `store.reset()` no beforeEach |
| Como | chamadas de função | `supertest(app).post(...)` |
| Pega | lógica de negócio errada | rota errada, status errado, middleware quebrado, JSON malformado |

**Por que as duas?** Unit tests localizam a falha com precisão (se `transfer.service` quebra, o teste aponta a função exata). Integração garante que as peças conversam — um service perfeito atrás de uma rota não registrada é um sistema quebrado, e só o teste de integração pega isso.

### Decisões de teste

- **`jest.mock` do store nos unit tests** — cada suite unit trabalha com Maps próprios, sem interferência entre suites; testam o service de verdade contra um store controlado.
- **Testes de comportamento, não de implementação** — asserts em saldos, status HTTP e tipos de entrada de ledger; nunca em "função X foi chamada N vezes". Refatorar a implementação não quebra os testes.
- **Os testes documentam as decisões**: existe um teste chamado *"does NOT append a ledger entry (available unchanged)"* para WITHDRAWAL_CONFIRMED e um *"rolls back source debit if credit throws"* para transferências — as invariantes centrais estão escritas como código executável.
- **Teste de rollback por sabotagem**: `store.ledger.delete('dst')` faz o `appendEntry` do crédito lançar, exercitando o caminho de rollback de verdade.
- **Helpers de teste** (`factory.js`, `seedBalance.js`) — criar empresa/conta via service real (consistência) e semear saldo direto no store (atalho deliberado para não depender de eventos em testes que não testam eventos).
- **Thresholds no `jest.config.js`** (80% branches, 85% statements/functions/lines) — o build **falha** se a cobertura cair; não é métrica decorativa.

---

## 16. Correções da auditoria final (o que estava errado e por quê)

| # | Problema | Risco | Correção |
|---|----------|-------|----------|
| 1 | Cache de idempotência guardava **referência viva** de `balances` | Replay retornava saldo atual, não o do processamento — resposta idempotente mentirosa | `structuredClone` no resultado cacheado |
| 2 | CONFIRMED/FAILED não validavam conta/moeda/valor do saque referenciado | Confirmar saque de **outra conta** decrementava `blocked` da própria — corrupção silenciosa | 3 validações novas com 422 |
| 3 | `?limit=abc` → `NaN` → página vazia silenciosa | Cliente acha que não há movimentações | Fallback para default 50 |
| 4 | Parsing de limit/offset duplicado em 2 arquivos | Divergência futura entre envelope e dados | Centralizado no `ledger.service` |
| 5 | IDs de conta sem validação de string | `fromAccountId: undefined` caía em erro enganoso ("must be different") | `requireString` nos IDs |

Cada correção ganhou teste de regressão (105 → 110 testes).

---

## 17. Resumo das invariantes do sistema

Se precisar defender o projeto em uma frase por invariante:

1. **Dinheiro é inteiro** — float rejeitado com 400 na borda; erro de arredondamento é impossível por construção.
2. **Ledger é append-only** — entradas nunca editadas; histórico imutável é a fonte de verdade para auditoria.
3. **Snapshot e ledger mudam juntos** — mesma chamada síncrona, single-thread: divergência impossível em memória.
4. **Toda mutação de `available` tem entrada de ledger; nenhuma mutação, nenhuma entrada** — por isso WITHDRAWAL_CONFIRMED não gera entrada.
5. **Mesma idempotencyKey ⇒ mesma resposta** — check antes de validar, resultado cacheado como snapshot profundo.
6. **Transferência é tudo-ou-nada** — rollback manual determinístico dentro da janela síncrona.
7. **Moeda estrita** — operação em moeda não declarada na conta é rejeitada, nunca criada silenciosamente.
8. **Falha externa não bloqueia domínio** — provider em fire-and-forget.
