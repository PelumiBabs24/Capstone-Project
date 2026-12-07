import { DomainError } from '../domain/errors.js';
import { seatsLeft, soldOutError } from '../domain/validation.js';

function copy(value) {
  return structuredClone(value);
}

export class MemoryRepository {
  #users = new Map();
  #userIdsByEmail = new Map();
  #events = new Map();
  #tiers = new Map();
  #bookings = new Map();
  #bookingIdsByReference = new Map();
  #waitlistEntries = new Map();
  #waitlistOffers = new Map();

  async createUser(user) {
    if (this.#userIdsByEmail.has(user.email)) {
      throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
    }
    const stored = copy(user);
    this.#users.set(stored.id, stored);
    this.#userIdsByEmail.set(stored.email, stored.id);
    return { id: stored.id, email: stored.email, role: stored.role };
  }

  async findUserByEmail(email) {
    const id = this.#userIdsByEmail.get(email);
    const user = id === undefined ? undefined : this.#users.get(id);
    return user ? copy(user) : undefined;
  }

  async findUserById(id) {
    const user = this.#users.get(id);
    return user ? { id: user.id, email: user.email, role: user.role } : undefined;
  }

  async createEvent(event) {
    this.#events.set(event.id, copy(event));
    return copy(event);
  }

  async findEventById(id) {
    const event = this.#events.get(id);
    return event ? copy(event) : undefined;
  }

  async listEvents() {
    return [...this.#events.values()].map(copy);
  }

  async saveEvent(event) {
    this.#events.set(event.id, copy(event));
    return copy(event);
  }

  async createTier(tier) {
    this.#tiers.set(tier.id, copy(tier));
    return copy(tier);
  }

  async findTierById(id) {
    const tier = this.#tiers.get(id);
    return tier ? copy(tier) : undefined;
  }

  async listTiers() {
    return [...this.#tiers.values()].map(copy);
  }

  async saveTier(tier) {
    this.#tiers.set(tier.id, copy(tier));
    return copy(tier);
  }

  async createBooking(booking) {
    const stored = copy(booking);
    this.#bookings.set(stored.id, stored);
    this.#bookingIdsByReference.set(stored.reference, stored.id);
    return copy(stored);
  }

  async createBookingWithInventory(booking) {
    const tier = this.#tiers.get(booking.tierId);
    if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
    if (seatsLeft(tier) < booking.quantity) throw soldOutError(tier);

    const storedTier = copy({ ...tier, sold: tier.sold + booking.quantity });
    const storedBooking = copy(booking);
    this.#tiers.set(storedTier.id, storedTier);
    this.#bookings.set(storedBooking.id, storedBooking);
    this.#bookingIdsByReference.set(storedBooking.reference, storedBooking.id);
    return copy(storedBooking);
  }

  async findBookingByReference(reference) {
    const id = this.#bookingIdsByReference.get(reference);
    const booking = id === undefined ? undefined : this.#bookings.get(id);
    return booking ? copy(booking) : undefined;
  }

  async listBookings() {
    return [...this.#bookings.values()].map(copy);
  }

  async listExpiredPendingBookings(cutoff) {
    return [...this.#bookings.values()]
      .filter((booking) => booking.status === 'pending' &&
        Number.isFinite(booking.createdAt) && booking.createdAt < cutoff)
      .sort((left, right) => left.createdAt - right.createdAt)
      .map(copy);
  }

  async compareAndSetBookingStatus(reference, expectedStatus, nextStatus) {
    const id = this.#bookingIdsByReference.get(reference);
    const booking = id === undefined ? undefined : this.#bookings.get(id);
    if (!booking || booking.status !== expectedStatus) return undefined;
    const updated = { ...booking, status: nextStatus };
    this.#bookings.set(updated.id, updated);
    return copy(updated);
  }

  async compareAndSetBookingStatusAndReleaseSeats(
    reference,
    expectedStatus,
    nextStatus,
    refundAmountCents,
    expiredAt,
  ) {
    const id = this.#bookingIdsByReference.get(reference);
    const booking = id === undefined ? undefined : this.#bookings.get(id);
    if (!booking || booking.status !== expectedStatus) return undefined;
    const tier = this.#tiers.get(booking.tierId);
    if (!tier || tier.sold < booking.quantity) {
      throw new DomainError('INVALID_STATE', 'Booking seats cannot be released in the current inventory state');
    }

    const updated = {
      ...booking,
      status: nextStatus,
      ...(refundAmountCents === undefined ? {} : { refundAmountCents }),
      ...(expiredAt === undefined ? {} : { expiredAt }),
    };
    this.#tiers.set(tier.id, { ...tier, sold: tier.sold - booking.quantity });
    this.#bookings.set(updated.id, updated);
    return copy(updated);
  }

  async createWaitlistEntry(entry) {
    const tier = this.#tiers.get(entry.tierId);
    if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
    if (seatsLeft(tier) > 0) {
      throw new DomainError('NOT_SOLD_OUT', 'Seats are available, so book them instead');
    }
    const existing = [...this.#waitlistEntries.values()].some((candidate) =>
      candidate.tierId === entry.tierId &&
      candidate.userId === entry.userId &&
      ['waiting', 'offered'].includes(candidate.status));
    if (existing) {
      throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this waitlist');
    }

    const position = [...this.#waitlistEntries.values()]
      .filter((candidate) => candidate.tierId === entry.tierId && candidate.status === 'waiting')
      .length + 1;
    const stored = { ...entry, status: 'waiting' };
    this.#waitlistEntries.set(stored.id, stored);
    return { ...copy(stored), position };
  }

  async listWaitingWaitlistEntries(tierId) {
    return [...this.#waitlistEntries.values()]
      .filter((entry) => entry.tierId === tierId && entry.status === 'waiting')
      .map(copy);
  }

  async createWaitlistOffer(offer) {
    const entry = this.#waitlistEntries.get(offer.entryId);
    if (!entry || entry.status !== 'waiting') return undefined;
    const tier = this.#tiers.get(entry.tierId);
    if (!tier || seatsLeft(tier) < entry.quantity) return undefined;

    this.#tiers.set(tier.id, { ...tier, reserved: (tier.reserved ?? 0) + entry.quantity });
    this.#waitlistEntries.set(entry.id, { ...entry, status: 'offered' });
    const stored = {
      ...offer,
      tierId: entry.tierId,
      userId: entry.userId,
      quantity: entry.quantity,
      status: 'offered',
    };
    this.#waitlistOffers.set(stored.id, stored);
    return copy(stored);
  }

  async findWaitlistOfferById(id) {
    const offer = this.#waitlistOffers.get(id);
    return offer ? copy(offer) : undefined;
  }

  async listActiveWaitlistOffers(userId) {
    return [...this.#waitlistOffers.values()]
      .filter((offer) => offer.userId === userId && offer.status === 'offered')
      .sort((left, right) => left.expiresAt - right.expiresAt)
      .map(copy);
  }

  async expireWaitlistOffers(now) {
    const expired = [];
    for (const offer of this.#waitlistOffers.values()) {
      if (offer.status !== 'offered' || offer.expiresAt > now) continue;
      const tier = this.#tiers.get(offer.tierId);
      if (!tier || tier.reserved < offer.quantity) {
        throw new DomainError('INVALID_STATE', 'Waitlist offer reservation cannot be released');
      }

      this.#tiers.set(tier.id, { ...tier, reserved: tier.reserved - offer.quantity });
      this.#waitlistOffers.set(offer.id, { ...offer, status: 'expired' });
      const entry = this.#waitlistEntries.get(offer.entryId);
      if (entry?.status === 'offered') {
        this.#waitlistEntries.set(entry.id, { ...entry, status: 'expired' });
      }
      expired.push({ ...copy(offer), status: 'expired' });
    }
    return expired;
  }

  async acceptWaitlistOffer(id, booking, now) {
    const offer = this.#waitlistOffers.get(id);
    if (!offer || offer.status !== 'offered' || offer.expiresAt <= now) return undefined;
    const tier = this.#tiers.get(offer.tierId);
    if (!tier || tier.reserved < offer.quantity) {
      throw new DomainError('INVALID_STATE', 'Waitlist offer reservation cannot be accepted');
    }

    this.#tiers.set(tier.id, {
      ...tier,
      reserved: tier.reserved - offer.quantity,
      sold: tier.sold + offer.quantity,
    });
    this.#waitlistOffers.set(id, { ...offer, status: 'accepted' });
    const entry = this.#waitlistEntries.get(offer.entryId);
    if (entry) this.#waitlistEntries.set(entry.id, { ...entry, status: 'accepted' });
    const storedBooking = copy(booking);
    this.#bookings.set(storedBooking.id, storedBooking);
    this.#bookingIdsByReference.set(storedBooking.reference, storedBooking.id);
    return copy(storedBooking);
  }

  async saveBooking(booking) {
    const stored = copy(booking);
    this.#bookings.set(stored.id, stored);
    this.#bookingIdsByReference.set(stored.reference, stored.id);
    return copy(stored);
  }
}