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
  } catch (error) {
    database.close();
    throw error;
  }
  return database;
}