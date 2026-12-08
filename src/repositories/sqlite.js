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
    ...(row.created_at === null || row.created_at === undefined
      ? {}
      : { createdAt: row.created_at }),
    ...(row.refund_amount_cents === null || row.refund_amount_cents === undefined
      ? {}
      : { refundAmountCents: row.refund_amount_cents }),
    ...(row.expired_at === null || row.expired_at === undefined
      ? {}
      : { expiredAt: row.expired_at }),
    ...(row.checked_at === null || row.checked_at === undefined
      ? {}
      : { checkedAt: row.checked_at }),
  };
}

function mapWaitlistEntry(row) {
  return {
    id: row.id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    status: row.status,
    createdAt: row.created_at,
  };
}

function mapWaitlistOffer(row) {
  return {
    id: row.id,
    entryId: row.entry_id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    status: row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

function mapSafeUser(row) {
  return row ? { id: row.id, email: row.email, role: row.role } : undefined;
}

function withImmediateTransaction(database, action) {
  database.exec('BEGIN IMMEDIATE');
  let transactionOpen = true;
  try {
    const result = action();
    database.exec('COMMIT');
    transactionOpen = false;
    return result;
  } catch (error) {
    if (transactionOpen) database.exec('ROLLBACK');
    throw error;
  }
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

  async createFirstOrganizer(user) {
    try {
      const result = this.database.prepare(`
        INSERT INTO users (id, email, password_hash, role)
        SELECT ?, ?, ?, 'organizer'
        WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'organizer')
      `).run(user.id, user.email, user.passwordHash);
      if (result.changes !== 1) return undefined;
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

  async listStaffAssignments(eventId) {
    return this.database.prepare(`
      SELECT staff_user_id, assigned_by, assigned_at
      FROM event_staff
      WHERE event_id = ?
      ORDER BY assigned_at, staff_user_id
    `).all(eventId).map((row) => ({
      staffUserId: row.staff_user_id,
      assignedBy: row.assigned_by,
      assignedAt: row.assigned_at,
    }));
  }

  async createStaffAssignment({ eventId, staffUserId, assignedBy, assignedAt }) {
    const created = withImmediateTransaction(this.database, () => {
      const user = this.database.prepare(`
        SELECT role FROM users WHERE id = ?
      `).get(staffUserId);
      if (!user || !['attendee', 'staff'].includes(user.role)) return false;
      this.database.prepare(`
        INSERT INTO event_staff (event_id, staff_user_id, assigned_by, assigned_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(event_id, staff_user_id) DO NOTHING
      `).run(eventId, staffUserId, assignedBy, assignedAt);
      return true;
    });
    if (!created) return undefined;
    const row = this.database.prepare(`
      SELECT staff_user_id, assigned_by, assigned_at
      FROM event_staff
      WHERE event_id = ? AND staff_user_id = ?
    `).get(eventId, staffUserId);
    return row
      ? {
          eventId,
          staffUserId: row.staff_user_id,
          assignedBy: row.assigned_by,
          assignedAt: row.assigned_at,
        }
      : undefined;
  }

  async deleteStaffAssignment(eventId, staffUserId) {
    const result = this.database.prepare(`
      DELETE FROM event_staff
      WHERE event_id = ? AND staff_user_id = ?
    `).run(eventId, staffUserId);
    return result.changes === 1;
  }

  async listEventsAssignedToStaff(staffUserId) {
    return this.database.prepare(`
      SELECT events.id, events.title, events.city, events.venue, events.starts_at, events.status
      FROM events
      JOIN event_staff ON event_staff.event_id = events.id
      WHERE event_staff.staff_user_id = ?
      ORDER BY events.starts_at, events.id
    `).all(staffUserId).map((row) => ({
      id: row.id,
      title: row.title,
      city: row.city,
      venue: row.venue,
      startsAt: row.starts_at,
      status: row.status,
    }));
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
      INSERT INTO bookings (
        id, reference, user_id, tier_id, quantity, amount_cents, status,
        created_at, refund_amount_cents
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      booking.id,
      booking.reference,
      booking.userId,
      booking.tierId,
      booking.quantity,
      booking.amountCents,
      booking.status,
      booking.createdAt ?? null,
      booking.refundAmountCents ?? null,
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
        INSERT INTO bookings (
          id, reference, user_id, tier_id, quantity, amount_cents, status,
          created_at, refund_amount_cents
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        booking.id,
        booking.reference,
        booking.userId,
        booking.tierId,
        booking.quantity,
        booking.amountCents,
        booking.status,
        booking.createdAt ?? null,
        booking.refundAmountCents ?? null,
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

  async claimBookingCheckin({ reference, eventId, staffUserId, checkedAt }) {
    const result = this.database.prepare(`
      UPDATE bookings
      SET status = 'checked_in', checked_at = ?
      WHERE reference = ?
        AND status = 'paid'
        AND checked_at IS NULL
        AND EXISTS (
          SELECT 1
          FROM ticket_tiers AS tier
          JOIN event_staff AS assignment
            ON assignment.event_id = tier.event_id
          WHERE tier.id = bookings.tier_id
            AND tier.event_id = ?
            AND assignment.staff_user_id = ?
        )
    `).run(checkedAt, reference, eventId, staffUserId);
    return result.changes === 1
      ? { reference, status: 'checked_in', checkedAt }
      : undefined;
  }

  async findCheckinFailure(reference, eventId, staffUserId) {
    const row = this.database.prepare(`
      SELECT
        bookings.status,
        bookings.checked_at,
        ticket_tiers.event_id,
        EXISTS (
          SELECT 1 FROM event_staff
          WHERE event_staff.event_id = ? AND event_staff.staff_user_id = ?
        ) AS staff_assigned
      FROM bookings
      LEFT JOIN ticket_tiers ON ticket_tiers.id = bookings.tier_id
      WHERE bookings.reference = ?
    `).get(eventId, staffUserId, reference);
    if (!row) return undefined;
    return {
      status: row.status,
      checkedAt: row.checked_at ?? undefined,
      eventId: row.event_id ?? undefined,
      staffAssigned: row.staff_assigned === 1,
    };
  }

  async listBookings() {
    return this.database
      .prepare('SELECT * FROM bookings ORDER BY rowid')
      .all()
      .map((row) => copy(mapBooking(row)));
  }

  async listExpiredPendingBookings(cutoff) {
    return this.database.prepare(`
      SELECT * FROM bookings
      WHERE status = 'pending' AND created_at IS NOT NULL AND created_at < ?
      ORDER BY created_at, rowid
    `).all(cutoff).map((row) => copy(mapBooking(row)));
  }

  async compareAndSetBookingStatus(reference, expectedStatus, nextStatus) {
    const updated = this.database.prepare(`
      UPDATE bookings SET status = ?
      WHERE reference = ? AND status = ?
    `).run(nextStatus, reference, expectedStatus);
    if (updated.changes !== 1) return undefined;
    return this.findBookingByReference(reference);
  }

  async compareAndSetBookingStatusAndReleaseSeats(
    reference,
    expectedStatus,
    nextStatus,
    refundAmountCents,
    expiredAt,
  ) {
    return withImmediateTransaction(this.database, () => {
      const current = this.database.prepare(`
        SELECT id, tier_id, quantity
        FROM bookings
        WHERE reference = ? AND status = ?
      `).get(reference, expectedStatus);
      if (!current) return undefined;

      const released = this.database.prepare(`
        UPDATE ticket_tiers
        SET sold = sold - ?
        WHERE id = ? AND sold >= ?
      `).run(current.quantity, current.tier_id, current.quantity);
      if (released.changes !== 1) {
        throw new DomainError('INVALID_STATE', 'Booking seats cannot be released in the current inventory state');
      }

      const updated = this.database.prepare(`
        UPDATE bookings
        SET status = ?, refund_amount_cents = ?, expired_at = ?
        WHERE id = ? AND status = ?
      `).run(
        nextStatus,
        refundAmountCents ?? null,
        expiredAt ?? null,
        current.id,
        expectedStatus,
      );
      if (updated.changes !== 1) return undefined;
      return copy(mapBooking(this.database.prepare(
        'SELECT * FROM bookings WHERE id = ?',
      ).get(current.id)));
    });
  }

  async createWaitlistEntry(entry) {
    return withImmediateTransaction(this.database, () => {
      const tier = this.database.prepare('SELECT * FROM ticket_tiers WHERE id = ?').get(entry.tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      if (tier.capacity - tier.sold - tier.reserved > 0) {
        throw new DomainError('NOT_SOLD_OUT', 'Seats are available, so book them instead');
      }
      const duplicate = this.database.prepare(`
        SELECT id FROM waitlist_entries
        WHERE tier_id = ? AND user_id = ? AND status IN ('waiting', 'offered')
      `).get(entry.tierId, entry.userId);
      if (duplicate) {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this waitlist');
      }

      ensureUser(this.database, entry.userId);
      const position = this.database.prepare(`
        SELECT COUNT(*) AS count FROM waitlist_entries
        WHERE tier_id = ? AND status = 'waiting'
      `).get(entry.tierId).count + 1;
      this.database.prepare(`
        INSERT INTO waitlist_entries (id, tier_id, user_id, quantity, status, created_at)
        VALUES (?, ?, ?, ?, 'waiting', ?)
      `).run(entry.id, entry.tierId, entry.userId, entry.quantity, entry.createdAt);
      return { ...copy(entry), status: 'waiting', position };
    });
  }

  async listWaitingWaitlistEntries(tierId) {
    return this.database.prepare(`
      SELECT * FROM waitlist_entries
      WHERE tier_id = ? AND status = 'waiting'
      ORDER BY rowid
    `).all(tierId).map((row) => copy(mapWaitlistEntry(row)));
  }

  async createWaitlistOffer(offer) {
    return withImmediateTransaction(this.database, () => {
      const entry = this.database.prepare(`
        SELECT * FROM waitlist_entries
        WHERE id = ? AND status = 'waiting'
      `).get(offer.entryId);
      if (!entry) return undefined;

      const reserved = this.database.prepare(`
        UPDATE ticket_tiers
        SET reserved = reserved + ?
        WHERE id = ? AND sold + reserved + ? <= capacity
      `).run(entry.quantity, entry.tier_id, entry.quantity);
      if (reserved.changes !== 1) return undefined;

      this.database.prepare(`
        UPDATE waitlist_entries
        SET status = 'offered'
        WHERE id = ? AND status = 'waiting'
      `).run(entry.id);
      this.database.prepare(`
        INSERT INTO waitlist_offers (
          id, entry_id, tier_id, user_id, quantity, status, created_at, expires_at
        )
        VALUES (?, ?, ?, ?, ?, 'offered', ?, ?)
      `).run(
        offer.id,
        entry.id,
        entry.tier_id,
        entry.user_id,
        entry.quantity,
        offer.createdAt,
        offer.expiresAt,
      );
      return copy(mapWaitlistOffer(this.database.prepare(
        'SELECT * FROM waitlist_offers WHERE id = ?',
      ).get(offer.id)));
    });
  }

  async findWaitlistOfferById(id) {
    const row = this.database.prepare('SELECT * FROM waitlist_offers WHERE id = ?').get(id);
    return row ? copy(mapWaitlistOffer(row)) : undefined;
  }

  async listActiveWaitlistOffers(userId) {
    return this.database.prepare(`
      SELECT * FROM waitlist_offers
      WHERE user_id = ? AND status = 'offered'
      ORDER BY expires_at, rowid
    `).all(userId).map((row) => copy(mapWaitlistOffer(row)));
  }

  async expireWaitlistOffers(now) {
    return withImmediateTransaction(this.database, () => {
      const candidates = this.database.prepare(`
        SELECT * FROM waitlist_offers
        WHERE status = 'offered' AND expires_at <= ?
        ORDER BY expires_at, rowid
      `).all(now);
      const expired = [];
      for (const offer of candidates) {
        const marked = this.database.prepare(`
          UPDATE waitlist_offers
          SET status = 'expired'
          WHERE id = ? AND status = 'offered' AND expires_at <= ?
        `).run(offer.id, now);
        if (marked.changes !== 1) continue;

        const released = this.database.prepare(`
          UPDATE ticket_tiers
          SET reserved = reserved - ?
          WHERE id = ? AND reserved >= ?
        `).run(offer.quantity, offer.tier_id, offer.quantity);
        if (released.changes !== 1) {
          throw new DomainError('INVALID_STATE', 'Waitlist offer reservation cannot be released');
        }
        this.database.prepare(`
          UPDATE waitlist_entries SET status = 'expired'
          WHERE id = ? AND status = 'offered'
        `).run(offer.entry_id);
        expired.push(copy(mapWaitlistOffer({ ...offer, status: 'expired' })));
      }
      return expired;
    });
  }

  async acceptWaitlistOffer(id, booking, now) {
    return withImmediateTransaction(this.database, () => {
      const offer = this.database.prepare(`
        SELECT * FROM waitlist_offers
        WHERE id = ? AND status = 'offered' AND expires_at > ?
      `).get(id, now);
      if (!offer) return undefined;

      const accepted = this.database.prepare(`
        UPDATE waitlist_offers SET status = 'accepted'
        WHERE id = ? AND status = 'offered' AND expires_at > ?
      `).run(id, now);
      if (accepted.changes !== 1) return undefined;

      const moved = this.database.prepare(`
        UPDATE ticket_tiers
        SET reserved = reserved - ?, sold = sold + ?
        WHERE id = ? AND reserved >= ?
      `).run(offer.quantity, offer.quantity, offer.tier_id, offer.quantity);
      if (moved.changes !== 1) {
        throw new DomainError('INVALID_STATE', 'Waitlist offer reservation cannot be accepted');
      }
      this.database.prepare(`
        UPDATE waitlist_entries SET status = 'accepted'
        WHERE id = ? AND status = 'offered'
      `).run(offer.entry_id);
      ensureUser(this.database, booking.userId);
      this.database.prepare(`
        INSERT INTO bookings (
          id, reference, user_id, tier_id, quantity, amount_cents, status, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        booking.id,
        booking.reference,
        booking.userId,
        booking.tierId,
        booking.quantity,
        booking.amountCents,
        booking.status,
        booking.createdAt,
      );
      return copy(mapBooking(this.database.prepare(
        'SELECT * FROM bookings WHERE id = ?',
      ).get(booking.id)));
    });
  }

  async saveBooking(booking) {
    ensureUser(this.database, booking.userId);
    this.database.prepare(`
      INSERT INTO bookings (
        id, reference, user_id, tier_id, quantity, amount_cents, status,
        created_at, refund_amount_cents
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        reference = excluded.reference,
        user_id = excluded.user_id,
        tier_id = excluded.tier_id,
        quantity = excluded.quantity,
        amount_cents = excluded.amount_cents,
        status = excluded.status,
        created_at = excluded.created_at,
        refund_amount_cents = excluded.refund_amount_cents
    `).run(
      booking.id,
      booking.reference,
      booking.userId,
      booking.tierId,
      booking.quantity,
      booking.amountCents,
      booking.status,
      booking.createdAt ?? null,
      booking.refundAmountCents ?? null,
    );
    return copy(booking);
  }
}
