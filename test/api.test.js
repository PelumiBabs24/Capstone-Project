import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/http/app.js';
import { MemoryRepository } from '../src/repositories/memory.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createAuthService } from '../src/services/authService.js';
import { signToken } from '../src/lib/token.js';

const TEST_SECRET = 'build-seven-test-secret-0123456789abcdef';
process.env.AUTH_SECRET = TEST_SECRET;

async function withApiServer(run) {
  const repository = new MemoryRepository();
  const server = createApp({
    eventService: createEventService(repository),
    bookingService: createBookingService(repository, createMockPaymentGateway()),
    authService: createAuthService(repository),
  });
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

async function call(baseUrl, pathname, { method = 'GET', userId, body } = {}) {
  const headers = {};
  if (userId) {
    const role = userId.startsWith('organizer-') ? 'organizer' : 'attendee';
    headers.authorization = `Bearer ${signToken({ id: userId, role }, { secret: TEST_SECRET })}`;
  }
  if (body !== undefined) headers['content-type'] = 'application/json';
  return fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function createPublishedEvent(
  baseUrl,
  capacity = 5,
  startsAt = '2027-06-15T17:00:00.000Z',
) {
  const eventResponse = await call(baseUrl, '/api/events', {
    method: 'POST',
    userId: 'organizer-1',
    body: {
      title: 'Lagos Tech Meetup',
      city: 'Lagos',
      venue: 'Yaba Hub',
      startsAt,
    },
  });
  const event = await eventResponse.json();
  const tierResponse = await call(baseUrl, `/api/events/${event.id}/tiers`, {
    method: 'POST',
    userId: 'organizer-1',
    body: { name: 'General', priceCents: 2500, capacity },
  });
  const tier = await tierResponse.json();
  const publishResponse = await call(baseUrl, `/api/events/${event.id}/publish`, {
    method: 'POST',
    userId: 'organizer-1',
  });
  assert.equal(publishResponse.status, 200);
  return { event, tier };
}

test('event endpoints create, add a tier, publish, and search published events', async () => {
  await withApiServer(async (baseUrl) => {
    const eventResponse = await call(baseUrl, '/api/events', {
      method: 'POST',
      userId: 'organizer-1',
      body: {
        title: 'Lagos Tech Meetup',
        city: 'Lagos',
        venue: 'Yaba Hub',
        startsAt: '2027-06-15T17:00:00.000Z',
      },
    });
    assert.equal(eventResponse.status, 201);
    const event = await eventResponse.json();
    assert.equal(event.status, 'draft');

    const tierResponse = await call(baseUrl, `/api/events/${event.id}/tiers`, {
      method: 'POST',
      userId: 'organizer-1',
      body: { name: 'General', priceCents: 2500, capacity: 4 },
    });
    assert.equal(tierResponse.status, 201);
    const tier = await tierResponse.json();
    assert.equal(tier.sold, 0);

    const publishResponse = await call(baseUrl, `/api/events/${event.id}/publish`, {
      method: 'POST',
      userId: 'organizer-1',
    });
    assert.equal(publishResponse.status, 200);
    assert.equal((await publishResponse.json()).status, 'published');

    const searchResponse = await call(
      baseUrl,
      '/api/events?q=meetup&city=lagos&maxPriceCents=3000&onlyAvailable=true&sort=date',
    );
    assert.equal(searchResponse.status, 200);
    assert.deepEqual((await searchResponse.json()).map((summary) => summary.id), [event.id]);
    assert.equal(tier.eventId, event.id);
  });
});

test('event endpoints return validation, missing-resource, and ownership errors', async () => {
  await withApiServer(async (baseUrl) => {
    const missingIdentity = await call(baseUrl, '/api/events', {
      method: 'POST',
      body: { title: 'No organizer' },
    });
    assert.equal(missingIdentity.status, 401);
    assert.equal((await missingIdentity.json()).error.code, 'UNAUTHENTICATED');

    const invalidEvent = await call(baseUrl, '/api/events', {
      method: 'POST',
      userId: 'organizer-1',
      body: { title: 'Missing fields' },
    });
    assert.equal(invalidEvent.status, 400);
    assert.equal((await invalidEvent.json()).error.code, 'VALIDATION');

    const missingEvent = await call(baseUrl, '/api/events/missing/tiers', {
      method: 'POST',
      userId: 'organizer-1',
      body: { name: 'General', priceCents: 100, capacity: 2 },
    });
    assert.equal(missingEvent.status, 404);
    assert.equal((await missingEvent.json()).error.code, 'NOT_FOUND');

    const { event } = await createPublishedEvent(baseUrl);
    const forbidden = await call(baseUrl, `/api/events/${event.id}/publish`, {
      method: 'POST',
      userId: 'organizer-2',
    });
    assert.equal(forbidden.status, 403);
    assert.equal((await forbidden.json()).error.code, 'FORBIDDEN');
  });
});

test('organizer can unpublish an event without losing its details or tiers', async () => {
  await withApiServer(async (baseUrl) => {
    const { event, tier } = await createPublishedEvent(baseUrl);
    const response = await call(baseUrl, `/api/events/${event.id}/unpublish`, {
      method: 'POST',
      userId: 'organizer-1',
    });

    assert.equal(response.status, 200);
    const unpublished = await response.json();
    assert.deepEqual(unpublished, {
      ...event,
      status: 'draft',
      tierIds: [tier.id],
    });

    const ownerView = await call(baseUrl, `/api/events/${event.id}`, { userId: 'organizer-1' });
    assert.equal(ownerView.status, 200);
    const draftDetails = await ownerView.json();
    assert.equal(draftDetails.status, 'draft');
    assert.deepEqual(draftDetails.tiers.map(({ id }) => id), [tier.id]);

    const publicList = await call(baseUrl, '/api/events');
    assert.deepEqual(await publicList.json(), []);

    const repeated = await call(baseUrl, `/api/events/${event.id}/unpublish`, {
      method: 'POST',
      userId: 'organizer-1',
    });
    assert.equal(repeated.status, 409);
    assert.equal((await repeated.json()).error.code, 'INVALID_STATE');
  });
});

test('unpublish rejects other organizers and unknown event IDs', async () => {
  await withApiServer(async (baseUrl) => {
    const { event } = await createPublishedEvent(baseUrl);

    const unauthenticated = await call(baseUrl, `/api/events/${event.id}/unpublish`, {
      method: 'POST',
    });
    assert.equal(unauthenticated.status, 401);
    assert.equal((await unauthenticated.json()).error.code, 'UNAUTHENTICATED');

    const forbidden = await call(baseUrl, `/api/events/${event.id}/unpublish`, {
      method: 'POST',
      userId: 'organizer-2',
    });
    assert.equal(forbidden.status, 403);
    assert.equal((await forbidden.json()).error.code, 'FORBIDDEN');

    const missing = await call(baseUrl, '/api/events/missing/unpublish', {
      method: 'POST',
      userId: 'organizer-1',
    });
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error.code, 'NOT_FOUND');
  });
});

test('View an event returns public details, tiers, and current available seats', async () => {
  await withApiServer(async (baseUrl) => {
    const { event, tier } = await createPublishedEvent(baseUrl, 5);
    const bookingResponse = await call(baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { tierId: tier.id, quantity: 2 },
    });
    assert.equal(bookingResponse.status, 201);

    const response = await call(baseUrl, `/api/events/${event.id}`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      id: event.id,
      organizerId: 'organizer-1',
      title: 'Lagos Tech Meetup',
      city: 'Lagos',
      venue: 'Yaba Hub',
      startsAt: '2027-06-15T17:00:00.000Z',
      status: 'published',
      tiers: [{
        id: tier.id,
        name: 'General',
        priceCents: 2500,
        capacity: 5,
        sold: 2,
        reserved: 0,
        availableSeats: 3,
      }],
      cheapestPriceCents: 2500,
      availableSeats: 3,
    });

    const missing = await call(baseUrl, '/api/events/missing');
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error.code, 'NOT_FOUND');
  });
});

test('draft events are visible only to their organizer', async () => {
  await withApiServer(async (baseUrl) => {
    const created = await call(baseUrl, '/api/events', {
      method: 'POST',
      userId: 'organizer-1',
      body: {
        title: 'Private Draft',
        city: 'Lagos',
        venue: 'Yaba Hub',
        startsAt: '2027-06-15T17:00:00.000Z',
      },
    });
    const event = await created.json();

    const anonymous = await call(baseUrl, `/api/events/${event.id}`);
    assert.equal(anonymous.status, 404);
    assert.equal((await anonymous.json()).error.code, 'NOT_FOUND');

    const anotherUser = await call(baseUrl, `/api/events/${event.id}`, { userId: 'organizer-2' });
    assert.equal(anotherUser.status, 404);

    const owner = await call(baseUrl, `/api/events/${event.id}`, { userId: 'organizer-1' });
    assert.equal(owner.status, 200);
    assert.equal((await owner.json()).status, 'draft');
  });
});

test('booking endpoint validates quantity and returns sold-out and missing-resource errors', async () => {
  await withApiServer(async (baseUrl) => {
    const { tier } = await createPublishedEvent(baseUrl, 1);
    const invalid = await call(baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { tierId: tier.id, quantity: 1.5 },
    });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error.code, 'VALIDATION');

    const booking = await call(baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { tierId: tier.id, quantity: 1 },
    });
    assert.equal(booking.status, 201);

    const soldOut = await call(baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-2',
      body: { tierId: tier.id, quantity: 1 },
    });
    assert.equal(soldOut.status, 409);
    assert.equal((await soldOut.json()).error.code, 'SOLD_OUT');

    const missing = await call(baseUrl, '/api/bookings/missing/pay', {
      method: 'POST',
      userId: 'attendee-1',
      body: { paymentToken: 'mock-success' },
    });
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error.code, 'NOT_FOUND');
  });
});

test('attendees can view their pending, paid, and cancelled bookings with event and tier details', async () => {
  await withApiServer(async (baseUrl) => {
    const { event, tier } = await createPublishedEvent(baseUrl, 4);
    const createBooking = async () => {
      const response = await call(baseUrl, '/api/bookings', {
        method: 'POST',
        userId: 'attendee-1',
        body: { tierId: tier.id, quantity: 1 },
      });
      assert.equal(response.status, 201);
      return response.json();
    };
    const pending = await createBooking();
    const paid = await createBooking();
    const cancelled = await createBooking();

    const paymentResponse = await call(baseUrl, `/api/bookings/${paid.reference}/pay`, {
      method: 'POST',
      userId: 'attendee-1',
      body: { paymentToken: 'mock-success' },
    });
    assert.equal(paymentResponse.status, 200);

    const cancellationResponse = await call(baseUrl, `/api/bookings/${cancelled.reference}/cancel`, {
      method: 'POST',
      userId: 'attendee-1',
    });
    assert.equal(cancellationResponse.status, 200);

    for (const [booking, expectedStatus] of [
      [pending, 'pending'],
      [paid, 'paid'],
      [cancelled, 'cancelled'],
    ]) {
      const response = await call(baseUrl, `/api/bookings/${booking.reference}`, {
        userId: 'attendee-1',
      });
      assert.equal(response.status, 200);
      const details = await response.json();
      assert.deepEqual(details, {
        id: booking.id,
        reference: booking.reference,
        userId: 'attendee-1',
        eventId: event.id,
        tierId: tier.id,
        quantity: 1,
        amountCents: 2500,
        status: expectedStatus,
        event: {
          id: event.id,
          title: event.title,
          city: event.city,
          venue: event.venue,
          startsAt: event.startsAt,
          status: 'published',
        },
        ticketTier: {
          id: tier.id,
          name: tier.name,
          priceCents: tier.priceCents,
        },
      });
      assert.equal(Object.hasOwn(details, 'paymentToken'), false);
      assert.equal(Object.hasOwn(details, 'cardNumber'), false);
    }
  });
});

test('view booking requires identity and prevents access by other users', async () => {
  await withApiServer(async (baseUrl) => {
    const { tier } = await createPublishedEvent(baseUrl);
    const created = await call(baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { tierId: tier.id, quantity: 1 },
    });
    const booking = await created.json();

    const missingIdentity = await call(baseUrl, `/api/bookings/${booking.reference}`);
    assert.equal(missingIdentity.status, 401);
    assert.equal((await missingIdentity.json()).error.code, 'UNAUTHENTICATED');

    const otherAttendee = await call(baseUrl, `/api/bookings/${booking.reference}`, {
      userId: 'attendee-2',
    });
    assert.equal(otherAttendee.status, 403);
    assert.equal((await otherAttendee.json()).error.code, 'FORBIDDEN');
  });
});

test('view booking returns not found for unknown references and validates blank references', async () => {
  await withApiServer(async (baseUrl) => {
    const unknown = await call(baseUrl, '/api/bookings/unknown-reference', {
      userId: 'attendee-1',
    });
    assert.equal(unknown.status, 404);
    assert.equal((await unknown.json()).error.code, 'NOT_FOUND');

    const blank = await call(baseUrl, '/api/bookings/%20', { userId: 'attendee-1' });
    assert.equal(blank.status, 400);
    assert.equal((await blank.json()).error.code, 'VALIDATION');
  });
});

test('declined payment leaves booking pending and successful payment can then complete it', async () => {
  await withApiServer(async (baseUrl) => {
    const { tier } = await createPublishedEvent(baseUrl);
    const bookingResponse = await call(baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { tierId: tier.id, quantity: 2 },
    });
    const booking = await bookingResponse.json();

    const declined = await call(baseUrl, `/api/bookings/${booking.reference}/pay`, {
      method: 'POST',
      userId: 'attendee-1',
      body: { paymentToken: 'mock-decline' },
    });
    assert.equal(declined.status, 402);
    assert.equal((await declined.json()).error.code, 'PAYMENT_DECLINED');

    const paid = await call(baseUrl, `/api/bookings/${booking.reference}/pay`, {
      method: 'POST',
      userId: 'attendee-1',
      body: { paymentToken: 'mock-success' },
    });
    assert.equal(paid.status, 200);
    assert.equal((await paid.json()).status, 'paid');
  });
});

test('booking ownership and invalid payment transitions are enforced', async () => {
  await withApiServer(async (baseUrl) => {
    const { tier } = await createPublishedEvent(baseUrl);
    const bookingResponse = await call(baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { tierId: tier.id, quantity: 1 },
    });
    const booking = await bookingResponse.json();

    const forbidden = await call(baseUrl, `/api/bookings/${booking.reference}/pay`, {
      method: 'POST',
      userId: 'attendee-2',
      body: { paymentToken: 'mock-success' },
    });
    assert.equal(forbidden.status, 403);
    assert.equal((await forbidden.json()).error.code, 'FORBIDDEN');

    const cancelled = await call(baseUrl, `/api/bookings/${booking.reference}/cancel`, {
      method: 'POST',
      userId: 'attendee-1',
    });
    assert.equal(cancelled.status, 200);
    assert.equal((await cancelled.json()).status, 'cancelled');

    const payCancelled = await call(baseUrl, `/api/bookings/${booking.reference}/pay`, {
      method: 'POST',
      userId: 'attendee-1',
      body: { paymentToken: 'mock-success' },
    });
    assert.equal(payCancelled.status, 409);
    assert.equal((await payCancelled.json()).error.code, 'INVALID_TRANSITION');
  });
});

test('paid bookings cannot be charged or cancelled more than once', async () => {
  await withApiServer(async (baseUrl) => {
    const { tier } = await createPublishedEvent(baseUrl, 5, '2099-06-15T17:00:00.000Z');
    const bookingResponse = await call(baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { tierId: tier.id, quantity: 1 },
    });
    const booking = await bookingResponse.json();
    const paid = await call(baseUrl, `/api/bookings/${booking.reference}/pay`, {
      method: 'POST',
      userId: 'attendee-1',
      body: { paymentToken: 'mock-success' },
    });
    assert.equal(paid.status, 200);

    const duplicatePay = await call(baseUrl, `/api/bookings/${booking.reference}/pay`, {
      method: 'POST',
      userId: 'attendee-1',
      body: { paymentToken: 'mock-success' },
    });
    assert.equal(duplicatePay.status, 409);
    assert.equal((await duplicatePay.json()).error.code, 'INVALID_TRANSITION');

    const cancelPaid = await call(baseUrl, `/api/bookings/${booking.reference}/cancel`, {
      method: 'POST',
      userId: 'attendee-1',
    });
    assert.equal(cancelPaid.status, 200);
    assert.equal((await cancelPaid.json()).status, 'refunded');

    const duplicateCancel = await call(baseUrl, `/api/bookings/${booking.reference}/cancel`, {
      method: 'POST',
      userId: 'attendee-1',
    });
    assert.equal(duplicateCancel.status, 409);
    assert.equal((await duplicateCancel.json()).error.code, 'INVALID_TRANSITION');
  });
});