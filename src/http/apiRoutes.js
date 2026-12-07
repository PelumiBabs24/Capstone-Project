import { DomainError } from '../domain/errors.js';
import { requireRole, optionalUser } from './guards.js';
import { Router } from './router.js';

export const EVENT_SEARCH_QUERY_PARAMETERS = Object.freeze([
  { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Case-insensitive match against event title or venue.' },
  { name: 'city', in: 'query', schema: { type: 'string' }, description: 'Case-insensitive exact city match.' },
  { name: 'from', in: 'query', schema: { type: 'string' }, description: 'Inclusive ISO date or date-time lower bound.' },
  { name: 'to', in: 'query', schema: { type: 'string' }, description: 'Inclusive ISO date or date-time upper bound; date-only values include the entire date.' },
  { name: 'maxPriceCents', in: 'query', schema: { type: 'integer', minimum: 0 }, description: 'Exclude events whose cheapest tier costs more than this integer-cent amount.' },
  { name: 'onlyAvailable', in: 'query', schema: { type: 'boolean' }, description: 'When true, exclude events with no available seats.' },
  { name: 'sort', in: 'query', schema: { type: 'string', enum: ['date', 'price', 'availability'], default: 'date' }, description: 'Sort by event date, cheapest tier price, or available seats.' },
]);

function optionalInteger(value) {
  if (value === null) return undefined;
  if (!/^\d+$/.test(value)) return Number.NaN;
  return Number(value);
}

export function registerApiRoutes(router, { eventService, bookingService, waitlistService }) {
  if (!(router instanceof Router)) {
    throw new DomainError('VALIDATION', 'router must be a Router');
  }
  if (!eventService || !bookingService) {
    throw new DomainError('VALIDATION', 'eventService and bookingService are required');
  }

  router.post('/api/events', async ({ request, body }) => ({
    statusCode: 201,
    body: await eventService.createEvent(body, requireRole(request, 'organizer').sub),
  }));

  router.post('/api/events/:id/tiers', async ({ request, params, body }) => ({
    statusCode: 201,
    body: await eventService.addTier(params.id, body, requireRole(request, 'organizer').sub),
  }));

  router.post('/api/events/:id/publish', async ({ request, params }) => ({
    statusCode: 200,
    body: await eventService.publishEvent(params.id, requireRole(request, 'organizer').sub),
  }));

  router.post('/api/events/:id/unpublish', async ({ request, params }) => ({
    statusCode: 200,
    body: await eventService.unpublishEvent(params.id, requireRole(request, 'organizer').sub),
  }));

  router.get('/api/events/:id', async ({ request, params }) => {
    const user = optionalUser(request);
    return eventService.viewEvent(params.id, user?.sub);
  });

  router.get('/api/events', async ({ url }) => {
    const queryValues = Object.fromEntries(
      EVENT_SEARCH_QUERY_PARAMETERS.map(({ name }) => [name, url.searchParams.get(name)]),
    );
    const onlyAvailableValue = queryValues.onlyAvailable;
    const criteria = {
      q: queryValues.q ?? undefined,
      city: queryValues.city ?? undefined,
      from: queryValues.from ?? undefined,
      to: queryValues.to ?? undefined,
      maxPriceCents: optionalInteger(queryValues.maxPriceCents),
      onlyAvailable:
        onlyAvailableValue === null
          ? undefined
          : onlyAvailableValue === 'true'
            ? true
            : onlyAvailableValue === 'false'
              ? false
              : onlyAvailableValue,
      sortBy: queryValues.sort ?? 'date',
    };
    return eventService.listEvents(criteria);
  });

  router.post('/api/bookings', async ({ request, body }) => ({
    statusCode: 201,
    body: await bookingService.createBooking(body, requireRole(request, 'attendee').sub),
  }));

  router.get('/api/bookings', async ({ request }) => ({
    bookings: await bookingService.listBookings(requireRole(request, 'attendee').sub),
  }));

  router.get('/api/bookings/:reference', async ({ request, params }) =>
    bookingService.viewBooking(params.reference, requireRole(request, 'attendee').sub),
  );

  router.post('/api/bookings/:reference/pay', async ({ request, params, body }) => ({
    statusCode: 200,
    body: await bookingService.payBooking(
      params.reference,
      requireRole(request, 'attendee').sub,
      body?.paymentToken,
    ),
  }));

  router.post('/api/bookings/:reference/cancel', async ({ request, params }) => ({
    statusCode: 200,
    body: await bookingService.cancelBooking(
      params.reference,
      requireRole(request, 'attendee').sub,
    ),
  }));

  router.get('/api/bookings/:reference/refund-preview', async ({ request, params }) => ({
    body: await bookingService.previewCancellation(
      params.reference,
      requireRole(request, 'attendee').sub,
    ),
    statusCode: 200,
  }));

  router.get('/api/my/events', async ({ request }) => ({
    events: await eventService.listOrganizerEvents(requireRole(request, 'organizer').sub),
  }));

  if (waitlistService) {
    router.post('/api/waitlist', async ({ request, body }) => ({
      statusCode: 201,
      body: await waitlistService.join(
        body?.tierId,
        requireRole(request, 'attendee').sub,
        body?.quantity,
      ),
    }));

    router.get('/api/waitlist/offers', async ({ request }) => ({
      offers: await waitlistService.listMyOffers(requireRole(request, 'attendee').sub),
    }));

    router.post('/api/waitlist/offers/:id/accept', async ({ request, params }) => ({
      statusCode: 200,
      body: await waitlistService.accept(
        params.id,
        requireRole(request, 'attendee').sub,
      ),
    }));
  }

  return router;
}