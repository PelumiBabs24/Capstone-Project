import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DomainError } from '../domain/errors.js';
import { Router } from './router.js';
import { registerApiRoutes } from './apiRoutes.js';
import { registerAuthRoutes } from '../routes/auth.js';
import { openApiDocument } from './openapi.js';
import { applySecurityHeaders } from './securityHeaders.js';
import { createRateLimiter } from '../lib/rateLimit.js';

const DEFAULT_PUBLIC_DIR = fileURLToPath(new URL('../../public/', import.meta.url));
const MAX_JSON_BODY_BYTES = 1024 * 1024;
const ALLOWED_ORIGINS = new Set([
  'https://hoppscotch.io',
  'https://client.scalar.com',
]);
const MIME_TYPES = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.txt', 'text/plain; charset=utf-8'],
]);

function writeJson(response, statusCode, body) {
  response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

function applyCorsHeaders(request, response) {
  response.setHeader('Vary', 'Origin');
  const origin = request.headers.origin;
  if (!ALLOWED_ORIGINS.has(origin)) return;

  response.setHeader('Access-Control-Allow-Origin', origin);
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function errorStatus(error) {
  if (error.code === 'BAD_REQUEST' || error.code === 'VALIDATION') return 400;
  if (error.code === 'INVALID') return 400;
  if (
    error.code === 'UNAUTHENTICATED' ||
    error.code === 'INVALID_CREDENTIALS'
  ) return 401;
  if (error.code === 'EMAIL_TAKEN' || error.code === 'ORGANIZER_ALREADY_EXISTS') return 409;
  if (error.code === 'FORBIDDEN') return 403;
  if (error.code === 'NOT_FOUND') return 404;
  if (error.code === 'RATE_LIMITED') return 429;
  if (error.code === 'PAYLOAD_TOO_LARGE') return 413;
  if (error.code === 'PAYMENT_DECLINED') return 402;
  if (
    error.code === 'SOLD_OUT' ||
    error.code === 'NOT_SOLD_OUT' ||
    error.code === 'ALREADY_ON_WAITLIST' ||
    error.code === 'OFFER_EXPIRED' ||
    error.code === 'BOOKING_EXPIRED' ||
    error.code === 'EVENT_STARTED' ||
    error.code === 'INVALID_STATE' ||
    error.code === 'INVALID_TRANSITION' ||
    error.code === 'CANCELLED' ||
    error.code === 'REFUNDED' ||
    error.code === 'WRONG_EVENT' ||
    error.code === 'NOT_PAID' ||
    error.code === 'DUPLICATE_CHECKIN'
  ) return 409;
  if (error.code === 'REFUND_FAILED') return 502;
  return 500;
}

function writeError(response, error) {
  const isDomainError = error instanceof DomainError;
  const code = isDomainError ? error.code : 'INTERNAL_SERVER_ERROR';
  const message = isDomainError ? error.message : 'Internal server error';
  if (!isDomainError) console.error(error);
  const errorBody = { code, message };
  if (code === 'DUPLICATE_CHECKIN') {
    errorBody.details = { checkedAt: error.details.checkedAt };
  }
  const headers = { 'content-type': 'application/json; charset=utf-8' };
  if (
    code === 'RATE_LIMITED' &&
    Number.isSafeInteger(error.details.retryAfterSeconds)
  ) {
    headers['retry-after'] = String(error.details.retryAfterSeconds);
  }
  response.writeHead(isDomainError ? errorStatus(error) : 500, headers);
  response.end(JSON.stringify({ error: errorBody }));
}

async function readJsonBody(request) {
  const contentType = request.headers['content-type'] ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) return undefined;

  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > MAX_JSON_BODY_BYTES) {
      throw new DomainError('PAYLOAD_TOO_LARGE', 'JSON request body is too large');
    }
    chunks.push(chunk);
  }
  if (bytes === 0) return undefined;

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new DomainError('BAD_REQUEST', 'Request body contains invalid JSON');
  }
}

function isWithinDirectory(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

async function serveStatic(request, response, pathname, publicDir) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    throw new DomainError('BAD_REQUEST', 'Invalid URL path');
  }
  if (decodedPath.includes('\0') || decodedPath.includes('\\')) {
    throw new DomainError('NOT_FOUND', 'File not found');
  }

  const root = await realpath(publicDir);
  const requestedPath = decodedPath === '/' ? '/index.html' : decodedPath;
  const target = path.resolve(root, `.${requestedPath}`);
  if (!isWithinDirectory(root, target)) {
    throw new DomainError('NOT_FOUND', 'File not found');
  }

  let actualPath;
  try {
    actualPath = await realpath(target);
    if (!isWithinDirectory(root, actualPath)) {
      throw new DomainError('NOT_FOUND', 'File not found');
    }
    const metadata = await stat(actualPath);
    if (!metadata.isFile()) throw new DomainError('NOT_FOUND', 'File not found');
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new DomainError('NOT_FOUND', 'File not found');
  }

  const contents = await readFile(actualPath);
  const headers = {
    'content-type': MIME_TYPES.get(path.extname(actualPath).toLowerCase()) ?? 'application/octet-stream',
    'content-length': contents.length,
    'x-content-type-options': 'nosniff',
  };
  response.writeHead(200, headers);
  response.end(request.method === 'HEAD' ? undefined : contents);
}

export function createApp({
  router = new Router(),
  publicDir = DEFAULT_PUBLIC_DIR,
  eventService,
  bookingService,
  waitlistService,
  authService,
  checkinService,
  rateLimiter = createRateLimiter(),
} = {}) {
  if (!(router instanceof Router)) {
    throw new DomainError('VALIDATION', 'router must be a Router');
  }
  if (eventService || bookingService) {
    if (!eventService || !bookingService) {
      throw new DomainError('VALIDATION', 'eventService and bookingService are both required');
    }
    registerApiRoutes(router, {
      eventService,
      bookingService,
      waitlistService,
      checkinService,
      rateLimiter,
    });
  }
  if (authService) registerAuthRoutes(router, authService, rateLimiter);
  if (!router.hasRoute('GET', '/openapi.json')) {
    router.get('/openapi.json', () => openApiDocument);
  }
  if (!router.hasRoute('GET', '/health')) {
    router.get('/health', () => ({ status: 'ok' }));
  }

  return createServer(async (request, response) => {
    applySecurityHeaders(response);
    applyCorsHeaders(request, response);
    if (request.method === 'OPTIONS') {
      response.writeHead(204);
      response.end();
      return;
    }

    try {
      const url = new URL(request.url, 'http://localhost');
      if (request.method === 'POST' && url.pathname === '/api/checkin') {
        rateLimiter.consumeCheckin(request);
      }
      const body = await readJsonBody(request);
      const match = router.match(request.method, url.pathname);
      if (match) {
        const result = await match.handler({
          request,
          params: match.params,
          body,
          url,
        });
        if (
          result &&
          typeof result === 'object' &&
          Object.hasOwn(result, 'body') &&
          Number.isInteger(result.statusCode)
        ) {
          response.writeHead(result.statusCode, result.headers ?? { 'content-type': 'application/json; charset=utf-8' });
          response.end(
            typeof result.body === 'string' || Buffer.isBuffer(result.body)
              ? result.body
              : JSON.stringify(result.body),
          );
          return;
        }
        writeJson(response, 200, result ?? null);
        return;
      }

      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        throw new DomainError('NOT_FOUND', 'API route not found');
      }
      if (request.method === 'GET' || request.method === 'HEAD') {
        await serveStatic(request, response, url.pathname, publicDir);
        return;
      }
      throw new DomainError('NOT_FOUND', 'Route not found');
    } catch (error) {
      if (!response.headersSent) writeError(response, error);
      else response.destroy();
    }
  });
}
