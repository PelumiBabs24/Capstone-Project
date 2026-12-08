import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { getTicketTokenSecret, verifyTicketToken } from '../lib/ticketToken.js';

export function createCheckinService(
  repository,
  { clock = systemClock, ticketTokenSecret } = {},
) {
  if (
    !repository ||
    typeof repository.claimBookingCheckin !== 'function' ||
    typeof repository.findCheckinFailure !== 'function'
  ) {
    throw new DomainError('VALIDATION', 'repository must support ticket check-in');
  }

  return {
    async checkIn({ eventId, ticketToken, staffUserId }) {
      if (typeof eventId !== 'string' || eventId.trim() === '') {
        throw new DomainError('VALIDATION', 'eventId is required');
      }
      if (typeof ticketToken !== 'string' || ticketToken.trim() === '') {
        throw new DomainError('VALIDATION', 'ticketToken is required');
      }
      if (typeof staffUserId !== 'string' || staffUserId.trim() === '') {
        throw new DomainError('UNAUTHENTICATED', 'A staff account is required');
      }

      const secret = ticketTokenSecret === undefined
        ? getTicketTokenSecret()
        : ticketTokenSecret;
      const { bookingReference } = verifyTicketToken(ticketToken, { secret });
      const checkedAt = clock.now();
      const claimed = await repository.claimBookingCheckin({
        reference: bookingReference,
        eventId,
        staffUserId,
        checkedAt,
      });
      if (claimed) return claimed;

      const current = await repository.findCheckinFailure(
        bookingReference,
        eventId,
        staffUserId,
      );
      if (!current) throw new DomainError('INVALID', 'Ticket code is invalid');
      if (!current.staffAssigned) {
        throw new DomainError('FORBIDDEN', 'You are not assigned to this event');
      }
      if (current.eventId !== eventId) {
        throw new DomainError('WRONG_EVENT', 'Ticket belongs to a different event');
      }
      if (current.status === 'checked_in') {
        throw new DomainError(
          'DUPLICATE_CHECKIN',
          'This ticket has already been checked in',
          { checkedAt: current.checkedAt ?? null },
        );
      }
      if (current.status === 'cancelled') {
        throw new DomainError('CANCELLED', 'Cancelled tickets cannot be checked in');
      }
      if (current.status === 'refunded') {
        throw new DomainError('REFUNDED', 'Refunded tickets cannot be checked in');
      }
      if (current.status !== 'paid') {
        throw new DomainError('NOT_PAID', 'Only paid tickets can be checked in');
      }
      throw new DomainError('INVALID', 'Ticket code is invalid');
    },
  };
}
