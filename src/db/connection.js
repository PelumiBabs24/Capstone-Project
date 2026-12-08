import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const DEFAULT_DATABASE_PATH = fileURLToPath(new URL('../../data/ticketing.db', import.meta.url));
const SCHEMA = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

function migrateUsers(database) {
  const columns = new Set(
    database.prepare('PRAGMA table_info(users)').all().map(({ name }) => name),
  );
  if (!columns.has('email')) database.exec('ALTER TABLE users ADD COLUMN email TEXT');
  if (!columns.has('password_hash')) database.exec('ALTER TABLE users ADD COLUMN password_hash TEXT');
  if (!columns.has('role')) {
    database.exec(`
      ALTER TABLE users ADD COLUMN role TEXT
      CHECK (role IS NULL OR role IN ('attendee', 'organizer', 'staff'))
    `);
  }
  database.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique
    ON users(email) WHERE email IS NOT NULL
  `);
}

function migrateBookings(database) {
  const columns = new Set(
    database.prepare('PRAGMA table_info(bookings)').all().map(({ name }) => name),
  );
  if (!columns.has('created_at')) {
    database.exec('ALTER TABLE bookings ADD COLUMN created_at INTEGER');
  }
  if (!columns.has('refund_amount_cents')) {
    database.exec(`
      ALTER TABLE bookings ADD COLUMN refund_amount_cents INTEGER
      CHECK (refund_amount_cents IS NULL OR refund_amount_cents >= 0)
    `);
  }
  if (!columns.has('expired_at')) {
    database.exec('ALTER TABLE bookings ADD COLUMN expired_at INTEGER');
  }
  if (!columns.has('checked_at')) {
    database.exec('ALTER TABLE bookings ADD COLUMN checked_at INTEGER');
  }

  const { sql } = database.prepare(`
    SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'bookings'
  `).get();
  if (!sql.includes("'checked_in'")) {
    database.exec('BEGIN IMMEDIATE');
    try {
      database.exec(`
        CREATE TABLE bookings_build9 (
          id TEXT PRIMARY KEY,
          reference TEXT NOT NULL UNIQUE,
          user_id TEXT NOT NULL REFERENCES users(id),
          tier_id TEXT NOT NULL REFERENCES ticket_tiers(id),
          quantity INTEGER NOT NULL CHECK (quantity >= 1 AND quantity <= 10),
          amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
          status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'cancelled', 'refunded', 'checked_in')),
          created_at INTEGER,
          refund_amount_cents INTEGER CHECK (refund_amount_cents IS NULL OR refund_amount_cents >= 0),
          expired_at INTEGER,
          checked_at INTEGER
        );
        INSERT INTO bookings_build9 (
          id, reference, user_id, tier_id, quantity, amount_cents, status,
          created_at, refund_amount_cents, expired_at, checked_at
        )
        SELECT
          id, reference, user_id, tier_id, quantity, amount_cents, status,
          created_at, refund_amount_cents, expired_at, checked_at
        FROM bookings;
        DROP TABLE bookings;
        ALTER TABLE bookings_build9 RENAME TO bookings;
      `);
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }
}

export function createDatabase(databasePath = process.env.DATABASE_PATH || DEFAULT_DATABASE_PATH) {
  if (typeof databasePath !== 'string' || databasePath.trim() === '') {
    throw new TypeError('databasePath must be a non-empty string');
  }

  const resolvedPath = databasePath === ':memory:' ? databasePath : path.resolve(databasePath);
  if (resolvedPath !== ':memory:') {
    mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const database = new DatabaseSync(resolvedPath);
  try {
    database.exec(SCHEMA);
    migrateUsers(database);
    migrateBookings(database);
  } catch (error) {
    database.close();
    throw error;
  }
  return database;
}
