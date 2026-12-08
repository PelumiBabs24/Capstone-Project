import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDatabase } from '../src/db/connection.js';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/http/app.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { SqliteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';
import { createAuthService } from '../src/services/authService.js';
import { seedDatabase } from '../scripts/seed.js';
import { signToken } from '../src/lib/token.js';

const TEST_SECRET = 'build-seven-test-secret-0123456789abcdef';
const TICKET_SECRET = 'build-nine-ticket-test-secret-0123456789abcdef';
process.env.AUTH_SECRET = TEST_SECRET;
process.env.TICKET_TOKEN_SECRET = TICKET_SECRET;

function bearer(userId, role) {
  return `Bearer ${signToken({ id: userId, role }, { secret: TEST_SECRET })}`;
}

async function withTemporaryDatabase(run) {
  const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-sqlite-test-'));
  const databasePath = path.join(directory, 'ticketing.db');
  let database = createDatabase(databasePath);
  try {
    await run({ databasePath, database, repository: new SqliteRepository(database) });
  } finally {
    if (database.isOpen) database.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

async function withApiServer(repository, run) {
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

test('SQLite repository supports existing event and booking services', async () => {
  await withTemporaryDatabase(async ({ repository }) => {
    const eventService = createEventService(repository);
    const bookingService = createBookingService(repository, createMockPaymentGateway());

    const event = await eventService.createEvent({
      title: 'Persistent Meetup',
      city: 'Lagos',
      venue: 'Yaba Hub',
      startsAt: '2027-06-15T17:00:00.000Z',
    }, 'organizer-1');
    const tier = await eventService.addTier(event.id, {
      name: 'General',
      priceCents: 2500,
      capacity: 4,
    }, 'organizer-1');
    await eventService.publishEvent(event.id, 'organizer-1');

    const pending = await bookingService.createBooking({ tierId: tier.id, quantity: 1 }, 'attendee-1');
    assert.equal(pending.amountCents, 2500);
    assert.deepEqual((await repository.findEventById(event.id)).tierIds, [tier.id]);
    assert.deepEqual(await repository.findTierById(tier.id), { ...tier, sold: 1 });
    assert.deepEqual(await repository.findBookingByReference(pending.reference), pending);

    const paid = await bookingService.payBooking(pending.reference, 'attendee-1', 'mock-success');
    assert.equal(paid.status, 'paid');

    const cancellable = await bookingService.createBooking({ tierId: tier.id, quantity: 1 }, 'attendee-1');
    const cancelled = await bookingService.cancelBooking(cancellable.reference, 'attendee-1');
    assert.equal(cancelled.status, 'cancelled');
    assert.equal((await repository.findTierById(tier.id)).sold, 1);
  });
});

test('SQLite first-organizer provisioning is atomic and cannot create a second organizer', async () => {
  await withTemporaryDatabase(async ({ repository }) => {
    const authService = createAuthService(repository);
    const attempts = await Promise.allSettled([
      authService.provisionFirstOrganizer({
        email: 'first-operator@example.com',
        password: 'operator-password-one',
      }),
      authService.provisionFirstOrganizer({
        email: 'second-operator@example.com',
        password: 'operator-password-two',
      }),
    ]);
    assert.equal(attempts.filter(({ status }) => status === 'fulfilled').length, 1);
    assert.equal(attempts.filter(({ status }) => status === 'rejected').length, 1);
    assert.equal(
      repository.database.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'organizer'").get().count,
      1,
    );
  });
});

test('Build 8 SQLite booking constraints migrate to allow checked-in status without losing records', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-build8-migration-'));
  const databasePath = path.join(directory, 'ticketing.db');
  try {
    const legacy = new DatabaseSync(databasePath);
    legacy.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE users (
        id TEXT PRIMARY KEY, email TEXT, password_hash TEXT,
        role TEXT CHECK (role IS NULL OR role IN ('attendee', 'organizer', 'staff'))
      );
      CREATE TABLE events (
        id TEXT PRIMARY KEY, organizer_id TEXT NOT NULL REFERENCES users(id),
        title TEXT NOT NULL, city TEXT NOT NULL, venue TEXT NOT NULL,
        starts_at TEXT NOT NULL, status TEXT NOT NULL
      );
      CREATE TABLE ticket_tiers (
        id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id),
        name TEXT NOT NULL, price_cents INTEGER NOT NULL, capacity INTEGER NOT NULL,
        sold INTEGER NOT NULL DEFAULT 0, reserved INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE bookings (
        id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL REFERENCES users(id), tier_id TEXT NOT NULL REFERENCES ticket_tiers(id),
        quantity INTEGER NOT NULL, amount_cents INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'cancelled', 'refunded')),
        created_at INTEGER, refund_amount_cents INTEGER, expired_at INTEGER
      );
      INSERT INTO users VALUES ('old-organizer', NULL, NULL, NULL);
      INSERT INTO users VALUES ('old-attendee', 'attendee@example.com', 'hash', 'attendee');
      INSERT INTO events VALUES ('old-event', 'old-organizer', 'Legacy Event', 'Lagos', 'Hall', '2099-01-01T00:00:00.000Z', 'published');
      INSERT INTO ticket_tiers VALUES ('old-tier', 'old-event', 'General', 1000, 3, 1, 0);
      INSERT INTO bookings VALUES ('old-booking', 'OLDREF01', 'old-attendee', 'old-tier', 1, 1000, 'paid', 10, NULL, NULL);
    `);
    legacy.close();

    const migrated = createDatabase(databasePath);
    try {
      const repository = new SqliteRepository(migrated);
      const booking = await repository.findBookingByReference('OLDREF01');
      assert.equal(booking.status, 'paid');
      assert.equal(booking.checkedAt, undefined);

      await repository.createUser({
        id: 'migrated-staff',
        email: 'migrated-staff@example.com',
        passwordHash: 'test-hash',
        role: 'attendee',
      });
      await repository.createStaffAssignment({
        eventId: 'old-event',
        staffUserId: 'migrated-staff',
        assignedBy: 'old-organizer',
        assignedAt: 100,
      });
      const claimed = await repository.claimBookingCheckin({
        reference: 'OLDREF01',
        eventId: 'old-event',
        staffUserId: 'migrated-staff',
        checkedAt: 200,
      });
      assert.deepEqual(claimed, {
        reference: 'OLDREF01', status: 'checked_in', checkedAt: 200,
      });
    } finally {
      migrated.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('SQLite atomically admits only one concurrent check-in and keeps the original timestamp', async () => {
  await withTemporaryDatabase(async ({ repository }) => {
    const staffUser = {
      id: 'checkin-staff',
      email: 'checkin-staff@example.com',
      passwordHash: 'test-hash',
      role: 'staff',
    };
    await repository.createUser(staffUser);

    const eventService = createEventService(repository);
    const bookingService = createBookingService(
      repository,
      createMockPaymentGateway(),
      { ticketTokenSecret: TICKET_SECRET },
    );
    const event = await eventService.createEvent({
      title: 'Check-in Concurrency Test',
      city: 'Lagos',
      venue: 'Test Hall',
      startsAt: '2099-06-15T17:00:00.000Z',
    }, 'checkin-organizer');
    const tier = await eventService.addTier(event.id, {
      name: 'General',
      priceCents: 2500,
      capacity: 2,
    }, 'checkin-organizer');
    await eventService.publishEvent(event.id, 'checkin-organizer');
    await eventService.assignStaff(event.id, staffUser.id, 'checkin-organizer');

    const booking = await bookingService.createBooking(
      { tierId: tier.id, quantity: 1 },
      'checkin-attendee',
    );
    await bookingService.payBooking(booking.reference, 'checkin-attendee', 'mock-success');

    const attempts = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        repository.claimBookingCheckin({
          reference: booking.reference,
          eventId: event.id,
          staffUserId: staffUser.id,
          checkedAt: 10_000 + index,
        })),
    );
    const winners = attempts.filter(Boolean);
    assert.equal(winners.length, 1);
    assert.equal(winners[0].status, 'checked_in');

    const duplicate = await repository.findCheckinFailure(
      booking.reference,
      event.id,
      staffUser.id,
    );
    assert.equal(duplicate.status, 'checked_in');
    assert.equal(duplicate.checkedAt, winners[0].checkedAt);
    assert.equal(
      repository.database.prepare(
        'SELECT checked_at FROM bookings WHERE reference = ?',
      ).get(booking.reference).checked_at,
      winners[0].checkedAt,
    );
  });
});

test('SQLite data persists after reopening and seeding is idempotent', async () => {
  await withTemporaryDatabase(async ({ databasePath, database, repository }) => {
    const seeded = await seedDatabase(repository);
    const booking = {
      id: 'persistent-booking-id',
      reference: 'PERSIST01',
      userId: 'persistent-attendee',
      tierId: seeded.tier.id,
      quantity: 1,
      amountCents: seeded.tier.priceCents,
      status: 'pending',
    };
    await repository.createBooking(booking);
    const seededAgain = await seedDatabase(repository);
    assert.equal(seededAgain.event.id, seeded.event.id);
    assert.equal(seededAgain.tier.id, seeded.tier.id);
    assert.deepEqual(await repository.listBookings(), [booking]);

    database.close();
    const reopened = createDatabase(databasePath);
    try {
      const reopenedRepository = new SqliteRepository(reopened);
      assert.deepEqual(await reopenedRepository.findEventById(seeded.event.id), seeded.event);
      assert.deepEqual(await reopenedRepository.findTierById(seeded.tier.id), seeded.tier);
      assert.deepEqual(await reopenedRepository.findBookingByReference(booking.reference), booking);
      assert.deepEqual(await seedDatabase(reopenedRepository), seeded);
      assert.deepEqual(await reopenedRepository.listBookings(), [booking]);
    } finally {
      reopened.close();
    }
  });
});

test('SQLite enforces ticket inventory CHECK constraints independently of SOLD_OUT rules', async () => {
  await withTemporaryDatabase(async ({ database, repository }) => {
    const event = await repository.createEvent({
      id: 'constraint-event',
      organizerId: 'constraint-organizer',
      title: 'Constraint Test',
      city: 'Lagos',
      venue: '',
      startsAt: '2027-06-15T17:00:00.000Z',
      status: 'published',
      tierIds: [],
    });
    const tier = await repository.createTier({
      id: 'constraint-tier',
      eventId: event.id,
      name: 'One Seat',
      priceCents: 100,
      capacity: 1,
      sold: 0,
      reserved: 0,
    });

    await assert.rejects(
      repository.saveTier({ ...tier, sold: 2 }),
      /CHECK constraint failed: sold >= 0 AND sold <= capacity/,
    );
    assert.equal((await repository.findTierById(tier.id)).sold, 0);
    assert.throws(
      () => database.prepare('INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold) VALUES (?, ?, ?, ?, ?, ?)').run(
        'bad-foreign-key-tier',
        'missing-event',
        'Invalid',
        100,
        1,
        0,
      ),
      /FOREIGN KEY constraint failed/,
    );
  });
});

test('SQLite-backed API data remains available after server and database restart', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-restart-test-'));
  const databasePath = path.join(directory, 'ticketing.db');
  let database = createDatabase(databasePath);
  let event;
  let booking;

  try {
    const repository = new SqliteRepository(database);
    await withApiServer(repository, async (baseUrl) => {
      const eventResponse = await fetch(`${baseUrl}/api/events`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: bearer('restart-organizer', 'organizer'),
        },
        body: JSON.stringify({
          title: 'Restart Test Event',
          city: 'Lagos',
          venue: 'Yaba Hub',
          startsAt: '2027-06-15T17:00:00.000Z',
        }),
      });

      test('SQLite migrates existing Build 6 records and persists registered users after restart', async () => {
        const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-migration-test-'));
        const databasePath = path.join(directory, 'legacy.db');
        const legacy = new DatabaseSync(databasePath);
        legacy.exec(`
          PRAGMA foreign_keys = ON;
          CREATE TABLE users (
            id TEXT PRIMARY KEY,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          CREATE TABLE events (
            id TEXT PRIMARY KEY,
            organizer_id TEXT NOT NULL REFERENCES users(id),
            title TEXT NOT NULL,
            city TEXT NOT NULL,
            venue TEXT NOT NULL DEFAULT '',
            starts_at TEXT NOT NULL,
            status TEXT NOT NULL
          );
          CREATE TABLE ticket_tiers (
            id TEXT PRIMARY KEY,
            event_id TEXT NOT NULL REFERENCES events(id),
            name TEXT NOT NULL,
            price_cents INTEGER NOT NULL,
            capacity INTEGER NOT NULL,
            sold INTEGER NOT NULL DEFAULT 0,
            reserved INTEGER NOT NULL DEFAULT 0
          );
          CREATE TABLE bookings (
            id TEXT PRIMARY KEY,
            reference TEXT NOT NULL UNIQUE,
            user_id TEXT NOT NULL REFERENCES users(id),
            tier_id TEXT NOT NULL REFERENCES ticket_tiers(id),
            quantity INTEGER NOT NULL,
            amount_cents INTEGER NOT NULL,
            status TEXT NOT NULL
          );
          INSERT INTO users (id) VALUES ('legacy-organizer'), ('legacy-attendee');
          INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status)
            VALUES ('legacy-event', 'legacy-organizer', 'Legacy event', 'Lagos', 'Hall', '2027-06-15T17:00:00.000Z', 'published');
          INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold)
            VALUES ('legacy-tier', 'legacy-event', 'General', 2500, 4, 1);
          INSERT INTO bookings (id, reference, user_id, tier_id, quantity, amount_cents, status)
            VALUES ('legacy-booking', 'LEGACY01', 'legacy-attendee', 'legacy-tier', 1, 2500, 'paid');
        `);
        legacy.close();

        let database;
        try {
          database = createDatabase(databasePath);
          let repository = new SqliteRepository(database);
          assert.ok(database.prepare('PRAGMA table_info(bookings)').all()
            .some(({ name }) => name === 'checked_at'));
          assert.equal(database.prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'event_staff'",
          ).get()?.name, 'event_staff');
          assert.equal((await repository.findEventById('legacy-event')).title, 'Legacy event');
          assert.equal((await repository.findBookingByReference('LEGACY01')).status, 'paid');
          assert.equal(database.prepare(
            'SELECT email, password_hash, role FROM users WHERE id = ?',
          ).get('legacy-attendee').email, null);

          const auth = createAuthService(repository);
          const account = await auth.signup({
            email: 'Persistent@example.com',
            password: 'secure-password',
            role: 'attendee',
          });
          assert.equal(account.user.email, 'persistent@example.com');
          database.close();

          database = createDatabase(databasePath);
          repository = new SqliteRepository(database);
          const loggedIn = await createAuthService(repository).login({
            email: 'PERSISTENT@example.com',
            password: 'secure-password',
          });
          assert.equal(loggedIn.user.id, account.user.id);
          assert.equal((await repository.findEventById('legacy-event')).title, 'Legacy event');
          assert.equal((await repository.findBookingByReference('LEGACY01')).status, 'paid');
          assert.throws(
            () => database.prepare('INSERT INTO users (id, email, password_hash, role) VALUES (?, ?, ?, ?)').run(
              'duplicate-email',
              'persistent@example.com',
              'hash',
              'attendee',
            ),
            /UNIQUE constraint failed: users.email/,
          );
        } finally {
          if (database?.isOpen) database.close();
          rmSync(directory, { recursive: true, force: true });
        }
      });
      assert.equal(eventResponse.status, 201);
      event = await eventResponse.json();

      const tierResponse = await fetch(`${baseUrl}/api/events/${event.id}/tiers`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: bearer('restart-organizer', 'organizer'),
        },
        body: JSON.stringify({ name: 'General', priceCents: 2500, capacity: 3 }),
      });
      assert.equal(tierResponse.status, 201);
      const tier = await tierResponse.json();

      const publishResponse = await fetch(`${baseUrl}/api/events/${event.id}/publish`, {
        method: 'POST',
        headers: { authorization: bearer('restart-organizer', 'organizer') },
      });
      assert.equal(publishResponse.status, 200);

      const bookingResponse = await fetch(`${baseUrl}/api/bookings`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: bearer('restart-attendee', 'attendee'),
        },
        body: JSON.stringify({ tierId: tier.id, quantity: 1 }),
      });
      assert.equal(bookingResponse.status, 201);
      booking = await bookingResponse.json();
    });

    database.close();
    database = createDatabase(databasePath);
    const reopenedRepository = new SqliteRepository(database);
    await withApiServer(reopenedRepository, async (baseUrl) => {
      const eventResponse = await fetch(`${baseUrl}/api/events/${event.id}`);
      assert.equal(eventResponse.status, 200);
      assert.equal((await eventResponse.json()).id, event.id);

      const bookingResponse = await fetch(`${baseUrl}/api/bookings/${booking.reference}`, {
        headers: { authorization: bearer('restart-attendee', 'attendee') },
      });
      assert.equal(bookingResponse.status, 200);
      assert.equal((await bookingResponse.json()).status, 'pending');
    });
  } finally {
    if (database.isOpen) database.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
