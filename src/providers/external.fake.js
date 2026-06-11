/**
 * Fake external provider - simulates integration with external financial systems.
 * Isolated from business logic. In production, this would be replaced by real API calls.
 */

const { v4: uuidv4 } = require('uuid');

const externalProvider = {
  createGlobalAccount(companyId) {
    return {
      externalId: `ext_${uuidv4()}`,
      provider: 'fake-global-bank',
      companyId,
      status: 'active',
      createdAt: new Date().toISOString(),
    };
  },

  simulateDeposit({ accountId, amount, currency }) {
    return {
      externalEventId: `evt_${uuidv4()}`,
      type: 'DEPOSIT_PAID',
      accountId,
      amount,
      currency,
      status: 'confirmed',
      timestamp: new Date().toISOString(),
    };
  },

  simulateWithdrawal({ accountId, amount, currency }) {
    return {
      externalEventId: `evt_${uuidv4()}`,
      type: 'WITHDRAWAL_CREATED',
      accountId,
      amount,
      currency,
      status: 'pending',
      timestamp: new Date().toISOString(),
    };
  },

  simulateConversion({ fromCurrency, toCurrency, amount }) {
    const rates = { BRL_USD: 0.19, USD_BRL: 5.25, USDT_BRL: 5.25, BRL_USDT: 0.19 };
    const key = `${fromCurrency}_${toCurrency}`;
    const rate = rates[key] || 1;
    return {
      externalEventId: `evt_${uuidv4()}`,
      type: 'CONVERSION',
      fromCurrency,
      toCurrency,
      fromAmount: amount,
      toAmount: Math.floor(amount * rate),
      rate,
      timestamp: new Date().toISOString(),
    };
  },
};

module.exports = externalProvider;
