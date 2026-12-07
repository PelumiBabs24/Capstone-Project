import { MOCK_EVENTS } from './mockData.js';

export const MOCK_HOLD_DURATION_MS = 10 * 60 * 1000;
export const MOCK_PAYMENT_SUCCESS_TOKEN = 'mock-success';
export const MOCK_PAYMENT_DECLINE_TOKEN = 'mock-decline';

const events = structuredClone(MOCK_EVENTS);
const bookings = new Map();
let nextBooking = 1;

function availableSeats(tier) {
  return tier.capacity - tier.sold - tier.reserved;
}

function enrichTier(tier) {
  return { ...tier, availableSeats: availableSeats(tier) };
}

function enrichEvent(event) {
  const tiers = event.tiers.map(enrichTier);
  const cheapestPriceCents = tiers.length ? Math.min(...tiers.map((tier) => tier.priceCents)) : undefined;
  const available = tiers.reduce((total, tier) => total + tier.availableSeats, 0);
  return {
    id: event.id,
    organizerId: event.organizerId,
    title: event.title,
    city: event.city,
    venue: event.venue,
    startsAt: event.startsAt,
    status: event.status,
    tiers,
    cheapestPriceCents,
    availableSeats: available,
  };
}

function mockError(code, message, details) {
  const error = new Error(message);
  error.code = code;
  if (details) error.details = details;
  return error;
}

function delay() {
  return new Promise((resolve) => setTimeout(resolve, 40));
}

export async function listEvents(criteria = {}) {
  await delay();
  const q = typeof criteria.q === 'string' ? criteria.q.trim().toLowerCase() : '';
  const city = typeof criteria.city === 'string' ? criteria.city.trim().toLowerCase() : '';
  const maxPriceCents = criteria.maxPriceCents;

  let result = events
    .filter((event) => event.status === 'published')
    .map(enrichEvent)
    .filter((event) => {
      if (q && !event.title.toLowerCase().includes(q) && !event.venue.toLowerCase().includes(q)) return false;
      if (city && event.city.toLowerCase() !== city) return false;
      if (Number.isInteger(maxPriceCents) && event.cheapestPriceCents !== undefined && event.cheapestPriceCents > maxPriceCents) return false;
      if (criteria.onlyAvailable && event.availableSeats <= 0) return false;
      return true;
    });

  const sortBy = ['date', 'price', 'availability'].includes(criteria.sortBy) ? criteria.sortBy : 'date';
  result.sort((left, right) => {
    if (sortBy === 'price') {
      const priceOrder = (left.cheapestPriceCents ?? Infinity) - (right.cheapestPriceCents ?? Infinity);
      if (priceOrder !== 0) return priceOrder;
    } else if (sortBy === 'availability') {
      const availabilityOrder = right.availableSeats - left.availableSeats;
      if (availabilityOrder !== 0) return availabilityOrder;
    } else {
      const dateOrder = Date.parse(left.startsAt) - Date.parse(right.startsAt);
      if (dateOrder !== 0) return dateOrder;
    }
    return left.title.localeCompare(right.title) || left.id.localeCompare(right.id);
  });

  return result;
}

export async function getEvent(id) {
  await delay();
  const event = events.find((item) => item.id === id && item.status === 'published');
  if (!event) throw mockError('NOT_FOUND', 'Event not found');
  return enrichEvent(event);
}

export async function createBooking({ tierId, quantity } = {}) {
  await delay();
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
    throw mockError('VALIDATION', 'Quantity must be between 1 and 10');
  }
  let selectedTier;
  let selectedEvent;
  for (const event of events) {
    selectedTier = event.tiers.find((tier) => tier.id === tierId);
    if (selectedTier) {
      selectedEvent = event;
      break;
    }
  }
  if (!selectedTier || !selectedEvent) throw mockError('NOT_FOUND', 'Ticket tier not found');
  if (selectedEvent.status !== 'published') throw mockError('INVALID_STATE', 'Tickets can only be booked for published events');
  const remaining = availableSeats(selectedTier);
  if (quantity > remaining) {
    throw mockError('SOLD_OUT', remaining === 0 ? 'This ticket tier is sold out' : `Only ${remaining} ticket(s) left in ${selectedTier.name}`, { seatsLeft: remaining });
  }

  selectedTier.reserved += quantity;
  const bookingNumber = nextBooking++;
  const reference = `mock-BKG-${String(bookingNumber).padStart(6, '0')}`;
  const booking = {
    id: `mock-booking-${bookingNumber}`,
    reference,
    userId: 'frontend-attendee',
    eventId: selectedEvent.id,
    tierId: selectedTier.id,
    quantity,
    amountCents: selectedTier.priceCents * quantity,
    status: 'pending',
    holdExpiresAt: new Date(Date.now() + MOCK_HOLD_DURATION_MS).toISOString(),
  };
  bookings.set(reference, booking);
  return { ...booking };
}

export function releaseExpiredBookings(now = Date.now()) {
  let released = 0;
  for (const booking of bookings.values()) {
    if (booking.status !== 'pending') continue;
    if (Date.parse(booking.holdExpiresAt) > now) continue;
    const tier = findTier(booking.tierId);
    if (tier && booking.status === 'pending') {
      tier.reserved = Math.max(0, tier.reserved - booking.quantity);
      booking.status = 'cancelled';
      released += 1;
    }
  }
  return released;
}

function findTier(tierId) {
  for (const event of events) {
    const tier = event.tiers.find((item) => item.id === tierId);
    if (tier) return tier;
  }
  return undefined;
}

export async function pay(reference, { paymentToken } = {}) {
  await delay();
  releaseExpiredBookings();
  const booking = bookings.get(reference);
  if (!booking) throw mockError('NOT_FOUND', 'Booking not found');
  if (booking.status === 'cancelled') throw mockError('INVALID_TRANSITION', 'The seat hold has expired');
  if (booking.status !== 'pending') throw mockError('INVALID_TRANSITION', `Booking cannot move from "${booking.status}" to "paid"`);

  if (paymentToken === MOCK_PAYMENT_DECLINE_TOKEN) {
    throw mockError('PAYMENT_DECLINED', 'The mock payment was declined. Your seats are still held.');
  }
  if (paymentToken !== MOCK_PAYMENT_SUCCESS_TOKEN) {
    throw mockError('VALIDATION', 'paymentToken must be "mock-success" or "mock-decline"');
  }

  const tier = findTier(booking.tierId);
  tier.reserved = Math.max(0, tier.reserved - booking.quantity);
  tier.sold += booking.quantity;
  booking.status = 'paid';
  return { ...booking };
}
