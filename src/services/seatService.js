import { DomainError } from '../domain/errors.js';

export const UNPAID_BOOKING_HOLD_MS = 10 * 60 * 1000;

export function createSeatService(repository) {
  if (!repository) throw new DomainError('VALIDATION', 'repository is required');

  return {
    findTierById: (tierId) => repository.findTierById(tierId),
    releaseBookingSeats: (reference, fromStatus, toStatus, refundAmountCents, expiredAt) =>
      repository.compareAndSetBookingStatusAndReleaseSeats(
        reference,
        fromStatus,
        toStatus,
        refundAmountCents,
        expiredAt,
      ),
    listExpiredPendingBookings: (cutoff) => repository.listExpiredPendingBookings(cutoff),
    joinWaitlist: (entry) => repository.createWaitlistEntry(entry),
    listWaitingEntries: (tierId) => repository.listWaitingWaitlistEntries(tierId),
    createWaitlistOffer: (offer) => repository.createWaitlistOffer(offer),
    findWaitlistOffer: (offerId) => repository.findWaitlistOfferById(offerId),
    listActiveWaitlistOffers: (userId) => repository.listActiveWaitlistOffers(userId),
    expireWaitlistOffers: (now) => repository.expireWaitlistOffers(now),
    acceptWaitlistOffer: (offerId, booking, now) =>
      repository.acceptWaitlistOffer(offerId, booking, now),
  };
}
