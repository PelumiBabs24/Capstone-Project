import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/http/app.js';
import { Router } from '../src/http/router.js';
import { DomainError } from '../src/domain/errors.js';
import { createRateLimiter } from '../src/lib/rateLimit.js';

async function withServer(server, run) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test('GET /health responds over HTTP with the health payload', async () => {
  const server = createApp();
  await withServer(server, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
  });
});

test('allowed Hoppscotch origin receives CORS headers on normal and error responses', async () => {
  const router = new Router();
  router.get('/api/ok', () => ({ status: 'ok' }));
  const server = createApp({ router });
  await withServer(server, async (baseUrl) => {
    const success = await fetch(`${baseUrl}/api/ok`, {
      headers: { origin: 'https://hoppscotch.io' },
    });
    assert.equal(success.status, 200);
    assert.deepEqual(await success.json(), { status: 'ok' });
    assert.equal(success.headers.get('access-control-allow-origin'), 'https://hoppscotch.io');
    assert.equal(success.headers.get('vary'), 'Origin');
    assert.equal(success.headers.get('access-control-allow-credentials'), null);

    const error = await fetch(`${baseUrl}/api/missing`, {
      headers: { origin: 'https://hoppscotch.io' },
    });
    assert.equal(error.status, 404);
    assert.equal(error.headers.get('access-control-allow-origin'), 'https://hoppscotch.io');
    assert.equal(error.headers.get('vary'), 'Origin');
    assert.deepEqual((await error.json()).error, {
      code: 'NOT_FOUND',
      message: 'API route not found',
    });
  });
});

test('Scalar API Client origin receives its matching CORS headers', async () => {
  const server = createApp();
  await withServer(server, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`, {
      headers: { origin: 'https://client.scalar.com' },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), 'https://client.scalar.com');
    assert.equal(response.headers.get('vary'), 'Origin');
    assert.equal(response.headers.get('access-control-allow-methods'), 'GET, POST, DELETE, OPTIONS');
    assert.equal(response.headers.get('access-control-allow-headers'), 'Content-Type, Authorization');
    assert.equal(response.headers.get('access-control-allow-credentials'), null);
  });
});

test('unapproved origins do not receive Access-Control-Allow-Origin', async () => {
  const server = createApp();
  await withServer(server, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`, {
      headers: { origin: 'https://example.com' },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
    assert.equal(response.headers.get('vary'), 'Origin');
  });
});

test('OPTIONS preflight returns 204 with only the configured methods and headers', async () => {
  const server = createApp();
  await withServer(server, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/events`, {
      method: 'OPTIONS',
      headers: {
        origin: 'https://hoppscotch.io',
        'content-type': 'application/json',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,authorization',
      },
      body: '{invalid-json',
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), 'https://hoppscotch.io');
    assert.equal(response.headers.get('access-control-allow-methods'), 'GET, POST, DELETE, OPTIONS');
    assert.equal(response.headers.get('access-control-allow-headers'), 'Content-Type, Authorization');
    assert.equal(response.headers.get('vary'), 'Origin');
    assert.equal(response.headers.get('access-control-allow-credentials'), null);
    assert.equal(await response.text(), '');
  });
});

test('createApp preserves a supplied health route', async () => {
  const router = new Router();
  router.get('/health', () => ({ status: 'custom-ok' }));
  const server = createApp({ router });
  await withServer(server, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`);
    assert.deepEqual(await response.json(), { status: 'custom-ok' });
  });
});

test('unknown API routes return a JSON 404 error without a stack trace', async () => {
  const server = createApp();
  await withServer(server, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/missing`);
    const payload = await response.json();
    assert.equal(response.status, 404);
    assert.deepEqual(Object.keys(payload.error).sort(), ['code', 'message']);
    assert.equal(payload.error.code, 'NOT_FOUND');
    assert.equal(JSON.stringify(payload).includes('stack'), false);
  });
});

test('malformed JSON returns a JSON 400 error', async () => {
  const server = createApp();
  await withServer(server, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: { code: 'BAD_REQUEST', message: 'Request body contains invalid JSON' },
    });
  });
});

test('login and check-in rate limits return Retry-After headers', async () => {
  let now = 1000;
  const rateLimiter = createRateLimiter({
    clock: { now: () => now },
    loginLimit: 1,
    loginWindowMs: 15_000,
    checkinLimit: 1,
    checkinWindowMs: 60_000,
  });
  const router = new Router();
  router.post('/api/checkin', () => ({ accepted: true }));
  const server = createApp({
    router,
    rateLimiter,
    authService: {
      signup: async () => ({}),
      login: async () => {
        throw new DomainError('INVALID_CREDENTIALS', 'Email or password is incorrect');
      },
      getCurrentUser: async () => ({}),
    },
  });

  await withServer(server, async (baseUrl) => {
    const login = () => fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'person@example.com', password: 'bad-password' }),
    });
    assert.equal((await login()).status, 401);
    const blockedLogin = await login();
    assert.equal(blockedLogin.status, 429);
    assert.equal(blockedLogin.headers.get('retry-after'), '15');

    const malformedCheckin = await fetch(`${baseUrl}/api/checkin`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{invalid',
    });
    assert.equal(malformedCheckin.status, 400);

    const blockedCheckin = await fetch(`${baseUrl}/api/checkin`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(blockedCheckin.status, 429);
    assert.equal(blockedCheckin.headers.get('retry-after'), '60');
    assert.equal(now, 1000);
  });
});

test('serves a public file and rejects paths that escape public/', async () => {
  const server = createApp();
  await withServer(server, async (baseUrl) => {
    const indexResponse = await fetch(`${baseUrl}/`);
    assert.equal(indexResponse.status, 200);
    assert.match(await indexResponse.text(), /Event Ticketing/);

    const escapeResponse = await fetch(`${baseUrl}/..%2fpackage.json`);
    assert.equal(escapeResponse.status, 404);
  });
});
