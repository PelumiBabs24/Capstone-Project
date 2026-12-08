import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/http/app.js';
import { MemoryRepository } from '../src/repositories/memory.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createAuthService } from '../src/services/authService.js';
import { createCheckinService } from '../src/services/checkinService.js';
import { signToken } from '../src/lib/token.js';
import { signTicketToken } from '../src/lib/ticketToken.js';

const TEST_SECRET = 'build-seven-test-secret-0123456789abcdef';
const TICKET_SECRET = 'build-nine-ticket-test-secret-0123456789abcdef';
process.env.AUTH_SECRET = TEST_SECRET;
process.env.TICKET_TOKEN_SECRET = TICKET_SECRET;

async function withApiServer(run) {
  const repository = new MemoryRepository();
  const server = createApp({
    eventService: createEventService(repository),
    bookingService: createBookingService(repository, createMockPaymentGateway()),
    authService: createAuthService(repository),
    checkinService: createCheckinService(repository),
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

async function call(baseUrl, pathname, {
  method = 'GET',
  userId,
  role,
  token,
  body,
} = {}) {
  const headers = {};
  if (token) {
    headers.authorization = `Bearer ${token}`;
  } else if (userId) {
    const userRole = role ?? (
      userId.startsWith('organizer-')
        ? 'organizer'
        : userId.startsWith('staff-')
          ? 'staff'
          : 'attendee'
    );
    headers.authorization = `Bearer ${signToken({ id: userId, role: userRole }, { secret: TEST_SECRET })}`;
  }
  if (body !== undefined) headers['content-type'] = 'application/json';
  return fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function createStaffAccount(baseUrl, email = 'staff@example.com') {
  const password = 'a-secure-test-password';
  const response = await fetch(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, role: 'staff' }),
  });
  assert.equal(response.status, 201);
  const account = await response.json();
  assert.equal(account.user.role, 'attendee');
  return { ...account, email, password };
}

async function loginAccount(baseUrl, account) {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: account.email, password: account.password }),
  });
  assert.equal(response.status, 200);
  return response.json();
}

async function createPublishedEvent(
  baseUrl,
  capacity = 5,
  startsAt = '2027-06-15T17:00:00.000Z',
  organizerId = 'organizer-1',
) {
  const eventResponse = await call(baseUrl, '/api/events', {
    method: 'POST',
    userId: organizerId,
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
    userId: organizerId,
    body: { name: 'General', priceCents: 2500, capacity },
  });
  const tier = await tierResponse.json();
  const publishResponse = await call(baseUrl, `/api/events/${event.id}/publish`, {
    method: 'POST',
    userId: organizerId,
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

test('event owners authorize attendees as staff and staff see only assigned events', async () => {
  await withApiServer(async (baseUrl) => {
    const { event } = await createPublishedEvent(baseUrl);
    const { event: otherEvent } = await createPublishedEvent(
      baseUrl, 3, '2027-07-15T17:00:00.000Z', 'organizer-2',
    );
    const staffAccount = await createStaffAccount(baseUrl);

    const beforeAssignment = await call(baseUrl, '/api/staff/events', {
      token: staffAccount.token,
    });
    assert.equal(beforeAssignment.status, 200);
    assert.deepEqual((await beforeAssignment.json()).events, []);

    const assignment = await call(baseUrl, `/api/events/${event.id}/staff`, {
      method: 'POST',
      userId: 'organizer-1',
      body: { staffUserId: staffAccount.user.id },
    });
    assert.equal(assignment.status, 201);
    const assigned = await assignment.json();
    assert.equal(assigned.eventId, event.id);
    assert.equal(assigned.staffUserId, staffAccount.user.id);
    assert.equal(assigned.assignedBy, 'organizer-1');
    assert.equal(Number.isSafeInteger(assigned.assignedAt), true);
    const attendeeRoleAfterAssignment = await call(baseUrl, '/api/auth/me', {
      token: staffAccount.token,
    });
    assert.equal((await attendeeRoleAfterAssignment.json()).user.role, 'attendee');

    const refreshedStaffSession = await loginAccount(baseUrl, staffAccount);
    const assignedEvents = await call(baseUrl, '/api/staff/events', {
      token: refreshedStaffSession.token,
    });
    assert.deepEqual((await assignedEvents.json()).events.map(({ id }) => id), [event.id]);

    const attendee = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'attendee@example.com',
        password: 'a-secure-test-password',
      }),
    });
    const attendeeAccount = await attendee.json();
    const attendeeSelfAssignment = await call(baseUrl, `/api/events/${event.id}/staff`, {
      method: 'POST',
      token: attendeeAccount.token,
      body: { staffUserId: attendeeAccount.user.id },
    });
    assert.equal(attendeeSelfAssignment.status, 403);
    assert.equal((await attendeeSelfAssignment.json()).error.code, 'FORBIDDEN');

    const anotherOwnerAssignment = await call(baseUrl, `/api/events/${otherEvent.id}/staff`, {
      method: 'POST',
      userId: 'organizer-1',
      body: { staffUserId: attendeeAccount.user.id },
    });
    assert.equal(anotherOwnerAssignment.status, 403);
    assert.equal((await anotherOwnerAssignment.json()).error.code, 'FORBIDDEN');
    const attendeeAfterDeniedAssignment = await call(baseUrl, '/api/auth/me', {
      token: attendeeAccount.token,
    });
    assert.equal((await attendeeAfterDeniedAssignment.json()).user.role, 'attendee');

    const otherOrganizer = await call(baseUrl, `/api/events/${event.id}/staff`, {
      method: 'POST',
      userId: 'organizer-2',
      body: { staffUserId: attendeeAccount.user.id },
    });
    assert.equal(otherOrganizer.status, 403);
  });
});

test('check-in requires assignment and matching event, records once, and preserves duplicate time', async () => {
  await withApiServer(async (baseUrl) => {
    const { event, tier } = await createPublishedEvent(
      baseUrl,
      4,
      '2099-06-15T17:00:00.000Z',
    );
    const other = await createPublishedEvent(baseUrl, 4, '2099-06-16T17:00:00.000Z');
    const staffAccount = await createStaffAccount(baseUrl, 'assigned-staff@example.com');
    const anotherStaff = await createStaffAccount(baseUrl, 'unassigned-staff@example.com');

    for (const assignedEvent of [event, other.event]) {
      const assignment = await call(baseUrl, `/api/events/${assignedEvent.id}/staff`, {
        method: 'POST',
        userId: 'organizer-1',
        body: { staffUserId: staffAccount.user.id },
      });
      assert.equal(assignment.status, 201);
    }
    const anotherAssignment = await call(baseUrl, `/api/events/${other.event.id}/staff`, {
      method: 'POST',
      userId: 'organizer-1',
      body: { staffUserId: anotherStaff.user.id },
    });
    assert.equal(anotherAssignment.status, 201);
    const staffSession = await loginAccount(baseUrl, staffAccount);
    const anotherStaffSession = await loginAccount(baseUrl, anotherStaff);

    const bookingResponse = await call(baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { tierId: tier.id, quantity: 1 },
    });
    const booking = await bookingResponse.json();
    const payment = await call(baseUrl, `/api/bookings/${booking.reference}/pay`, {
      method: 'POST',
      userId: 'attendee-1',
      body: { paymentToken: 'mock-success' },
    });
    assert.equal(payment.status, 200);

    const codeResponse = await call(
      baseUrl,
      `/api/bookings/${booking.reference}/ticket`,
      { userId: 'attendee-1' },
    );
    assert.equal(codeResponse.status, 200);
    const { ticketToken } = await codeResponse.json();

    const anotherAttendeeToken = await call(
      baseUrl,
      `/api/bookings/${booking.reference}/ticket`,
      { userId: 'attendee-2' },
    );
    assert.equal(anotherAttendeeToken.status, 403);
    assert.equal((await anotherAttendeeToken.json()).error.code, 'FORBIDDEN');

    const attendeeWithoutAssignment = await call(baseUrl, '/api/checkin', {
      method: 'POST',
      userId: 'attendee-2',
      body: { eventId: event.id, ticketToken },
    });
    assert.equal(attendeeWithoutAssignment.status, 403);
    assert.equal((await attendeeWithoutAssignment.json()).error.code, 'FORBIDDEN');

    const wrongEvent = await call(baseUrl, '/api/checkin', {
      method: 'POST',
      token: staffSession.token,
      body: { eventId: other.event.id, ticketToken },
    });
    assert.equal(wrongEvent.status, 409);
    assert.equal((await wrongEvent.json()).error.code, 'WRONG_EVENT');

    const unassigned = await call(baseUrl, '/api/checkin', {
      method: 'POST',
      token: anotherStaffSession.token,
      body: { eventId: event.id, ticketToken },
    });
    assert.equal(unassigned.status, 403);
    assert.equal((await unassigned.json()).error.code, 'FORBIDDEN');

    const checkedIn = await call(baseUrl, '/api/checkin', {
      method: 'POST',
      token: staffSession.token,
      body: { eventId: event.id, ticketToken },
    });
    assert.equal(checkedIn.status, 200);
    const result = await checkedIn.json();
    assert.equal(result.status, 'checked_in');

    const duplicate = await call(baseUrl, '/api/checkin', {
      method: 'POST',
      token: staffSession.token,
      body: { eventId: event.id, ticketToken },
    });
    assert.equal(duplicate.status, 409);
    const duplicateError = await duplicate.json();
    assert.equal(duplicateError.error.code, 'DUPLICATE_CHECKIN');
    assert.equal(duplicateError.error.details.checkedAt, result.checkedAt);

    const invalidCode = await call(baseUrl, '/api/checkin', {
      method: 'POST',
      token: staffSession.token,
      body: { eventId: event.id, ticketToken: 'forged' },
    });
    assert.equal(invalidCode.status, 400);
    assert.equal((await invalidCode.json()).error.code, 'INVALID');

    const unpaidBooking = await call(baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { tierId: tier.id, quantity: 1 },
    });
    const unpaid = await unpaidBooking.json();
    const unpaidCode = signTicketToken({
      bookingReference: unpaid.reference,
      issuedAt: Date.now(),
    }, { secret: TICKET_SECRET });
    const unpaidCheckin = await call(baseUrl, '/api/checkin', {
      method: 'POST',
      token: staffSession.token,
      body: { eventId: event.id, ticketToken: unpaidCode },
    });
    assert.equal(unpaidCheckin.status, 409);
    assert.equal((await unpaidCheckin.json()).error.code, 'NOT_PAID');

    const cancelledBookingResponse = await call(baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { tierId: tier.id, quantity: 1 },
    });
    const cancelledBooking = await cancelledBookingResponse.json();
    await call(baseUrl, `/api/bookings/${cancelledBooking.reference}/cancel`, {
      method: 'POST', userId: 'attendee-1',
    });
    const cancelledTicket = await call(
      baseUrl,
      `/api/bookings/${cancelledBooking.reference}/ticket`,
      { userId: 'attendee-1' },
    );
    assert.equal(cancelledTicket.status, 409);

    const refundedBookingResponse = await call(baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { tierId: tier.id, quantity: 1 },
    });
    const refundedBooking = await refundedBookingResponse.json();
    await call(baseUrl, `/api/bookings/${refundedBooking.reference}/pay`, {
      method: 'POST', userId: 'attendee-1', body: { paymentToken: 'mock-success' },
    });
    await call(baseUrl, `/api/bookings/${refundedBooking.reference}/cancel`, {
      method: 'POST', userId: 'attendee-1',
    });
    const refundedTicket = await call(
      baseUrl,
      `/api/bookings/${refundedBooking.reference}/ticket`,
      { userId: 'attendee-1' },
    );
    assert.equal(refundedTicket.status, 409);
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
