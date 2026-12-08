import { assertTransition } from '../domain/bookingStateMachine.js';
import { prepareBooking } from '../domain/inventory.js';
import { DomainError } from '../domain/errors.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { requireText } from '../domain/validation.js';
import { systemClock } from '../lib/clock.js';
import { getTicketTokenSecret, signTicketToken } from '../lib/ticketToken.js';
import { loadDomainStore } from './domainStore.js';
import { createSeatService, UNPAID_BOOKING_HOLD_MS } from './seatService.js';
import { createWaitlistService } from './waitlistService.js';

function requireOwner(booking, userId, action = 'change') {
  if (booking.userId !== userId) {
    const message = action === 'view'
      ? 'Only the attendee who created this booking can view it'
      : 'Only the attendee who created this booking can change it';
    throw new DomainError('FORBIDDEN', message);
  }
}

export function createBookingService(
  repository,
  paymentGateway,
  {
    clock = systemClock,
    seatService = createSeatService(repository),
    waitlistService = createWaitlistService(repository, { seatService, clock }),
    ticketTokenSecret,
  } = {},
) {
  const service = {
    async createBooking(input, userId) {
      const store = await loadDomainStore(repository);
      const tier = store.tiers.get(input?.tierId);
      const event = tier ? store.events.get(tier.eventId) : undefined;
      if (event && event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'Tickets can only be booked for published events');
      }
      const booking = {
        ...prepareBooking(store, input?.tierId, userId, input?.quantity),
        createdAt: clock.now(),
      };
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
        ...(booking.refundAmountCents === undefined
          ? {}
          : { refundAmountCents: booking.refundAmountCents }),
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

    async issueTicketToken(reference, userId) {
      const bookingReference = requireText(reference, 'reference');
      const booking = await repository.findBookingByReference(bookingReference);
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      requireOwner(booking, userId, 'view');
      if (booking.status !== 'paid') {
        throw new DomainError('INVALID_STATE', 'Only paid bookings have a valid ticket');
      }
      const secret = ticketTokenSecret === undefined
        ? getTicketTokenSecret()
        : ticketTokenSecret;
      return {
        ticketToken: signTicketToken({
          bookingReference: booking.reference,
          issuedAt: clock.now(),
        }, { secret }),
      };
    },

    async listBookings(userId) {
      const bookings = (await repository.listBookings())
        .filter((booking) => booking.userId === userId);
      return Promise.all(bookings.map((booking) => this.viewBooking(booking.reference, userId)));
    },

    async payBooking(reference, userId, paymentToken) {
      let booking = await repository.findBookingByReference(reference);
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      requireOwner(booking, userId);
      if (booking.status === 'cancelled' && booking.expiredAt !== undefined) {
        throw new DomainError('BOOKING_EXPIRED', 'The booking payment hold has expired');
      }
      assertTransition(booking.status, 'paid');

      const now = clock.now();
      if (Number.isFinite(booking.createdAt) &&
          now >= booking.createdAt + UNPAID_BOOKING_HOLD_MS) {
        const expired = await seatService.releaseBookingSeats(
          reference,
          'pending',
          'cancelled',
          undefined,
          now,
        );
        if (expired) await waitlistService.offerAvailableSeats(booking.tierId);
        booking = await repository.findBookingByReference(reference);
        if (booking.status === 'cancelled') {
          throw new DomainError('BOOKING_EXPIRED', 'The booking payment hold has expired');
        }
        assertTransition(booking.status, 'paid');
      }

      const result = await paymentGateway.charge({ paymentToken });
      if (result.status !== 'succeeded') {
        throw new DomainError('PAYMENT_DECLINED', 'The mock payment was declined');
      }

      const paid = await repository.compareAndSetBookingStatus(reference, 'pending', 'paid');
      if (paid) return paid;
      booking = await repository.findBookingByReference(reference);
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      assertTransition(booking.status, 'paid');
    },

    async cancelBooking(reference, userId) {
      const existing = await repository.findBookingByReference(reference);
      if (!existing) throw new DomainError('NOT_FOUND', 'Booking not found');
      requireOwner(existing, userId);
      const isPaid = existing.status === 'paid';
      const isPending = existing.status === 'pending';
      if (!isPaid && !isPending) {
        assertTransition(existing.status, 'cancelled');
      }

      let refundAmountCents;
      let nextStatus = 'cancelled';
      if (isPaid) {
        const tier = await repository.findTierById(existing.tierId);
        const event = tier ? await repository.findEventById(tier.eventId) : undefined;
        if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
        refundAmountCents = calculateRefund({
          amountCents: existing.amountCents,
          startsAt: event.startsAt,
          now: clock.now(),
        });
        if (refundAmountCents > 0) nextStatus = 'refunded';
      }
      assertTransition(existing.status, nextStatus);

      const cancelled = await seatService.releaseBookingSeats(
        reference,
        existing.status,
        nextStatus,
        refundAmountCents,
      );
      if (!cancelled) {
        const current = await repository.findBookingByReference(reference);
        if (!current) throw new DomainError('NOT_FOUND', 'Booking not found');
        assertTransition(current.status, 'cancelled');
      }

      if (isPaid) {
        const refund = await paymentGateway.refund({
          amountCents: refundAmountCents,
          reference,
        });
        if (refund.status !== 'succeeded') {
          throw new DomainError('REFUND_FAILED', 'The mock refund could not be completed');
        }
      }

      await waitlistService.offerAvailableSeats(existing.tierId);
      return cancelled;
    },

    async previewCancellation(reference, userId) {
      const booking = await repository.findBookingByReference(requireText(reference, 'reference'));
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      requireOwner(booking, userId);
      assertTransition(booking.status, 'refunded');
      const tier = await repository.findTierById(booking.tierId);
      const event = tier ? await repository.findEventById(tier.eventId) : undefined;
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      return {
        refundAmountCents: calculateRefund({
          amountCents: booking.amountCents,
          startsAt: event.startsAt,
          now: clock.now(),
        }),
      };
    },
  };
  return service;
}