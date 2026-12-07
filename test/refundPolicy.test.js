import test from 'node:test';
import assert from 'node:assert/strict';
import { DomainError } from '../src/domain/errors.js';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { createClock } from '../src/lib/clock.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const startsAt = Date.UTC(2027, 5, 15, 17);
const amountCents = 1001;

test('refund policy assigns exact seven-day and two-day boundaries to the better tier', () => {
  assert.equal(calculateRefund({
    amountCents,
    startsAt,
    now: startsAt - 7 * DAY_MS,
  }), amountCents);
  assert.equal(calculateRefund({
    amountCents,
    startsAt,
    now: startsAt - 2 * DAY_MS,
  }), Math.floor(amountCents / 2));
});

test('refund policy applies the lower tier just inside each boundary', () => {
  assert.equal(calculateRefund({
    amountCents,
    startsAt,
    now: startsAt - (7 * DAY_MS - 60 * 60 * 1000),
  }), Math.floor(amountCents / 2));
  assert.equal(calculateRefund({
    amountCents,
    startsAt,
    now: startsAt - (2 * DAY_MS - 60 * 60 * 1000),
  }), 0);
});

test('refund policy rejects started events and invalid money or timestamps', () => {
  assert.throws(
    () => calculateRefund({ amountCents, startsAt, now: startsAt }),
    (error) => error instanceof DomainError && error.code === 'EVENT_STARTED',
  );
  assert.throws(
    () => calculateRefund({ amountCents: 1.5, startsAt, now: startsAt - DAY_MS }),
    { code: 'VALIDATION' },
  );
  assert.throws(
    () => calculateRefund({ amountCents, startsAt: 'not-a-date', now: startsAt }),
    { code: 'VALIDATION' },
  );
});

test('injectable clock reads a controlled timestamp', () => {
  const clock = createClock(() => new Date(startsAt));
  assert.equal(clock.now(), startsAt);
});
