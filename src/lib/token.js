import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

export const USER_ROLES = Object.freeze(['attendee', 'organizer', 'staff']);
export const TOKEN_TTL_SECONDS = 60 * 60;
const MIN_SECRET_BYTES = 32;

function authenticationError() {
  return new DomainError('UNAUTHENTICATED', 'A valid bearer token is required');
}

export function getAuthSecret(secret = process.env.AUTH_SECRET) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < MIN_SECRET_BYTES) {
    throw new DomainError(
      'CONFIGURATION',
      'AUTH_SECRET must be configured with at least 32 bytes',
    );
  }
  return secret;
}

function encodeJson(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function sign(input, secret) {
  return createHmac('sha256', secret).update(input).digest();
}

export function signToken(user, {
  secret = getAuthSecret(),
  expiresInSeconds = TOKEN_TTL_SECONDS,
  now = Date.now(),
} = {}) {
  if (!user || typeof user.id !== 'string' || !USER_ROLES.includes(user.role)) {
    throw new TypeError('A user id and valid role are required to sign a token');
  }
  if (!Number.isInteger(expiresInSeconds) || expiresInSeconds < 1) {
    throw new TypeError('expiresInSeconds must be a positive whole number');
  }

  const issuedAt = Math.floor(now / 1000);
  const header = encodeJson({ alg: 'HS256', typ: 'JWT' });
  const payload = encodeJson({
    sub: user.id,
    role: user.role,
    iat: issuedAt,
    exp: issuedAt + expiresInSeconds,
  });
  const signingInput = `${header}.${payload}`;
  const signature = sign(signingInput, getAuthSecret(secret)).toString('base64url');
  return `${signingInput}.${signature}`;
}

function decodeSegment(segment) {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) throw authenticationError();
  const decoded = Buffer.from(segment, 'base64url');
  if (decoded.toString('base64url') !== segment) throw authenticationError();
  try {
    return JSON.parse(decoded.toString('utf8'));
  } catch {
    throw authenticationError();
  }
}

export function verifyToken(token, { secret = getAuthSecret(), now = Date.now() } = {}) {
  if (typeof token !== 'string') throw authenticationError();
  const segments = token.split('.');
  if (segments.length !== 3 || segments.some((segment) => segment === '')) {
    throw authenticationError();
  }

  const [encodedHeader, encodedPayload, encodedSignature] = segments;
  const header = decodeSegment(encodedHeader);
  const payload = decodeSegment(encodedPayload);
  if (!header || header.alg !== 'HS256' || header.typ !== 'JWT') throw authenticationError();
  if (
    !payload ||
    typeof payload.sub !== 'string' ||
    payload.sub.trim() === '' ||
    !USER_ROLES.includes(payload.role) ||
    !Number.isSafeInteger(payload.iat) ||
    !Number.isSafeInteger(payload.exp) ||
    payload.iat > Math.floor(now / 1000) ||
    payload.exp <= Math.floor(now / 1000) ||
    payload.exp <= payload.iat
  ) throw authenticationError();

  const actualSignature = Buffer.from(encodedSignature, 'base64url');
  const expectedSignature = sign(`${encodedHeader}.${encodedPayload}`, getAuthSecret(secret));
  if (
    actualSignature.toString('base64url') !== encodedSignature ||
    actualSignature.length !== expectedSignature.length ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) throw authenticationError();

  return payload;
}
