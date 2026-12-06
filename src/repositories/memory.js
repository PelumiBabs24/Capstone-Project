function copy(value) {
  return structuredClone(value);
}

export class MemoryRepository {
  #events = new Map();
  #tiers = new Map();
  #bookings = new Map();
  #bookingIdsByReference = new Map();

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