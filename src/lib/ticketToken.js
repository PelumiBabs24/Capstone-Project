import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

const MIN_SECRET_BYTES = 32;
const INVALID_TICKET = 'Ticket code is invalid';

function invalidTicket() {
  return new DomainError('INVALID', INVALID_TICKET);
}

export function getTicketTokenSecret(secret = process.env.TICKET_TOKEN_SECRET) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < MIN_SECRET_BYTES) {
    throw new DomainError(
      'CONFIGURATION',
      'TICKET_TOKEN_SECRET must be configured with at least 32 bytes',
    );
  }
  if (secret === process.env.AUTH_SECRET) {
    throw new DomainError('CONFIGURATION', 'TICKET_TOKEN_SECRET must differ from AUTH_SECRET');
  }
  return secret;
}

function validatePayload(payload) {
  if (
    !payload ||
    typeof payload !== 'object' ||
    Array.isArray(payload) ||
    Object.keys(payload).length !== 2 ||
    !Object.hasOwn(payload, 'bookingReference') ||
    !Object.hasOwn(payload, 'issuedAt') ||
    typeof payload.bookingReference !== 'string' ||
    payload.bookingReference.trim() === '' ||
    !Number.isSafeInteger(payload.issuedAt) ||
    payload.issuedAt < 0
  ) {
    throw invalidTicket();
  }
}

function encodePayload(payload) {
  return Buffer.from(JSON.stringify({
    bookingReference: payload.bookingReference,
    issuedAt: payload.issuedAt,
  })).toString('base64url');
}

function sign(encodedPayload, secret) {
  return createHmac('sha256', secret).update(encodedPayload).digest();
}

function decodePayload(segment) {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) throw invalidTicket();
  const decoded = Buffer.from(segment, 'base64url');
  if (decoded.toString('base64url') !== segment) throw invalidTicket();
  let payload;
  try {
    payload = JSON.parse(decoded.toString('utf8'));
  } catch {
    throw invalidTicket();
  }
  validatePayload(payload);
  return payload;
}

export function signTicketToken(payload, { secret = getTicketTokenSecret() } = {}) {
  validatePayload(payload);
  const signingSecret = getTicketTokenSecret(secret);
  const encodedPayload = encodePayload(payload);
  const signature = sign(encodedPayload, signingSecret).toString('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifyTicketToken(token, { secret = getTicketTokenSecret() } = {}) {
  const signingSecret = getTicketTokenSecret(secret);
  if (typeof token !== 'string') throw invalidTicket();
  const segments = token.split('.');
  if (segments.length !== 2 || segments.some((segment) => segment === '')) {
    throw invalidTicket();
  }

  const [encodedPayload, encodedSignature] = segments;
  const payload = decodePayload(encodedPayload);
  if (!/^[A-Za-z0-9_-]+$/.test(encodedSignature)) throw invalidTicket();

  const actualSignature = Buffer.from(encodedSignature, 'base64url');
  const expectedSignature = sign(encodedPayload, signingSecret);
  if (
    actualSignature.toString('base64url') !== encodedSignature ||
    actualSignature.length !== expectedSignature.length ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    throw invalidTicket();
  }
  return payload;
}
