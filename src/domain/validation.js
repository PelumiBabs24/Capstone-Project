// Input rules shared by the Build 1 in-memory store and the Build 4 services.
// Pure functions: they return a clean value or throw a DomainError.

import { DomainError } from './errors.js';

export const MAX_TICKETS_PER_BOOKING = 10;

export function requireText(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('VALIDATION', `${field} is required`);
  }
  return value.trim();
}

export function requireWholeNumber(value, field, min) {
  if (min === undefined) min = 0;
  if (!Number.isInteger(value) || value < min) {
    throw new DomainError('VALIDATION', `${field} must be a whole number of at least ${min}`);
  }
  return value;
}

const ISO_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/;

export function requireDate(value, field) {
  if (typeof value !== 'string') {
    throw new DomainError('VALIDATION', `${field} must be a valid ISO date`);
  }
  const match = ISO_DATE_PATTERN.exec(value);
  const date = new Date(value);
  if (!match || Number.isNaN(date.getTime())) {
    throw new DomainError('VALIDATION', `${field} must be a valid ISO date`);
  }

  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const calendarDate = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day
  ) {
    throw new DomainError('VALIDATION', `${field} must be a real ISO date`);
  }
  return date.toISOString();
}

export function requireQuantity(quantity) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_TICKETS_PER_BOOKING) {
    throw new DomainError(
      'VALIDATION',
      `quantity must be a whole number between 1 and ${MAX_TICKETS_PER_BOOKING}`,
    );
  }
  return quantity;
}

export function seatsLeft(tier) {
  if (!tier || typeof tier !== 'object') {
    throw new DomainError('VALIDATION', 'A valid ticket tier is required');
  }
  const capacity = requireWholeNumber(tier.capacity, 'capacity');
  const sold = requireWholeNumber(tier.sold, 'sold');
  const reserved = requireWholeNumber(tier.reserved ?? 0, 'reserved');
  return capacity - sold - reserved;
}

// The SOLD_OUT error, with a message that says how many seats are left.
export function soldOutError(tier) {
  const left = seatsLeft(tier);
  const message = left <= 0 ? `${tier.name} is sold out` : `Only ${left} ticket(s) left in ${tier.name}`;
  return new DomainError('SOLD_OUT', message, { seatsLeft: Math.max(left, 0) });
}

export function assertSeatsAvailable(tier, quantity) {
  if (seatsLeft(tier) < quantity) throw soldOutError(tier);
}
