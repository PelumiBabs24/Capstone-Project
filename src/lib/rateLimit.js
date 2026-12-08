import { DomainError } from '../domain/errors.js';
import { systemClock } from './clock.js';

export const LOGIN_FAILURE_LIMIT = 10;
export const LOGIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;
export const CHECKIN_REQUEST_LIMIT = 120;
export const CHECKIN_REQUEST_WINDOW_MS = 60 * 1000;
export const MAX_TRACKED_RATE_LIMIT_IPS = 10_000;

function clientIp(request) {
  return request?.socket?.remoteAddress ?? 'unknown';
}

function prune(timestamps, cutoff) {
  let firstActive = 0;
  while (firstActive < timestamps.length && timestamps[firstActive] <= cutoff) {
    firstActive += 1;
  }
  if (firstActive > 0) timestamps.splice(0, firstActive);
  return timestamps;
}

function rateLimited(timestamps, windowMs, now) {
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((timestamps[0] + windowMs - now) / 1000),
  );
  return new DomainError(
    'RATE_LIMITED',
    'Too many requests. Please try again later.',
    { retryAfterSeconds },
  );
}

function pruneExpiredBuckets(buckets, windowMs, now) {
  for (const [ip, timestamps] of buckets) {
    prune(timestamps, now - windowMs);
    if (timestamps.length === 0) buckets.delete(ip);
  }
}

function capacityRateLimited(buckets, windowMs, now) {
  let nextExpiry = Infinity;
  for (const timestamps of buckets.values()) {
    nextExpiry = Math.min(nextExpiry, timestamps[0] + windowMs);
  }
  const retryAfterSeconds = Math.max(1, Math.ceil((nextExpiry - now) / 1000));
  return new DomainError(
    'RATE_LIMITED',
    'Rate-limit capacity is temporarily full. Please try again later.',
    { retryAfterSeconds },
  );
}

export function createRateLimiter({
  clock = systemClock,
  loginLimit = LOGIN_FAILURE_LIMIT,
  loginWindowMs = LOGIN_FAILURE_WINDOW_MS,
  checkinLimit = CHECKIN_REQUEST_LIMIT,
  checkinWindowMs = CHECKIN_REQUEST_WINDOW_MS,
  maxTrackedIps = MAX_TRACKED_RATE_LIMIT_IPS,
} = {}) {
  for (const [name, value] of Object.entries({
    loginLimit,
    loginWindowMs,
    checkinLimit,
    checkinWindowMs,
    maxTrackedIps,
  })) {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new TypeError(`${name} must be a positive safe integer`);
    }
  }
  if (!clock || typeof clock.now !== 'function') {
    throw new TypeError('clock must provide now()');
  }

  const loginFailures = new Map();
  const checkinRequests = new Map();

  function activeTimestamps(buckets, ip, windowMs, now) {
    pruneExpiredBuckets(buckets, windowMs, now);
    const timestamps = buckets.get(ip) ?? [];
    prune(timestamps, now - windowMs);
    if (timestamps.length === 0) {
      buckets.delete(ip);
      return [];
    }
    buckets.set(ip, timestamps);
    return timestamps;
  }

  function assertCapacityForNewIp(buckets, ip, windowMs, now) {
    if (!buckets.has(ip) && buckets.size >= maxTrackedIps) {
      throw capacityRateLimited(buckets, windowMs, now);
    }
  }

  return Object.freeze({
    assertLoginAllowed(request) {
      const now = clock.now();
      const ip = clientIp(request);
      const timestamps = activeTimestamps(
        loginFailures,
        ip,
        loginWindowMs,
        now,
      );
      assertCapacityForNewIp(loginFailures, ip, loginWindowMs, now);
      if (timestamps.length >= loginLimit) throw rateLimited(timestamps, loginWindowMs, now);
    },

    recordLoginFailure(request) {
      const now = clock.now();
      const ip = clientIp(request);
      const timestamps = activeTimestamps(loginFailures, ip, loginWindowMs, now);
      assertCapacityForNewIp(loginFailures, ip, loginWindowMs, now);
      timestamps.push(now);
      loginFailures.set(ip, timestamps);
    },

    consumeCheckin(request) {
      const now = clock.now();
      const ip = clientIp(request);
      const timestamps = activeTimestamps(checkinRequests, ip, checkinWindowMs, now);
      assertCapacityForNewIp(checkinRequests, ip, checkinWindowMs, now);
      if (timestamps.length >= checkinLimit) {
        throw rateLimited(timestamps, checkinWindowMs, now);
      }
      timestamps.push(now);
      checkinRequests.set(ip, timestamps);
    },
  });
}
