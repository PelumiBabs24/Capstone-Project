import test from 'node:test';
import assert from 'node:assert/strict';
import { DomainError } from '../src/domain/errors.js';
import {
  getTicketTokenSecret,
  signTicketToken,
  verifyTicketToken,
} from '../src/lib/ticketToken.js';

const AUTH_SECRET = 'build-nine-auth-secret-0123456789abcdef';
const TICKET_SECRET = 'build-nine-ticket-secret-0123456789abcdef';
process.env.AUTH_SECRET = AUTH_SECRET;

test('signed ticket tokens contain only a booking reference and issued-at timestamp', () => {
  const token = signTicketToken({
    bookingReference: 'BK-ABC123',
    issuedAt: 1_800_000_000_000,
  }, { secret: TICKET_SECRET });
  const [payloadSegment] = token.split('.');
  const payload = JSON.parse(Buffer.from(payloadSegment, 'base64url').toString('utf8'));

  assert.deepEqual(payload, {
    bookingReference: 'BK-ABC123',
    issuedAt: 1_800_000_000_000,
  });
  assert.deepEqual(verifyTicketToken(token, { secret: TICKET_SECRET }), payload);
});

test('ticket token verification rejects tampering and malformed token payloads', () => {
  const token = signTicketToken({
    bookingReference: 'BK-ABC123',
    issuedAt: 1,
  }, { secret: TICKET_SECRET });
  const [payload, signature] = token.split('.');
  const replacement = signature[0] === 'A' ? 'B' : 'A';

  assert.throws(
    () => verifyTicketToken(`${payload}.${replacement}${signature.slice(1)}`, {
      secret: TICKET_SECRET,
    }),
    (error) => error instanceof DomainError && error.code === 'INVALID',
  );
  assert.throws(
    () => verifyTicketToken('not-a-ticket', { secret: TICKET_SECRET }),
    (error) => error instanceof DomainError && error.code === 'INVALID',
  );
  assert.throws(
    () => signTicketToken({
      bookingReference: 'BK-ABC123',
      issuedAt: 1,
      email: 'private@example.com',
    }, { secret: TICKET_SECRET }),
    (error) => error instanceof DomainError && error.code === 'INVALID',
  );
});

test('ticket signing secrets must be at least 32 bytes and differ from the auth secret', () => {
  assert.throws(
    () => getTicketTokenSecret('too-short'),
    (error) => error instanceof DomainError && error.code === 'CONFIGURATION',
  );
  assert.throws(
    () => getTicketTokenSecret(AUTH_SECRET),
    (error) => error instanceof DomainError && error.code === 'CONFIGURATION',
  );
  assert.equal(getTicketTokenSecret(TICKET_SECRET), TICKET_SECRET);
});
