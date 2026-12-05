import test from 'node:test';
import assert from 'node:assert/strict';
import { DomainError } from '../src/services/domain/errors.js';
import {
  BOOKING_STATES,
  assertTransition,
  canTransition,
} from '../src/services/domain/bookingStateMachine.js';

const allowed = [
  ['pending', 'paid'],
  ['pending', 'cancelled'],
  ['paid', 'checked_in'],
  ['paid', 'refunded'],
  ['paid', 'cancelled'],
];

test('allows every defined booking transition', () => {
  for (const [from, to] of allowed) {
    assert.equal(canTransition(from, to), true);
    assert.doesNotThrow(() => assertTransition(from, to));
  }
});

test('rejects every other move between defined states', () => {
  for (const from of BOOKING_STATES) {
    for (const to of BOOKING_STATES) {
      if (allowed.some(([allowedFrom, allowedTo]) => allowedFrom === from && allowedTo === to)) {
        continue;
      }
      assert.equal(canTransition(from, to), false, `${from} -> ${to}`);
      assert.throws(
        () => assertTransition(from, to),
        (error) => error instanceof DomainError && error.code === 'INVALID_TRANSITION',
        `${from} -> ${to} should be rejected`,
      );
    }
  }
});

test('rejects unknown booking states', () => {
  assert.equal(canTransition('unknown', 'paid'), false);
  assert.equal(canTransition('toString', 'paid'), false);
  assert.equal(canTransition('constructor', 'paid'), false);
  assert.throws(
    () => assertTransition('pending', 'unknown'),
    (error) => error instanceof DomainError && error.code === 'INVALID_TRANSITION',
  );
});
