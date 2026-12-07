import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDatabase } from '../src/db/connection.js';
import { createApp } from '../src/http/app.js';
import { createMaintenanceJob } from '../src/jobs/maintenance.js';
import { signToken } from '../src/lib/token.js';
import { createClock } from '../src/lib/clock.js';
import { MemoryRepository } from '../src/repositories/memory.js';
import { SqliteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';
import { createSeatService, UNPAID_BOOKING_HOLD_MS } from '../src/services/seatService.js';
import {
  createWaitlistService,
  WAITLIST_OFFER_DURATION_MS,
} from '../src/services/waitlistService.js';

const TEST_SECRET = 'build-eight-test-secret-0123456789abcdef';
process.env.AUTH_SECRET = TEST_SECRET;
const DAY_MS = 24 * 60 * 60 * 1000;

async function createHarness({ now = Date.UTC(2027, 0, 1) } = {}) {
  let currentTime = now;
  const clock = createClock(() => currentTime);
  const repository = new MemoryRepository();
  const seatService = createSeatService(repository);
  let refundCalls = 0;
  const paymentGateway = {
    async charge() {
      return { status: 'succeeded' };
    },
    async refund({ amountCents }) {
      refundCalls += 1;
      return { status: 'succeeded', amountCents };
    },
  };
  const waitlistService = createWaitlistService(repository, { seatService, clock });
  const bookingService = createBookingService(repository, paymentGateway, {
    clock,
    seatService,
    waitlistService,
  });
  const eventService = createEventService(repository);
  const server = createApp({ eventService, bookingService, waitlistService });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  return {
    repository,
    seatService,
    bookingService,
    waitlistService,
    eventService,
    runMaintenance: createMaintenanceJob({ seatService, waitlistService, clock }),
    setNow(value) { currentTime = value; },
    refundCount() { return refundCalls; },
    async close() {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
    async call(path, { method = 'GET', userId, role = 'attendee', body } = {}) {
      const headers = {};
      if (userId) {
        headers.authorization = `Bearer ${signToken({ id: userId, role }, { secret: TEST_SECRET })}`;
      }
      if (body !== undefined) headers['content-type'] = 'application/json';
      return fetch(`${baseUrl}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    },
  };
}

async function createTier(harness, { capacity = 1, startsAt } = {}) {
  const event = await harness.eventService.createEvent({
    title: 'Build Eight Test Event',
    city: 'Lagos',
    startsAt: startsAt ?? new Date(Date.UTC(2027, 5, 15, 17)).toISOString(),
  }, 'organizer');
  const tier = await harness.eventService.addTier(event.id, {
    name: 'General',
    priceCents: 1001,
    capacity,
  }, 'organizer');
  await harness.eventService.publishEvent(event.id, 'organizer');
  return { event, tier };
}

test('paid cancellation previews and refunds once without releasing seats twice', async () => {
  const harness = await createHarness();
  try {
    const { tier } = await createTier(harness, { capacity: 2 });
    const booking = await harness.bookingService.createBooking(
      { tierId: tier.id, quantity: 1 },
      'attendee',
    );
    await harness.bookingService.payBooking(booking.reference, 'attendee', 'mock-success');

    const preview = await harness.call(`/api/bookings/${booking.reference}/refund-preview`, {
      userId: 'attendee',
    });
    assert.equal(preview.status, 200);
    assert.deepEqual(await preview.json(), { refundAmountCents: booking.amountCents });

    const cancellation = await harness.call(`/api/bookings/${booking.reference}/cancel`, {
      method: 'POST',
      userId: 'attendee',
    });
    assert.equal(cancellation.status, 200);
    const cancelled = await cancellation.json();
    assert.equal(cancelled.status, 'refunded');
    assert.equal(cancelled.refundAmountCents, booking.amountCents);
    assert.equal(harness.refundCount(), 1);
    assert.equal((await harness.repository.findTierById(tier.id)).sold, 0);

    const repeated = await harness.call(`/api/bookings/${booking.reference}/cancel`, {
      method: 'POST',
      userId: 'attendee',
    });
    assert.equal(repeated.status, 409);
    assert.equal((await repeated.json()).error.code, 'INVALID_TRANSITION');
    assert.equal(harness.refundCount(), 1);
    assert.equal((await harness.repository.findTierById(tier.id)).sold, 0);
  } finally {
    await harness.close();
  }
});

test('waitlist API enforces sold-out eligibility and offers seats in FIFO order', async () => {
  const harness = await createHarness();
  try {
    const { tier } = await createTier(harness);
    const availableJoin = await harness.call('/api/waitlist', {
      method: 'POST',
      userId: 'first',
      body: { tierId: tier.id, quantity: 1 },
    });
    assert.equal(availableJoin.status, 409);
    assert.equal((await availableJoin.json()).error.code, 'NOT_SOLD_OUT');

    const soldBooking = await harness.bookingService.createBooking(
      { tierId: tier.id, quantity: 1 },
      'seller',
    );
    const first = await harness.call('/api/waitlist', {
      method: 'POST',
      userId: 'first',
      body: { tierId: tier.id, quantity: 1 },
    });
    assert.equal(first.status, 201);
    assert.equal((await first.json()).position, 1);
    const repeated = await harness.call('/api/waitlist', {
      method: 'POST',
      userId: 'first',
      body: { tierId: tier.id, quantity: 1 },
    });
    assert.equal(repeated.status, 409);
    assert.equal((await repeated.json()).error.code, 'ALREADY_ON_WAITLIST');
    const second = await harness.call('/api/waitlist', {
      method: 'POST',
      userId: 'second',
      body: { tierId: tier.id, quantity: 1 },
    });
    assert.equal(second.status, 201);
    assert.equal((await second.json()).position, 2);

    await harness.bookingService.cancelBooking(soldBooking.reference, 'seller');
    assert.equal((await harness.repository.findTierById(tier.id)).reserved, 1);
    const firstOffers = await harness.call('/api/waitlist/offers', { userId: 'first' });
    assert.equal((await firstOffers.json()).offers.length, 1);
    const secondOffers = await harness.call('/api/waitlist/offers', { userId: 'second' });
    assert.deepEqual((await secondOffers.json()).offers, []);
  } finally {
    await harness.close();
  }
});

test('expired waitlist offer releases its reservation and passes to the next person', async () => {
  const harness = await createHarness();
  try {
    const { tier } = await createTier(harness);
    const soldBooking = await harness.bookingService.createBooking(
      { tierId: tier.id, quantity: 1 },
      'seller',
    );
    for (const userId of ['first', 'second']) {
      const joined = await harness.waitlistService.join(tier.id, userId, 1);
      assert.equal(joined.status, 'waiting');
    }

    await harness.bookingService.cancelBooking(soldBooking.reference, 'seller');
    const firstOffers = await harness.waitlistService.listMyOffers('first');
    assert.equal(firstOffers.length, 1);
    assert.equal(firstOffers[0].expiresAt, Date.UTC(2027, 0, 1) + WAITLIST_OFFER_DURATION_MS);
    harness.setNow(firstOffers[0].expiresAt);

    const expiredAcceptance = await harness.call(
      `/api/waitlist/offers/${firstOffers[0].id}/accept`,
      { method: 'POST', userId: 'first' },
    );
    assert.equal(expiredAcceptance.status, 409);
    assert.equal((await expiredAcceptance.json()).error.code, 'OFFER_EXPIRED');
    assert.equal((await harness.repository.findTierById(tier.id)).reserved, 1);
    const secondOffers = await harness.waitlistService.listMyOffers('second');
    assert.equal(secondOffers.length, 1);
    assert.equal(secondOffers[0].userId, 'second');

    const acceptedResponse = await harness.call(
      `/api/waitlist/offers/${secondOffers[0].id}/accept`,
      { method: 'POST', userId: 'second' },
    );
    assert.equal(acceptedResponse.status, 200);
    const accepted = await acceptedResponse.json();
    assert.equal(accepted.status, 'pending');
    assert.equal(accepted.quantity, 1);
    assert.equal((await harness.repository.findTierById(tier.id)).reserved, 0);
    assert.equal((await harness.repository.findTierById(tier.id)).sold, 1);
  } finally {
    await harness.close();
  }
});

test('maintenance cancels pending bookings after ten minutes and releases seats once', async () => {
  const harness = await createHarness();
  try {
    const { tier } = await createTier(harness, { capacity: 2 });
    const booking = await harness.bookingService.createBooking(
      { tierId: tier.id, quantity: 1 },
      'attendee',
    );
    assert.equal((await harness.repository.findTierById(tier.id)).sold, 1);

    harness.setNow(booking.createdAt + UNPAID_BOOKING_HOLD_MS);
    assert.deepEqual(await harness.runMaintenance(), {
      cancelledBookings: 0,
      expiredOffers: 0,
      offered: 0,
    });
    harness.setNow(booking.createdAt + UNPAID_BOOKING_HOLD_MS + 1);
    assert.deepEqual(await harness.runMaintenance(), {
      cancelledBookings: 1,
      expiredOffers: 0,
      offered: 0,
    });
    assert.equal((await harness.repository.findBookingByReference(booking.reference)).status, 'cancelled');
    assert.equal((await harness.repository.findTierById(tier.id)).sold, 0);
    assert.deepEqual(await harness.runMaintenance(), {
      cancelledBookings: 0,
      expiredOffers: 0,
      offered: 0,
    });
    await assert.rejects(
      harness.bookingService.payBooking(booking.reference, 'attendee', 'mock-success'),
      { code: 'BOOKING_EXPIRED' },
    );
  } finally {
    await harness.close();
  }
});

test('maintenance offers seats released by an expired booking to the waitlist', async () => {
  const harness = await createHarness();
  try {
    const { tier } = await createTier(harness);
    const booking = await harness.bookingService.createBooking(
      { tierId: tier.id, quantity: 1 },
      'seller',
    );
    await harness.waitlistService.join(tier.id, 'waiting', 1);
    harness.setNow(booking.createdAt + UNPAID_BOOKING_HOLD_MS + 1);

    const result = await harness.runMaintenance();
    assert.equal(result.cancelledBookings, 1);
    assert.equal(result.offered, 1);
    assert.equal((await harness.repository.findTierById(tier.id)).reserved, 1);
    assert.equal((await harness.waitlistService.listMyOffers('waiting')).length, 1);
  } finally {
    await harness.close();
  }
});

test('SQLite persists waitlist offers and atomically accepts a reserved seat after restart', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-build8-test-'));
  const databasePath = path.join(directory, 'ticketing.db');
  const now = Date.UTC(2027, 0, 1);
  const clock = createClock(() => now);
  let database = createDatabase(databasePath);

  try {
    let repository = new SqliteRepository(database);
    let seatService = createSeatService(repository);
    let waitlistService = createWaitlistService(repository, { seatService, clock });
    const bookingService = createBookingService(repository, {
      async charge() { return { status: 'succeeded' }; },
      async refund({ amountCents }) { return { status: 'succeeded', amountCents }; },
    }, { clock, seatService, waitlistService });
    const eventService = createEventService(repository);
    const event = await eventService.createEvent({
      title: 'Persistent Waitlist Event',
      city: 'Lagos',
      startsAt: new Date(Date.UTC(2027, 5, 15, 17)).toISOString(),
    }, 'organizer');
    const tier = await eventService.addTier(event.id, {
      name: 'General',
      priceCents: 500,
      capacity: 1,
    }, 'organizer');
    await eventService.publishEvent(event.id, 'organizer');
    const booking = await bookingService.createBooking({ tierId: tier.id, quantity: 1 }, 'seller');
    await waitlistService.join(tier.id, 'waiting', 1);
    await bookingService.cancelBooking(booking.reference, 'seller');

    const [persistedOffer] = await repository.listActiveWaitlistOffers('waiting');
    assert.ok(persistedOffer);
    assert.equal(persistedOffer.expiresAt, now + WAITLIST_OFFER_DURATION_MS);
    assert.equal((await repository.findTierById(tier.id)).reserved, 1);

    database.close();
    database = createDatabase(databasePath);
    repository = new SqliteRepository(database);
    seatService = createSeatService(repository);
    waitlistService = createWaitlistService(repository, { seatService, clock });
    const reopenedOffer = await repository.findWaitlistOfferById(persistedOffer.id);
    assert.equal(reopenedOffer.status, 'offered');
    const accepted = await waitlistService.accept(reopenedOffer.id, 'waiting');
    assert.equal(accepted.status, 'pending');
    assert.equal(accepted.createdAt, now);
    assert.equal((await repository.findTierById(tier.id)).reserved, 0);
    assert.equal((await repository.findTierById(tier.id)).sold, 1);
  } finally {
    if (database.isOpen) database.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
