import { DomainError } from '../domain/errors.js';

export const MOCK_PAYMENT_SUCCESS_TOKEN = 'mock-success';
export const MOCK_PAYMENT_DECLINE_TOKEN = 'mock-decline';

export function createMockPaymentGateway() {
  return {
    async charge({ paymentToken } = {}) {
      if (paymentToken === MOCK_PAYMENT_SUCCESS_TOKEN) return { status: 'succeeded' };
      if (paymentToken === MOCK_PAYMENT_DECLINE_TOKEN) return { status: 'declined' };
      throw new DomainError(
        'VALIDATION',
        `paymentToken must be "${MOCK_PAYMENT_SUCCESS_TOKEN}" or "${MOCK_PAYMENT_DECLINE_TOKEN}"`,
      );
    },
  };
}