import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDatabase } from '../src/db/connection.js';
import { newId } from '../src/domain/ids.js';
import { SqliteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';

async function withSharedSqlite(run) {
  const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-oversell-test-'));
  const database = createDatabase(path.join(directory, 'shared.db'));
  try {
    await run({ database, repository: new SqliteRepository(database) });
  } finally {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

async function createOneSeatTier(repository, capacity = 1) {
  const event = await repository.createEvent({
    id: newId(),
    organizerId: 'oversell-organizer',
    title: 'Concurrency Test',
    city: 'Lagos',
    venue: 'Test Venue',
    startsAt: '2027-06-15T17:00:00.000Z',
    status: 'published',
    tierIds: [],
  });
  return repository.createTier({
    id: newId(),
    eventId: event.id,
    name: 'Last Seat',
    priceCents: 2500,
    capacity,
    sold: 0,
    reserved: 0,
  });
}

test('50 simultaneous SQLite bookings for one seat yield one booking and 49 SOLD_OUT errors', async () => {
  await withSharedSqlite(async ({ repository }) => {
    const tier = await createOneSeatTier(repository);
    const bookingService = createBookingService(repository, createMockPaymentGateway());
    const attempts = await Promise.all(
      Array.from({ length: 50 }, (_, index) =>
        bookingService.createBooking({ tierId: tier.id, quantity: 1 }, `attendee-${index}`)
          .then((booking) => ({ booking }))
          .catch((error) => ({ error })),
      ),
    );
    const successful = attempts.filter(({ booking }) => booking);
    const failed = attempts.filter(({ error }) => error);

    assert.equal(successful.length, 1);
    assert.equal(failed.length, 49);
    assert.ok(failed.every(({ error }) => error.code === 'SOLD_OUT'));
    assert.equal(
      failed.filter(({ error }) => /constraint failed/i.test(error.message)).length,
      0,
    );
    assert.equal((await repository.listBookings()).length, 1);
    assert.equal((await repository.findTierById(tier.id)).sold, 1);
  });
});

test('booking insert failure rolls back the conditional inventory reservation', async () => {
  await withSharedSqlite(async ({ repository }) => {
    const tier = await createOneSeatTier(repository, 2);
    const existingBooking = {
      id: newId(),
      reference: 'DUPLICATE1',
      userId: 'attendee-existing',
      tierId: tier.id,
      quantity: 1,
      amountCents: 2500,
      status: 'pending',
    };
    await repository.createBooking(existingBooking);

    await assert.rejects(
      repository.createBookingWithInventory({
        ...existingBooking,
        id: newId(),
        userId: 'attendee-retry',
      }),
      /UNIQUE constraint failed: bookings.reference/,
    );

    assert.equal((await repository.findTierById(tier.id)).sold, 0);
    assert.deepEqual(await repository.listBookings(), [existingBooking]);
  });
});