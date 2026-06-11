/**
 * Company: { id, name, document, status, createdAt }
 *
 * Account: {
 *   id, companyId, name, status, createdAt,
 *   balances: { [currency]: { available: number, blocked: number } }
 * }
 *
 * LedgerEntry: {
 *   id, accountId, type (CREDIT|DEBIT|TRANSFER_IN|TRANSFER_OUT|REVERSAL|ADJUSTMENT),
 *   amount, currency, balanceBefore, balanceAfter,
 *   eventId, description, metadata, createdAt
 * }
 *
 * Event: {
 *   id, type, accountId, amount, currency,
 *   idempotencyKey, status, processedAt
 * }
 *
 * CURRENCY: string (e.g. 'BRL', 'USD', 'USDT', 'USDC')
 * AMOUNT: integer (smallest unit - centavos for BRL, cents for USD, 6 decimals as int for USDT)
 */
