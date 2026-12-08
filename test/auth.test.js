import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createApp } from '../src/http/app.js';
import { DomainError } from '../src/domain/errors.js';
import { hashPassword, verifyPassword } from '../src/lib/password.js';
import { getAuthSecret, signToken, verifyToken } from '../src/lib/token.js';
import { MemoryRepository } from '../src/repositories/memory.js';
import { createAuthService } from '../src/services/authService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';

const TEST_SECRET = 'build-seven-test-secret-0123456789abcdef';
process.env.AUTH_SECRET = TEST_SECRET;

function expectUnauthenticated(action) {
  assert.throws(action, (error) => error instanceof DomainError && error.code === 'UNAUTHENTICATED');
}

async function withApi(run) {
  const repository = new MemoryRepository();
  const server = createApp({
    eventService: createEventService(repository),
    bookingService: createBookingService(repository, createMockPaymentGateway()),
    authService: createAuthService(repository),
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function headers(token, body) {
  return {
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  };
}

async function request(baseUrl, route, { method = 'GET', token, body } = {}) {
  return fetch(`${baseUrl}${route}`, {
    method,
    headers: headers(token, body),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function signup(baseUrl, email, role = 'attendee') {
  const response = await request(baseUrl, '/api/auth/signup', {
    method: 'POST',
    body: { email, password: 'correct horse battery staple', role },
  });
  assert.equal(response.status, 201);
  return response.json();
}

test('password hashes use a per-password random salt and reject malformed hashes', async () => {
  const firstHash = await hashPassword('a secure password');
  const secondHash = await hashPassword('a secure password');
  assert.notEqual(firstHash, secondHash);
  assert.equal(await verifyPassword('a secure password', firstHash), true);
  assert.equal(await verifyPassword('wrong password', firstHash), false);
  assert.equal(await verifyPassword('a secure password', 'not-a-hash'), false);
  assert.equal(await verifyPassword('a secure password', firstHash.replace('$16384$', '$999999$')), false);
});

test('HS256 tokens verify, reject tampering and malformed or unsupported tokens, and expire', () => {
  const user = { id: 'user-1', role: 'attendee' };
  const token = signToken(user, { secret: TEST_SECRET });
  assert.equal(verifyToken(token, { secret: TEST_SECRET }).sub, user.id);
  expectUnauthenticated(() => verifyToken(`${token}x`, { secret: TEST_SECRET }));
  expectUnauthenticated(() => verifyToken('malformed', { secret: TEST_SECRET }));
  const expired = signToken(user, {
    secret: TEST_SECRET,
    now: Date.now() - 10_000,
    expiresInSeconds: 1,
  });
  expectUnauthenticated(() => verifyToken(expired, { secret: TEST_SECRET }));
  expectUnauthenticated(() => verifyToken(makeToken({ alg: 'HS512' }, {}, TEST_SECRET), {
    secret: TEST_SECRET,
  }));
  assert.throws(() => getAuthSecret(''), { code: 'CONFIGURATION' });
  assert.throws(() => signToken(user, { secret: '' }), { code: 'CONFIGURATION' });
});

test('signup normalizes email, defaults role, and never returns stored password data', async () => {
  await withApi(async (baseUrl) => {
    const response = await request(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: '  Ada@Example.com ', password: 'password8' },
    });
    assert.equal(response.status, 201);
    const result = await response.json();
    assert.deepEqual(result.user, { id: result.user.id, email: 'ada@example.com', role: 'attendee' });
    assert.equal(typeof result.token, 'string');
    assert.equal(JSON.stringify(result).includes('password'), false);
    assert.equal(JSON.stringify(result).includes('passwordHash'), false);

    const repository = new MemoryRepository();
    const service = createAuthService(repository);
    await service.signup({ email: 'stored@example.com', password: 'password8' });
    const stored = await repository.findUserByEmail('stored@example.com');
    assert.notEqual(stored.passwordHash, 'password8');
    assert.equal(Object.hasOwn(await repository.findUserById(stored.id), 'passwordHash'), false);
  });
});

test('signup and login reject null request bodies and accept valid credentials', async () => {
  await withApi(async (baseUrl) => {
    for (const route of ['/api/auth/signup', '/api/auth/login']) {
      const response = await request(baseUrl, route, { method: 'POST', body: null });
      assert.equal(response.status, 400);
      assert.deepEqual((await response.json()).error, {
        code: 'VALIDATION',
        message: 'Request body must be a JSON object',
      });
    }

    const signupResponse = await request(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'valid@example.com', password: 'password8' },
    });
    assert.equal(signupResponse.status, 201);
    const signupResult = await signupResponse.json();
    assert.equal(signupResult.user.email, 'valid@example.com');
    assert.equal(typeof signupResult.token, 'string');

    const loginResponse = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'valid@example.com', password: 'password8' },
    });
    assert.equal(loginResponse.status, 200);
    const loginResult = await loginResponse.json();
    assert.deepEqual(loginResult.user, signupResult.user);
    assert.equal(typeof loginResult.token, 'string');
  });
});

test('public signup always creates attendees and ignores client role requests', async () => {
  await withApi(async (baseUrl) => {
    for (const [email, role] of [
      ['organizer@example.com', 'organizer'],
      ['staff@example.com', 'staff'],
      ['admin@example.com', 'admin'],
    ]) {
      const response = await request(baseUrl, '/api/auth/signup', {
        method: 'POST',
        body: { email, password: 'password8', role },
      });
      assert.equal(response.status, 201);
      assert.equal((await response.json()).user.role, 'attendee', `${role} request`);
    }

    for (const invalidBody of [
      { email: 'not-an-email', password: 'password8' },
      { email: 'valid@example.com', password: 'short' },
    ]) {
      const invalid = await request(baseUrl, '/api/auth/signup', {
        method: 'POST',
        body: invalidBody,
      });
      assert.equal(invalid.status, 400);
      assert.equal((await invalid.json()).error.code, 'VALIDATION');
    }

    await signup(baseUrl, 'taken@example.com');
    const duplicate = await request(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'TAKEN@example.com', password: 'password8' },
    });
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json()).error.code, 'EMAIL_TAKEN');
  });
});

test('first organizer provisioning is operator-only service work and succeeds only once', async () => {
  const repository = new MemoryRepository();
  const authService = createAuthService(repository);
  const first = await authService.provisionFirstOrganizer({
    email: 'operator-created@example.com',
    password: 'a-private-password',
  });
  assert.equal(first.role, 'organizer');
  const stored = await repository.findUserByEmail(first.email);
  assert.notEqual(stored.passwordHash, 'a-private-password');
  assert.equal(await verifyPassword('a-private-password', stored.passwordHash), true);
  await assert.rejects(
    () => authService.provisionFirstOrganizer({
      email: 'second-organizer@example.com',
      password: 'another-private-password',
    }),
    (error) => error.code === 'ORGANIZER_ALREADY_EXISTS',
  );
});

test('organizer provisioning has no public HTTP endpoint', async () => {
  await withApi(async (baseUrl) => {
    const response = await request(baseUrl, '/api/auth/provision-organizer', {
      method: 'POST',
      body: { email: 'untrusted@example.com', password: 'untrusted-password' },
    });
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error.code, 'NOT_FOUND');
  });
});

test('login hides whether the email or password was wrong and /me returns only safe data', async () => {
  await withApi(async (baseUrl) => {
    await signup(baseUrl, 'ada@example.com');
    const correct = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'ADA@example.com', password: 'correct horse battery staple' },
    });
    assert.equal(correct.status, 200);
    const session = await correct.json();
    const me = await request(baseUrl, '/api/auth/me', { token: session.token });
    assert.deepEqual(await me.json(), { user: session.user });

    const wrongPassword = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'ada@example.com', password: 'incorrect password' },
    });
    const unknownEmail = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'unknown@example.com', password: 'incorrect password' },
    });
    assert.equal(wrongPassword.status, 401);
    const wrongPasswordBody = await wrongPassword.json();
    const unknownEmailBody = await unknownEmail.json();
    assert.deepEqual(wrongPasswordBody, unknownEmailBody);
    assert.equal(wrongPasswordBody.error.code, 'INVALID_CREDENTIALS');
  });
});

test('protected API rejects missing, modified, expired and wrong-role tokens', async () => {
  await withApi(async (baseUrl) => {
    const noToken = await request(baseUrl, '/api/auth/me');
    assert.equal(noToken.status, 401);
    assert.equal((await noToken.json()).error.code, 'UNAUTHENTICATED');
    const invalid = await request(baseUrl, '/api/auth/me', { token: 'bad.token.signature' });
    assert.equal(invalid.status, 401);

    const modified = signToken({ id: 'user-1', role: 'organizer' }, { secret: TEST_SECRET });
    const changed = await request(baseUrl, '/api/my/events', {
      token: `${modified}x`,
    });
    assert.equal(changed.status, 401);

    const expiredToken = signToken({ id: 'user-1', role: 'organizer' }, {
      secret: TEST_SECRET,
      now: Date.now() - 10_000,
      expiresInSeconds: 1,
    });
    const expired = await request(baseUrl, '/api/my/events', { token: expiredToken });
    assert.equal(expired.status, 401);
    assert.equal((await expired.json()).error.code, 'UNAUTHENTICATED');

    const attendee = await signup(baseUrl, 'attendee@example.com');
    const forbidden = await request(baseUrl, '/api/events', {
      method: 'POST',
      token: attendee.token,
      body: { title: 'No event', city: 'Lagos', startsAt: '2027-06-15' },
    });
    assert.equal(forbidden.status, 403);
    assert.equal((await forbidden.json()).error.code, 'FORBIDDEN');
  });
});

test('API enforces roles and ownership through organizer and attendee workflows', async () => {
  await withApi(async (baseUrl) => {
    const organizerA = {
      token: signToken({ id: 'organizer-a', role: 'organizer' }, { secret: TEST_SECRET }),
    };
    const organizerB = {
      token: signToken({ id: 'organizer-b', role: 'organizer' }, { secret: TEST_SECRET }),
    };
    const attendeeA = await signup(baseUrl, 'attendee-a@example.com');
    const attendeeB = await signup(baseUrl, 'attendee-b@example.com');
    const staff = await signup(baseUrl, 'staff-a@example.com', 'staff');
    assert.equal(staff.user.role, 'attendee');

    const createdEvent = await request(baseUrl, '/api/events', {
      method: 'POST',
      token: organizerA.token,
      body: {
        title: 'Privacy Event',
        city: 'Lagos',
        venue: 'Hall',
        startsAt: '2027-06-15T17:00:00.000Z',
      },
    });
    const event = await createdEvent.json();
    const otherOrganizerEdit = await request(baseUrl, `/api/events/${event.id}/tiers`, {
      method: 'POST',
      token: organizerB.token,
      body: { name: 'General', priceCents: 1000, capacity: 4 },
    });
    assert.equal(otherOrganizerEdit.status, 403);
    const attendeeEventCreate = await request(baseUrl, '/api/events', {
      method: 'POST',
      token: attendeeA.token,
      body: { title: 'No', city: 'Lagos', startsAt: '2027-06-15' },
    });
    assert.equal(attendeeEventCreate.status, 403);

    const tierResponse = await request(baseUrl, `/api/events/${event.id}/tiers`, {
      method: 'POST',
      token: organizerA.token,
      body: { name: 'General', priceCents: 1000, capacity: 5 },
    });
    const tier = await tierResponse.json();
    await request(baseUrl, `/api/events/${event.id}/publish`, {
      method: 'POST',
      token: organizerA.token,
    });
    const organizerEvents = await request(baseUrl, '/api/my/events', { token: organizerA.token });
    const ownedEvents = (await organizerEvents.json()).events;
    assert.equal(ownedEvents.length, 1);
    assert.equal(ownedEvents[0].status, 'published');
    assert.equal(ownedEvents[0].tiers[0].name, 'General');
    const publicEvents = await request(baseUrl, '/api/events');
    assert.ok((await publicEvents.json()).some((listedEvent) => listedEvent.id === event.id));

    const bookingResponse = await request(baseUrl, '/api/bookings', {
      method: 'POST',
      token: attendeeA.token,
      body: { tierId: tier.id, quantity: 1 },
    });
    const booking = await bookingResponse.json();

    const inaccessible = await request(baseUrl, `/api/bookings/${booking.reference}`, {
      token: attendeeB.token,
    });
    assert.equal(inaccessible.status, 403);
    assert.equal((await inaccessible.json()).error.code, 'FORBIDDEN');
    const paidResponse = await request(baseUrl, `/api/bookings/${booking.reference}/pay`, {
      method: 'POST',
      token: attendeeA.token,
      body: { paymentToken: 'mock-success' },
    });
    assert.equal(paidResponse.status, 200);
    assert.equal((await paidResponse.json()).status, 'paid');

    const listA = await request(baseUrl, '/api/bookings', { token: attendeeA.token });
    const listB = await request(baseUrl, '/api/bookings', { token: attendeeB.token });
    const attendeeBookings = (await listA.json()).bookings;
    assert.equal(attendeeBookings.length, 1);
    assert.equal(attendeeBookings[0].event.title, 'Privacy Event');
    assert.equal(attendeeBookings[0].ticketTier.name, 'General');
    assert.equal(attendeeBookings[0].amountCents, 1000);
    assert.equal(attendeeBookings[0].status, 'paid');
    assert.deepEqual((await listB.json()).bookings, []);
    const eventList = await request(baseUrl, '/api/my/events', { token: organizerB.token });
    assert.deepEqual((await eventList.json()).events, []);

    const staffBooking = await request(baseUrl, '/api/bookings', {
      method: 'POST',
      token: staff.token,
      body: { tierId: tier.id, quantity: 1 },
    });
    assert.equal(staffBooking.status, 201);
    const staffEvents = await request(baseUrl, '/api/my/events', { token: staff.token });
    assert.equal(staffEvents.status, 403);

    const unassignedStaffEvents = await request(baseUrl, '/api/staff/events', {
      token: staff.token,
    });
    assert.equal(unassignedStaffEvents.status, 200);
    assert.deepEqual((await unassignedStaffEvents.json()).events, []);

    const organizerBooking = await request(baseUrl, '/api/bookings', {
      method: 'POST',
      token: organizerA.token,
      body: { tierId: tier.id, quantity: 1 },
    });
    assert.equal(organizerBooking.status, 403);

    const otherOrganizerPublish = await request(baseUrl, `/api/events/${event.id}/publish`, {
      method: 'POST',
      token: organizerB.token,
    });
    assert.equal(otherOrganizerPublish.status, 403);
  });
});

function makeToken(header, payload, secret) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode(header)}.${encode(payload)}`;
  const signature = createHmac('sha256', secret).update(unsigned).digest('base64url');
  return `${unsigned}.${signature}`;
}
