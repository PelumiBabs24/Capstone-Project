import { assertTransition } from '../domain/bookingStateMachine.js';
import { cancelBooking as cancelBookingRule, prepareBooking } from '../domain/inventory.js';
import { DomainError } from '../domain/errors.js';
import { requireText } from '../domain/validation.js';
import { loadDomainStore } from './domainStore.js';

function requireOwner(booking, userId, action = 'change') {
  if (booking.userId !== userId) {
    const message = action === 'view'
      ? 'Only the attendee who created this booking can view it'
      : 'Only the attendee who created this booking can change it';
    throw new DomainError('FORBIDDEN', message);
  }
}

export function createBookingService(repository, paymentGateway) {
  return {
    async createBooking(input, userId) {
      const store = await loadDomainStore(repository);
      const tier = store.tiers.get(input?.tierId);
      const event = tier ? store.events.get(tier.eventId) : undefined;
      if (event && event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'Tickets can only be booked for published events');
      }
      const booking = prepareBooking(store, input?.tierId, userId, input?.quantity);
      return repository.createBookingWithInventory(booking);
    },

    async viewBooking(reference, userId) {
      const bookingReference = requireText(reference, 'reference');
      const booking = await repository.findBookingByReference(bookingReference);
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      requireOwner(booking, userId, 'view');

      const tier = await repository.findTierById(booking.tierId);
      const event = tier ? await repository.findEventById(tier.eventId) : undefined;

      return {
        id: booking.id,
        reference: booking.reference,
        userId: booking.userId,
        eventId: tier?.eventId,
        tierId: booking.tierId,
        quantity: booking.quantity,
        amountCents: booking.amountCents,
        status: booking.status,
        event: event
          ? {
              id: event.id,
              title: event.title,
              city: event.city,
              venue: event.venue,
              startsAt: event.startsAt,
              status: event.status,
            }
          : undefined,
        ticketTier: tier
          ? {
              id: tier.id,
              name: tier.name,
              priceCents: tier.priceCents,
            }
          : undefined,
      };
    },

    async listBookings(userId) {
      const bookings = (await repository.listBookings())
        .filter((booking) => booking.userId === userId);
      return Promise.all(bookings.map((booking) => this.viewBooking(booking.reference, userId)));
    },

    async payBooking(reference, userId, paymentToken) {
      const booking = await repository.findBookingByReference(reference);
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      requireOwner(booking, userId);
      assertTransition(booking.status, 'paid');

      const result = await paymentGateway.charge({ paymentToken });
      if (result.status !== 'succeeded') {
        throw new DomainError('PAYMENT_DECLINED', 'The mock payment was declined');
      }

      booking.status = 'paid';
      return repository.saveBooking(booking);
    },

    async cancelBooking(reference, userId) {
      const existing = await repository.findBookingByReference(reference);
      if (!existing) throw new DomainError('NOT_FOUND', 'Booking not found');
      requireOwner(existing, userId);
      if (existing.status !== 'pending') {
        throw new DomainError('INVALID_TRANSITION', `Booking cannot move from "${existing.status}" to "cancelled"`);
      }
      assertTransition(existing.status, 'cancelled');

      const store = await loadDomainStore(repository);
      const booking = cancelBookingRule(store, reference);
      await repository.saveTier(store.tiers.get(booking.tierId));
      return repository.saveBooking(booking);
    },
  };
}