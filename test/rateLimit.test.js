import test from 'node:test';
import assert from 'node:assert/strict';
import { DomainError } from '../src/domain/errors.js';
import {
  createRateLimiter,
} from '../src/lib/rateLimit.js';

function request(ip) {
  return { socket: { remoteAddress: ip } };
}

test('login failures are counted per IP and expire at the 15-minute window', () => {
  let now = 1000;
  const limiter = createRateLimiter({
    clock: { now: () => now },
    loginLimit: 2,
    loginWindowMs: 1000,
  });
  const firstIp = request('192.0.2.1');

  limiter.assertLoginAllowed(firstIp);
  limiter.recordLoginFailure(firstIp);
  limiter.recordLoginFailure(firstIp);
  assert.throws(
    () => limiter.assertLoginAllowed(firstIp),
    (error) => error instanceof DomainError &&
      error.code === 'RATE_LIMITED' &&
      error.details.retryAfterSeconds === 1,
  );
  limiter.assertLoginAllowed(request('192.0.2.2'));

  now += 1000;
  limiter.assertLoginAllowed(firstIp);
});

test('check-in requests have an independent per-IP limit', () => {
  const limiter = createRateLimiter({
    clock: { now: () => 10_000 },
    checkinLimit: 2,
    checkinWindowMs: 60_000,
  });
  const firstIp = request('192.0.2.10');

  limiter.consumeCheckin(firstIp);
  limiter.consumeCheckin(firstIp);
  assert.throws(
    () => limiter.consumeCheckin(firstIp),
    (error) => error instanceof DomainError &&
      error.code === 'RATE_LIMITED' &&
      error.details.retryAfterSeconds === 60,
  );
  assert.doesNotThrow(() => limiter.consumeCheckin(request('192.0.2.11')));
});

test('default request ceilings allow ten failed logins and 120 check-in requests', () => {
  const limiter = createRateLimiter({ clock: { now: () => 10_000 } });
  const ip = request('192.0.2.20');

  for (let attempt = 0; attempt < 10; attempt += 1) {
    limiter.assertLoginAllowed(ip);
    limiter.recordLoginFailure(ip);
  }
  assert.throws(() => limiter.assertLoginAllowed(ip), { code: 'RATE_LIMITED' });

  for (let attempt = 0; attempt < 120; attempt += 1) {
    limiter.consumeCheckin(ip);
  }
  assert.throws(() => limiter.consumeCheckin(ip), { code: 'RATE_LIMITED' });
});

test('stale IP buckets are reclaimed to make room for new clients', () => {
  let now = 1000;
  const limiter = createRateLimiter({
    clock: { now: () => now },
    loginLimit: 2,
    loginWindowMs: 1000,
    maxTrackedIps: 1,
  });
  const firstIp = request('192.0.2.30');
  limiter.assertLoginAllowed(firstIp);
  limiter.recordLoginFailure(firstIp);
  now += 1000;

  const secondIp = request('192.0.2.31');
  assert.doesNotThrow(() => limiter.assertLoginAllowed(secondIp));
  limiter.recordLoginFailure(secondIp);
  assert.throws(() => limiter.assertLoginAllowed(firstIp), { code: 'RATE_LIMITED' });
});

test('capacity handling keeps active clients limited and rejects excess IP buckets safely', () => {
  let now = 1000;
  const limiter = createRateLimiter({
    clock: { now: () => now },
    checkinLimit: 1,
    checkinWindowMs: 5000,
    maxTrackedIps: 2,
  });
  const firstIp = request('192.0.2.40');
  const secondIp = request('192.0.2.41');
  limiter.consumeCheckin(firstIp);
  limiter.consumeCheckin(secondIp);

  assert.throws(
    () => limiter.consumeCheckin(request('192.0.2.42')),
    (error) => error.code === 'RATE_LIMITED' && error.details.retryAfterSeconds === 5,
  );
  assert.throws(
    () => limiter.consumeCheckin(firstIp),
    (error) => error.code === 'RATE_LIMITED' && error.details.retryAfterSeconds === 5,
  );

  now += 5000;
  assert.doesNotThrow(() => limiter.consumeCheckin(request('192.0.2.42')));
});
