import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDatabase } from '../src/db/connection.js';
import { newId, newReference } from '../src/domain/ids.js';
import { SqliteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';

const CAPACITY = 50;
const INITIAL_SOLD = CAPACITY - 1;
const ATTEMPT_COUNT = 50;

async function runDemo() {
  const temporaryDirectory = mkdtempSync(path.join(tmpdir(), 'ticketing-oversell-'));
  const database = createDatabase(path.join(temporaryDirectory, 'oversell.db'));

  try {
    const repository = new SqliteRepository(database);
    const eventId = newId();
    const tierId = newId();
    await repository.createEvent({
      id: eventId,
      organizerId: 'oversell-organizer',
      title: 'Isolated Oversell Demonstration',
      city: 'Lagos',
      venue: 'Test Venue',
      startsAt: '2027-06-15T17:00:00.000Z',
      status: 'published',
      tierIds: [],
    });
    await repository.createTier({
      id: tierId,
      eventId,
      name: 'Last Seat',
      priceCents: 2500,
      capacity: CAPACITY,
      sold: INITIAL_SOLD,
      reserved: 0,
    });

    for (let index = 0; index < INITIAL_SOLD; index += 1) {
      await repository.createBooking({
        id: newId(),
        reference: newReference(),
        userId: `existing-attendee-${index}`,
        tierId,
        quantity: 1,
        amountCents: 2500,
        status: 'paid',
      });
    }

    const bookingService = createBookingService(repository, createMockPaymentGateway());
    const attempts = await Promise.all(
      Array.from({ length: ATTEMPT_COUNT }, (_, index) =>
        bookingService.createBooking({ tierId, quantity: 1 }, `new-attendee-${index}`)
          .then((booking) => ({ booking }))
          .catch((error) => ({ error })),
      ),
    );
    const successfulAttempts = attempts.filter(({ booking }) => booking);
    const failedAttempts = attempts.filter(({ error }) => error);
    const tier = await repository.findTierById(tierId);
    const bookings = (await repository.listBookings()).filter((booking) => booking.tierId === tierId);
    const seatsInBookingRecords = bookings.reduce((total, booking) => total + booking.quantity, 0);
    const soldOutFailures = failedAttempts.filter(({ error }) => error.code === 'SOLD_OUT').length;
    const checkConstraintFailures = failedAttempts.filter(({ error }) =>
      error.message.includes('CHECK constraint failed'),
    ).length;

    console.log(`Concurrent requests: ${ATTEMPT_COUNT}`);
    console.log(`Successful requests: ${successfulAttempts.length}`);
    console.log(`Failed requests: ${failedAttempts.length}`);
    console.log(`Proper SOLD_OUT responses: ${soldOutFailures}`);
    console.log(`SQLite CHECK constraint errors: ${checkConstraintFailures}`);
    console.log(`Seats claimed by these requests: ${successfulAttempts.reduce((total, { booking }) => total + booking.quantity, 0)}`);
    console.log(`Inventory sold counter: ${tier.sold} / ${tier.capacity}`);
    console.log(`Remaining seats by inventory counter: ${tier.capacity - tier.sold}`);
    console.log(`Seats represented by all booking rows: ${seatsInBookingRecords} / ${tier.capacity}`);
    console.log(`Overbooked seats recorded: ${Math.max(0, seatsInBookingRecords - tier.capacity)}`);
  } finally {
    database.close();
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

runDemo().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});