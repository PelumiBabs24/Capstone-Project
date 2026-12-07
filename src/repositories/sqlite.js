import { DomainError } from '../domain/errors.js';

function copy(value) {
  return structuredClone(value);
}

function ensureUser(database, userId) {
  database.prepare('INSERT INTO users (id) VALUES (?) ON CONFLICT(id) DO NOTHING').run(userId);
}

function mapEvent(row, tierIds) {
  return {
    id: row.id,
    organizerId: row.organizer_id,
    title: row.title,
    city: row.city,
    venue: row.venue,
    startsAt: row.starts_at,
    status: row.status,
    tierIds,
  };
}

function mapTier(row) {
  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    priceCents: row.price_cents,
    capacity: row.capacity,
    sold: row.sold,
    reserved: row.reserved,
  };
}

function mapBooking(row) {
  return {
    id: row.id,
    reference: row.reference,
    userId: row.user_id,
    tierId: row.tier_id,
    quantity: row.quantity,
    amountCents: row.amount_cents,
    status: row.status,
  };
}

function mapSafeUser(row) {
  return row ? { id: row.id, email: row.email, role: row.role } : undefined;
}

export class SqliteRepository {
  constructor(database) {
    this.database = database;
  }

  async createUser(user) {
    try {
      this.database.prepare(`
        INSERT INTO users (id, email, password_hash, role)
        VALUES (?, ?, ?, ?)
      `).run(user.id, user.email, user.passwordHash, user.role);
    } catch (error) {
      if (/UNIQUE constraint failed: users\.email/.test(error.message)) {
        throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
      }
      throw error;
    }
    return mapSafeUser(this.database.prepare(
      'SELECT id, email, role FROM users WHERE id = ?',
    ).get(user.id));
  }

  async findUserByEmail(email) {
    const row = this.database.prepare(
      'SELECT id, email, password_hash, role FROM users WHERE email = ?',
    ).get(email);
    return row
      ? { id: row.id, email: row.email, passwordHash: row.password_hash, role: row.role }
      : undefined;
  }

  async findUserById(id) {
    return mapSafeUser(this.database.prepare(
      'SELECT id, email, role FROM users WHERE id = ?',
    ).get(id));
  }

  async createEvent(event) {
    ensureUser(this.database, event.organizerId);
    this.database.prepare(`
      INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      event.id,
      event.organizerId,
      event.title,
      event.city,
      event.venue,
      event.startsAt,
      event.status,
    );
    return this.findEventById(event.id);
  }

  async findEventById(id) {
    const row = this.database.prepare('SELECT * FROM events WHERE id = ?').get(id);
    if (!row) return undefined;
    const tierIds = this.database
      .prepare('SELECT id FROM ticket_tiers WHERE event_id = ? ORDER BY rowid')
      .all(id)
      .map((tier) => tier.id);
    return copy(mapEvent(row, tierIds));
  }

  async listEvents() {
    const rows = this.database.prepare('SELECT * FROM events ORDER BY rowid').all();
    const tierIdsByEvent = new Map(rows.map(({ id }) => [id, []]));
    for (const tier of this.database
      .prepare('SELECT id, event_id FROM ticket_tiers ORDER BY rowid')
      .all()) {
      tierIdsByEvent.get(tier.event_id)?.push(tier.id);
    }
    return rows.map((row) => copy(mapEvent(row, tierIdsByEvent.get(row.id))));
  }

  async saveEvent(event) {
    ensureUser(this.database, event.organizerId);
    this.database.prepare(`
      INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        organizer_id = excluded.organizer_id,
        title = excluded.title,
        city = excluded.city,
        venue = excluded.venue,
        starts_at = excluded.starts_at,
        status = excluded.status
    `).run(
      event.id,
      event.organizerId,
      event.title,
      event.city,
      event.venue,
      event.startsAt,
      event.status,
    );
    return this.findEventById(event.id);
  }

  async createTier(tier) {
    this.database.prepare(`
      INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold, reserved)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      tier.id,
      tier.eventId,
      tier.name,
      tier.priceCents,
      tier.capacity,
      tier.sold,
      tier.reserved ?? 0,
    );
    return copy({ ...tier, reserved: tier.reserved ?? 0 });
  }

  async findTierById(id) {
    const row = this.database.prepare('SELECT * FROM ticket_tiers WHERE id = ?').get(id);
    return row ? copy(mapTier(row)) : undefined;
  }

  async listTiers() {
    return this.database
      .prepare('SELECT * FROM ticket_tiers ORDER BY rowid')
      .all()
      .map((row) => copy(mapTier(row)));
  }

  async saveTier(tier) {
    this.database.prepare(`
      INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold, reserved)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        event_id = excluded.event_id,
        name = excluded.name,
        price_cents = excluded.price_cents,
        capacity = excluded.capacity,
        sold = excluded.sold,
        reserved = excluded.reserved
    `).run(
      tier.id,
      tier.eventId,
      tier.name,
      tier.priceCents,
      tier.capacity,
      tier.sold,
      tier.reserved ?? 0,
    );
    return this.findTierById(tier.id);
  }

  async createBooking(booking) {
    ensureUser(this.database, booking.userId);
    this.database.prepare(`
      INSERT INTO bookings (id, reference, user_id, tier_id, quantity, amount_cents, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      booking.id,
      booking.reference,
      booking.userId,
      booking.tierId,
      booking.quantity,
      booking.amountCents,
      booking.status,
    );
    return copy(booking);
  }

  async createBookingWithInventory(booking) {
    this.database.exec('BEGIN IMMEDIATE');
    let transactionOpen = true;

    try {
      ensureUser(this.database, booking.userId);
      const reservation = this.database.prepare(`
        UPDATE ticket_tiers
        SET sold = sold + ?
        WHERE id = ? AND sold + ? + reserved <= capacity
      `).run(booking.quantity, booking.tierId, booking.quantity);

      if (reservation.changes !== 1) {
        this.database.exec('ROLLBACK');
        transactionOpen = false;
        throw new DomainError('SOLD_OUT', 'The requested tickets are sold out');
      }

      this.database.prepare(`
        INSERT INTO bookings (id, reference, user_id, tier_id, quantity, amount_cents, status)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        booking.id,
        booking.reference,
        booking.userId,
        booking.tierId,
        booking.quantity,
        booking.amountCents,
        booking.status,
      );

      this.database.exec('COMMIT');
      transactionOpen = false;
      return copy(booking);
    } catch (error) {
      if (transactionOpen) this.database.exec('ROLLBACK');
      throw error;
    }
  }

  async findBookingByReference(reference) {
    const row = this.database
      .prepare('SELECT * FROM bookings WHERE reference = ?')
      .get(reference);
    return row ? copy(mapBooking(row)) : undefined;
  }

  async listBookings() {
    return this.database
      .prepare('SELECT * FROM bookings ORDER BY rowid')
      .all()
      .map((row) => copy(mapBooking(row)));
  }

  async saveBooking(booking) {
    ensureUser(this.database, booking.userId);
    this.database.prepare(`
      INSERT INTO bookings (id, reference, user_id, tier_id, quantity, amount_cents, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        reference = excluded.reference,
        user_id = excluded.user_id,
        tier_id = excluded.tier_id,
        quantity = excluded.quantity,
        amount_cents = excluded.amount_cents,
        status = excluded.status
    `).run(
      booking.id,
      booking.reference,
      booking.userId,
      booking.tierId,
      booking.quantity,
      booking.amountCents,
      booking.status,
    );
    return copy(booking);
  }
}