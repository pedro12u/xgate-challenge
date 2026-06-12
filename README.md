# XGate Ledger API

Ledger financeiro multi-moeda em Node.js + Express, com armazenamento em memória. Cobre empresas, contas operacionais, saldo por moeda, eventos financeiros externos, transferências entre contas e ajustes manuais.

## Rodando

```bash
npm install
npm start              # porta 3000
npm run dev            # nodemon
npm test               # jest
npm run test:coverage  # com cobertura
```

Sanity check rápido: `curl http://localhost:3000/health`.

## Endpoints

| Método | Path | Status | |
|--------|------|--------|--|
| GET  | /health | 200 | liveness |
| POST | /companies | 201 | criar empresa |
| GET  | /companies/:id | 200 | buscar empresa |
| POST | /accounts | 201 | criar conta |
| GET  | /accounts/:id | 200 | buscar conta |
| GET  | /accounts/:id/balance | 200 | saldo atual |
| GET  | /accounts/:id/statement | 200 | extrato paginado |
| POST | /events | 200 | processar evento financeiro |
| POST | /transfers | 201/200 | transferência (200 em replay idempotente) |
| POST | /accounts/:id/adjustments | 201 | ajuste manual |

O extrato aceita `currency`, `from`, `to` (ISO 8601, ambos inclusivos), `limit` (padrão 50, teto 200) e `offset`.

## Modelo de dados

Tudo vive em quatro `Map` em memória (`src/storage/store.js`): `companies` e `accounts` por id, `ledger` por accountId (array de lançamentos), e `events` por idempotencyKey. Some quando o processo morre — é a premissa do desafio. `store.reset()` zera tudo entre os testes.

## Saldo: snapshot + ledger

Cada conta carrega o saldo materializado (`account.balances[moeda] = { available, blocked }`), e toda movimentação também vira um lançamento append-only no ledger:

```json
{ "BRL": { "available": 150000, "blocked": 30000 } }
```

Mantive os dois de propósito. Só o snapshot me daria leitura O(1) mas nenhuma auditoria. Só o ledger (event sourcing puro) auditaria tudo, mas recalcular saldo somando lançamento por lançamento é O(n) — inviável quando a conta tem milhões de entradas. Com os dois eu leio saldo em O(1) e ainda tenho o histórico como fonte de verdade.

O preço de manter os dois é o risco de divergência. Em memória ele não existe: snapshot e ledger são atualizados na mesma chamada síncrona, e como o Node é single-thread nada roda entre as duas escritas. Num banco real esse risco volta, e aí entra reconciliação periódica.

Valores são **sempre inteiros** na menor unidade da moeda (centavos para BRL/USD, 6 casas como inteiro para USDT/USDC). Float em dinheiro acumula erro de arredondamento e vira divergência contábil; a barreira de entrada rejeita qualquer `amount` não-inteiro com 400.

## Eventos financeiros (`POST /events`)

| Tipo | Efeito | Lançamento |
|------|--------|-----------|
| DEPOSIT_PAID | available += amount | CREDIT |
| WITHDRAWAL_CREATED | available -= amount, blocked += amount | DEBIT |
| WITHDRAWAL_CONFIRMED | blocked -= amount | nenhum |
| WITHDRAWAL_FAILED | blocked -= amount, available += amount | CREDIT |
| CONVERSION | source -= amount, destino += amount convertido | DEBIT + CREDIT |
| REVERSAL | available += amount | REVERSAL |
| ADJUSTMENT | available ± amount | ADJUSTMENT |

Saque é em duas fases. Quando criado, o dinheiro sai de `available` e fica `blocked` — esse é o momento em que o DEBIT acontece. A confirmação só zera o `blocked`; o `available` não muda, então **não gero lançamento**. Se gerasse, teria um lançamento com `balanceBefore == balanceAfter` e quem somasse os DEBITs contaria o saque duas vezes. A confirmação é mudança de estado do saque, não movimento de dinheiro.

`WITHDRAWAL_CONFIRMED` e `WITHDRAWAL_FAILED` exigem `referenceId`, que é o `idempotencyKey` do saque original, e validam que conta, moeda e valor batem com ele — senão um confirm poderia mexer no `blocked` da conta errada. `REVERSAL` pede `originalEventId` mas não exige que ele exista no store: um estorno pode referenciar transação histórica de antes deste sistema.

`CONVERSION` é a operação da conta global: converte entre duas moedas da *mesma* conta. O `currency` é a moeda de origem (debitada) e `toCurrency` a de destino (creditada). A taxa de câmbio vem do provider externo (`simulateConversion`) — aqui essa chamada não é fire-and-forget, porque preciso do resultado dela; chamo antes de mexer no saldo, então uma falha do provider deixa o estado intacto. Gera dois lançamentos ligados ao mesmo evento: um DEBIT na origem e um CREDIT no destino. Se o valor convertido arredondar para zero, rejeito com 422 em vez de debitar a origem sem creditar nada.

A idempotência é checada **antes de qualquer validação**. Se um evento já processado é reenviado (retry de rede) e a conta mudou de estado nesse meio tempo, validar primeiro faria o retry retornar erro para algo que já aconteceu. O contrato é: mesma chave, mesma resposta, sempre.

Operação em moeda que a conta não declarou é rejeitada com 422, nunca criada na hora — um typo do provedor (`BLR`) criaria saldo numa chave errada e o dinheiro sumiria de vista.

## Transferências (`POST /transfers`)

Valido tudo antes de tocar em saldo (contas existem, ativas, moeda suportada por ambas, saldo suficiente). Só então debito a origem com um `TRANSFER_OUT` e, dentro de um try/catch, credito o destino com um `TRANSFER_IN`. Se o crédito falha, desfaço na mão: devolvo o valor à origem e removo o lançamento já feito.

Isso é seguro sem lock porque é tudo síncrono numa instância — não há `await` entre o débito e o crédito, então nenhuma outra request executa no meio. A garantia é efeito do single-thread, não escala para múltiplas instâncias: lá seria transação de banco com `SELECT FOR UPDATE`.

O replay idempotente devolve 200 (a criação devolve 201). Guardo o statusCode junto do resultado para o controller reproduzir a resposta original. A chave usa prefixo `trf:` para não colidir com o namespace dos eventos.

## Ajuste manual (`POST /accounts/:id/adjustments`)

É para operador interno, não para sistema externo, e por isso difere do evento ADJUSTMENT: rota própria, `metadata.source: 'manual'` no lançamento, e sem idempotência por chave. Idempotency key protege contra retry automático de rede; operador clicando duas vezes é decisão humana, controlada na UI de operações. `reason` é obrigatório — nenhum ajuste mexe em dinheiro sem justificativa registrada no ledger.

## O que mudaria em produção

O ponto de ter separado tudo em camadas (rotas, controllers, services, store) é que essa migração mexe quase só na camada de estado:

- **Postgres** como fonte de verdade, com `SELECT FOR UPDATE` nas duas contas da transferência (sempre na mesma ordem, contra deadlock).
- **Redis com TTL** para idempotência, mais UNIQUE constraint no banco como segunda linha.
- **Fila particionada por accountId** (Kafka/SQS) para os eventos externos — dá ordenação por conta de graça e resolve evento fora de ordem na infra.
- **Reconciliação** periódica entre snapshot e ledger, já que o risco de divergência volta com I/O assíncrono.
- Auth (JWT/RBAC separando sistema externo, cliente e operador) e observabilidade (logs estruturados, métricas, tracing).

## Testes

110 testes em duas camadas. Os unitários mockam o store e exercitam a lógica dos services isoladamente; os de integração sobem o app via supertest e batem nas rotas de verdade, com `store.reset()` a cada caso. O `jest.config.js` falha o build se a cobertura cair abaixo de 80% de branches.
