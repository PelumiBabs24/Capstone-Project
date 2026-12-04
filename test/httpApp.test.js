import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/http/app.js';
import { Router } from '../src/http/router.js';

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
