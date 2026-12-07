import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { createDatabase } from '../src/db/connection.js';
import { newId } from '../src/domain/ids.js';
import { SqliteRepository } from '../src/repositories/sqlite.js';

const SEEDED_EVENT = Object.freeze({
  id: 'seed-event-lagos-meetup',
  organizerId: 'seed-organizer',
  title: 'Lagos Tech Meetup',
  city: 'Lagos',
  venue: 'Yaba Hub',
  startsAt: '2027-06-15T17:00:00.000Z',
  status: 'published',
  tierIds: [],
});

const SEEDED_TIER = Object.freeze({
  id: 'seed-tier-general',
  eventId: SEEDED_EVENT.id,
  name: 'General',
  priceCents: 500000,
  capacity: 50,
  sold: 0,
  reserved: 0,
});

export async function seedDatabase(repository) {
  if (!(await repository.findEventById(SEEDED_EVENT.id))) {
    await repository.createEvent(SEEDED_EVENT);
  }

  const existingTier = await repository.findTierById(SEEDED_TIER.id);

  if (!existingTier) {
    await repository.createTier(SEEDED_TIER);
  } else if (existingTier.priceCents !== SEEDED_TIER.priceCents) {
    await repository.saveTier({
      ...existingTier,
      priceCents: SEEDED_TIER.priceCents,
    });
  }

  return {
    event: await repository.findEventById(SEEDED_EVENT.id),
    tier: await repository.findTierById(SEEDED_TIER.id),
  };
}

async function main() {
  const database = createDatabase();
  try {
    const { event, tier } = await seedDatabase(new SqliteRepository(database));
    console.log(`Seed ready: ${event.title} / ${tier.name} (${tier.capacity} seats).`);
  } finally {
    database.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
