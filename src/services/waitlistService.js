import { DomainError } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import { requireQuantity, requireText, seatsLeft } from '../domain/validation.js';
import { systemClock } from '../lib/clock.js';
import { createSeatService } from './seatService.js';

export const WAITLIST_OFFER_DURATION_MS = 15 * 60 * 1000;

export function createWaitlistService(
  repository,
  { seatService = createSeatService(repository), clock = systemClock } = {},
) {
  if (
    !repository ||
    typeof repository.createWaitlistEntry !== 'function' ||
    typeof repository.listWaitingWaitlistEntries !== 'function' ||
    typeof repository.findWaitlistOfferById !== 'function' ||
    typeof repository.findTierById !== 'function' ||
    typeof repository.findEventById !== 'function' ||
    typeof repository.findBookingByReference !== 'function'
  ) {
    throw new DomainError('VALIDATION', 'repository must support waitlist operations');
  }

  async function offerAvailableSeats(tierId) {
    const waiting = await seatService.listWaitingEntries(tierId);
    const offers = [];
    for (const entry of waiting) {
      const tier = await seatService.findTierById(tierId);
      if (!tier || seatsLeft(tier) < entry.quantity) continue;

      const createdAt = clock.now();
      const offer = await seatService.createWaitlistOffer({
        id: newId(),
        entryId: entry.id,
        createdAt,
        expiresAt: createdAt + WAITLIST_OFFER_DURATION_MS,
      });
      if (offer) offers.push(offer);
    }
    return offers;
  }

  async function expireOffers(now = clock.now()) {
    const expired = await seatService.expireWaitlistOffers(now);
    const tierIds = new Set(expired.map(({ tierId }) => tierId));
    const replacementOffers = [];
    for (const tierId of tierIds) {
      replacementOffers.push(...await offerAvailableSeats(tierId));
    }
    return { expired, replacementOffers };
  }

  return {
    async join(tierId, userId, quantity) {
      const normalizedTierId = requireText(tierId, 'tierId');
      const tier = await seatService.findTierById(normalizedTierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const entry = {
        id: newId(),
        tierId: normalizedTierId,
        userId: requireText(userId, 'userId'),
        quantity: requireQuantity(quantity),
        createdAt: clock.now(),
      };
      return seatService.joinWaitlist(entry);
    },

    offerAvailableSeats,
    expireOffers,

    async listMyOffers(userId) {
      await expireOffers();
      const offers = await seatService.listActiveWaitlistOffers(userId);
      return Promise.all(offers.map(async (offer) => {
        const tier = await seatService.findTierById(offer.tierId);
        const event = tier ? await repository.findEventById(tier.eventId) : undefined;
        return {
          ...offer,
          tierName: tier?.name,
          eventTitle: event?.title,
          startsAt: event?.startsAt,
        };
      }));
    },

    async accept(offerId, userId) {
      const initialOffer = await seatService.findWaitlistOffer(requireText(offerId, 'offerId'));
      if (!initialOffer) throw new DomainError('NOT_FOUND', 'Waitlist offer not found');
      if (initialOffer.userId !== userId) {
        throw new DomainError('FORBIDDEN', 'Only the attendee who received this offer can accept it');
      }

      await expireOffers();
      const offer = await seatService.findWaitlistOffer(offerId);
      const now = clock.now();
      if (offer?.status === 'expired' || (offer?.status === 'offered' && offer.expiresAt <= now)) {
        await expireOffers(now);
        throw new DomainError('OFFER_EXPIRED', 'The waitlist offer has expired');
      }
      if (!offer || offer.status !== 'offered') {
        throw new DomainError('INVALID_TRANSITION', 'This waitlist offer is no longer active');
      }

      const tier = await seatService.findTierById(offer.tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      let reference;
      do {
        reference = newReference();
      } while ((await repository.findBookingByReference(reference)) !== undefined);
      const booking = {
        id: newId(),
        reference,
        userId,
        tierId: offer.tierId,
        quantity: offer.quantity,
        amountCents: tier.priceCents * offer.quantity,
        status: 'pending',
        createdAt: now,
      };
      const accepted = await seatService.acceptWaitlistOffer(offer.id, booking, now);
      if (accepted) return accepted;

      const latest = await seatService.findWaitlistOffer(offer.id);
      if (latest?.status === 'offered' && latest.expiresAt <= clock.now()) {
        await expireOffers();
        throw new DomainError('OFFER_EXPIRED', 'The waitlist offer has expired');
      }
      throw new DomainError('INVALID_TRANSITION', 'This waitlist offer is no longer active');
    },
  };
}
