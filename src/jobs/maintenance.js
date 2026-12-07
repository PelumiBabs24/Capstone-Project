import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { UNPAID_BOOKING_HOLD_MS } from '../services/seatService.js';

export function createMaintenanceJob({
  seatService,
  waitlistService,
  clock = systemClock,
} = {}) {
  if (
    !seatService ||
    typeof seatService.listExpiredPendingBookings !== 'function' ||
    typeof seatService.releaseBookingSeats !== 'function' ||
    !waitlistService ||
    typeof waitlistService.expireOffers !== 'function' ||
    typeof waitlistService.offerAvailableSeats !== 'function'
  ) {
    throw new DomainError('VALIDATION', 'seatService and waitlistService are required');
  }

  return async function runMaintenance() {
    const now = clock.now();
    const offerExpiry = await waitlistService.expireOffers(now);
    const expiredBookings = await seatService.listExpiredPendingBookings(
      now - UNPAID_BOOKING_HOLD_MS,
    );
    const releasedTierIds = new Set();
    let cancelledBookings = 0;

    for (const booking of expiredBookings) {
      const cancelled = await seatService.releaseBookingSeats(
        booking.reference,
        'pending',
        'cancelled',
        undefined,
        now,
      );
      if (!cancelled) continue;
      cancelledBookings += 1;
      releasedTierIds.add(booking.tierId);
    }

    const newOffers = [];
    for (const tierId of releasedTierIds) {
      newOffers.push(...await waitlistService.offerAvailableSeats(tierId));
    }

    return {
      cancelledBookings,
      expiredOffers: offerExpiry.expired.length,
      offered: offerExpiry.replacementOffers.length + newOffers.length,
    };
  };
}
