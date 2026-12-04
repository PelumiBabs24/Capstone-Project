import test from 'node:test';
import assert from 'node:assert/strict';
import { Router } from '../src/http/router.js';

test('matches routes by HTTP method and path parameters', () => {
  const router = new Router();
  const handler = () => 'matched';
  router.get('/events/:eventId/tiers/:tierId', handler);

  const result = router.match('GET', '/events/event-1/tiers/tier-2?view=full');
  assert.equal(result.handler, handler);
  assert.deepEqual(result.params, { eventId: 'event-1', tierId: 'tier-2' });
  assert.equal(router.match('POST', '/events/event-1/tiers/tier-2'), undefined);
  assert.equal(router.match('GET', '/events/event-1'), undefined);
});

test('decodes route parameters and safely declines malformed encoding', () => {
  const router = new Router();
  router.get('/events/:eventId', () => undefined);
  assert.deepEqual(router.match('GET', '/events/event%20one').params, { eventId: 'event one' });
  assert.equal(router.match('GET', '/events/%E0%A4%A'), undefined);
});

test('rejects invalid and duplicate route registrations', () => {
  const router = new Router();
  assert.throws(() => router.get('events', () => undefined), { code: 'VALIDATION' });
  assert.throws(() => router.get('/events', null), { code: 'VALIDATION' });
  router.get('/events', () => undefined);
  assert.throws(() => router.get('/events', () => undefined), { code: 'VALIDATION' });
});
