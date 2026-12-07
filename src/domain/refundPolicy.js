import { DomainError } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function timestamp(value, field) {
  const parsed = value instanceof Date
    ? value.getTime()
    : typeof value === 'number'
      ? value
      : Date.parse(value);
  if (!Number.isFinite(parsed)) {
    throw new DomainError('VALIDATION', `${field} must be a valid time`);
  }
  return parsed;
}

export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new DomainError('VALIDATION', 'amountCents must be a non-negative whole number');
  }

  const eventStart = timestamp(startsAt, 'startsAt');
  const currentTime = timestamp(now, 'now');
  const timeUntilStart = eventStart - currentTime;
  if (timeUntilStart <= 0) {
    throw new DomainError('EVENT_STARTED', 'The event has already started');
  }

  const refundPercent = timeUntilStart >= 7 * DAY_MS
    ? 100
    : timeUntilStart >= 2 * DAY_MS
      ? 50
      : 0;
  return Math.floor(amountCents * refundPercent / 100);
}
