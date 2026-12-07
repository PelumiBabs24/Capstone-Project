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

  async saveBooking(booking) {
    const stored = copy(booking);
    this.#bookings.set(stored.id, stored);
    this.#bookingIdsByReference.set(stored.reference, stored.id);
    return copy(stored);
  }
}