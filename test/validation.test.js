import test from 'node:test';
import assert from 'node:assert/strict';
import { DomainError } from '../src/domain/errors.js';
import { filterEvents } from '../src/domain/eventSearch.js';
import {
  assertSeatsAvailable,
  requireDate,
  requireQuantity,
  requireText,
  requireWholeNumber,
  seatsLeft,
  soldOutError,
} from '../src/domain/validation.js';
import { addTier, bookTickets, createEvent, createStore } from '../src/domain/inventory.js';

function expectCode(action, code) {
  assert.throws(action, (error) => error instanceof DomainError && error.code === code);
}

test('requireText trims valid text and rejects missing or blank values', () => {
  assert.equal(requireText('  General  ', 'name'), 'General');
  for (const value of [undefined, null, '', '  ']) {
    expectCode(() => requireText(value, 'name'), 'VALIDATION');
  }
});

test('requireWholeNumber accepts integers and rejects decimals or values below the minimum', () => {
  assert.equal(requireWholeNumber(0, 'priceCents'), 0);
  assert.equal(requireWholeNumber(3, 'capacity', 1), 3);
  for (const value of [2.5, 0, -1]) {
    expectCode(() => requireWholeNumber(value, 'capacity', 1), 'VALIDATION');
  }
});

test('requireDate accepts ISO dates and date-times and rejects invalid values', () => {
  assert.equal(requireDate('2026-12-05', 'startsAt'), '2026-12-05T00:00:00.000Z');
  assert.equal(
    requireDate('2026-12-05T17:00:00.000Z', 'startsAt'),
    '2026-12-05T17:00:00.000Z',
  );
  for (const value of [undefined, null, 123, 'not-a-date', '2026-02-30']) {
    expectCode(() => requireDate(value, 'startsAt'), 'VALIDATION');
  }
});

test('requireQuantity accepts one through ten and rejects values outside that range', () => {
  assert.equal(requireQuantity(1), 1);
  assert.equal(requireQuantity(10), 10);
  for (const value of [0, -1, 1.5, 11]) {
    expectCode(() => requireQuantity(value), 'VALIDATION');
  }
});

test('available seats subtract sold and waitlist-reserved inventory', () => {
  assert.equal(seatsLeft({ capacity: 10, sold: 4, reserved: 3 }), 3);
  assert.equal(seatsLeft({ capacity: 10, sold: 4 }), 6);
});

test('soldOutError reports the remaining-seat detail and assertSeatsAvailable rejects shortages', () => {
  const tier = { name: 'General', capacity: 5, sold: 2, reserved: 2 };
  const error = soldOutError(tier);
  assert.equal(error.code, 'SOLD_OUT');
  assert.deepEqual(error.details, { seatsLeft: 1 });
  assert.equal(error.message, 'Only 1 ticket(s) left in General');
  assert.throws(
    () => assertSeatsAvailable(tier, 2),
    (caught) => caught instanceof DomainError && caught.code === 'SOLD_OUT',
  );
  assert.doesNotThrow(() => assertSeatsAvailable(tier, 1));
});

test('inventory reuses shared rules and its exported seat count includes reservations', () => {
  const store = createStore();
  const event = createEvent(store, {
    title: 'Validation event',
    city: 'Lagos',
    startsAt: '2026-12-05',
    organizerId: 'organizer-1',
  });
  const tier = addTier(store, event.id, {
    name: '  General  ',
    priceCents: 2500,
    capacity: 5,
  });
  bookTickets(store, tier.id, 'attendee-1', 2);
  tier.reserved = 1;

  assert.equal(tier.name, 'General');
  assert.equal(seatsLeft(tier), 2);
  expectCode(
    () => addTier(store, event.id, { name: 'Invalid price', priceCents: 1.5, capacity: 2 }),
    'VALIDATION',
  );
  expectCode(
    () => addTier(store, event.id, { name: 'Invalid capacity', priceCents: 100, capacity: 0 }),
    'VALIDATION',
  );
});

test('event search uses the shared reservation-aware seat calculation', () => {
  const events = [
    {
      id: 'reserved',
      title: 'Reserved seats',
      tiers: [{ priceCents: 100, capacity: 4, sold: 2, reserved: 2 }],
    },
    {
      id: 'available',
      title: 'Available seats',
      tiers: [{ priceCents: 100, capacity: 4, sold: 2, reserved: 1 }],
    },
  ];
  assert.deepEqual(filterEvents(events, { onlyAvailable: true }).map(({ id }) => id), ['available']);
});