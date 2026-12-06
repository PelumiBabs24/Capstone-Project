import { EVENT_SEARCH_QUERY_PARAMETERS } from './apiRoutes.js';

const json = (schema) => ({
  content: {
    'application/json': { schema },
  },
});

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });

const errorResponse = (description, codes) => ({
  description: `${description} Possible codes: ${codes.join(', ')}.`,
  ...json(ref('Error')),
});

const userIdSecurity = [{ UserIdHeader: [] }];

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Event Ticketing API',
    version: '1.0.0',
    description:
      'Build 4 REST API for event publishing, event search, ticket booking, and mock payment. All data is held in memory and is lost when the server restarts. Callers on write operations are identified by the x-user-id header until Build 7 authentication is implemented. Payments accept mock payment tokens only; the application does not receive real card numbers. Money is represented as whole integers in the smallest currency unit (cents). Errors use { "error": { "code": "...", "message": "..." } }.',
  },
  servers: [{ url: 'http://localhost:3000', description: 'Local development server' }],
  tags: [
    { name: 'System', description: 'Health and API documentation.' },
    { name: 'Events', description: 'Create, publish, and search events.' },
    { name: 'Bookings', description: 'Book and view tickets, pay with mock tokens, and cancel unpaid bookings.' },
  ],
  paths: {
    '/health': {
      get: {
        tags: ['System'],
        summary: 'Check server health',
        responses: {
          '200': {
            description: 'The server is healthy.',
            ...json(ref('Health')),
          },
        },
      },
    },
    '/openapi.json': {
      get: {
        tags: ['System'],
        summary: 'Retrieve this OpenAPI document',
        responses: {
          '200': {
            description: 'OpenAPI 3.1 document.',
            ...json({ type: 'object', additionalProperties: true }),
          },
        },
      },
    },
    '/api/events': {
      post: {
        tags: ['Events'],
        summary: 'Create a draft event',
        description: 'The x-user-id value becomes the event organizerId.',
        security: userIdSecurity,
        requestBody: {
          required: true,
          ...json(ref('NewEvent')),
        },
        responses: {
          '201': { description: 'Event created.', ...json(ref('Event')) },
          '400': errorResponse('Malformed JSON or invalid event input.', ['BAD_REQUEST', 'VALIDATION']),
          '401': errorResponse('Caller identity is missing.', ['UNAUTHORIZED']),
          '413': errorResponse('Request body exceeds the configured size limit.', ['PAYLOAD_TOO_LARGE']),
          '500': errorResponse('Unexpected server error.', ['INTERNAL_SERVER_ERROR']),
        },
      },
      get: {
        tags: ['Events'],
        summary: 'Search published events',
        description: 'Returns an array of matching event summaries; this endpoint is public.',
        parameters: EVENT_SEARCH_QUERY_PARAMETERS,
        responses: {
          '200': {
            description: 'Matching event summaries.',
            content: { 'application/json': { schema: { type: 'array', items: ref('EventSummary') } } },
          },
          '400': errorResponse('Invalid search parameters.', ['VALIDATION']),
          '500': errorResponse('Unexpected server error.', ['INTERNAL_SERVER_ERROR']),
        },
      },
    },
    '/api/events/{id}/tiers': {
      post: {
        tags: ['Events'],
        summary: 'Add a ticket tier to an event',
        security: userIdSecurity,
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' }, description: 'Event identifier.' },
        ],
        requestBody: {
          required: true,
          ...json(ref('NewTier')),
        },
        responses: {
          '201': { description: 'Ticket tier created.', ...json(ref('Tier')) },
          '400': errorResponse('Malformed JSON or invalid tier input.', ['BAD_REQUEST', 'VALIDATION']),
          '401': errorResponse('Caller identity is missing.', ['UNAUTHORIZED']),
          '403': errorResponse('Caller is not the event organizer.', ['FORBIDDEN']),
          '404': errorResponse('Event does not exist.', ['NOT_FOUND']),
          '413': errorResponse('Request body exceeds the configured size limit.', ['PAYLOAD_TOO_LARGE']),
          '500': errorResponse('Unexpected server error.', ['INTERNAL_SERVER_ERROR']),
        },
      },
    },
    '/api/events/{id}/publish': {
      post: {
        tags: ['Events'],
        summary: 'Publish an event',
        security: userIdSecurity,
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' }, description: 'Event identifier.' },
        ],
        responses: {
          '200': { description: 'Event published.', ...json(ref('Event')) },
          '400': errorResponse('Malformed JSON request body.', ['BAD_REQUEST']),
          '401': errorResponse('Caller identity is missing.', ['UNAUTHORIZED']),
          '403': errorResponse('Caller is not the event organizer.', ['FORBIDDEN']),
          '404': errorResponse('Event does not exist.', ['NOT_FOUND']),
          '409': errorResponse('Event cannot be published in its current state.', ['INVALID_STATE']),
          '413': errorResponse('Request body exceeds the configured size limit.', ['PAYLOAD_TOO_LARGE']),
          '500': errorResponse('Unexpected server error.', ['INTERNAL_SERVER_ERROR']),
        },
      },
    },
    '/api/events/{id}/unpublish': {
      post: {
        tags: ['Events'],
        summary: 'Unpublish an event',
        description: 'Only the organizer can unpublish a published event. Its details and ticket tiers are retained.',
        security: userIdSecurity,
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' }, description: 'Event identifier.' },
        ],
        responses: {
          '200': {
            description: 'Event returned to draft status.',
            content: {
              'application/json': {
                schema: ref('Event'),
                example: {
                  id: 'event-123',
                  organizerId: 'organizer-1',
                  title: 'Lagos Tech Meetup',
                  city: 'Lagos',
                  venue: 'Yaba Hub',
                  startsAt: '2027-06-15T17:00:00.000Z',
                  status: 'draft',
                  tierIds: ['tier-123'],
                },
              },
            },
          },
          '400': errorResponse('Malformed JSON request body.', ['BAD_REQUEST']),
          '401': errorResponse('Caller identity is missing.', ['UNAUTHORIZED']),
          '403': errorResponse('Caller is not the event organizer.', ['FORBIDDEN']),
          '404': errorResponse('Event does not exist.', ['NOT_FOUND']),
          '409': errorResponse('Only a published event can be unpublished.', ['INVALID_STATE']),
          '413': errorResponse('Request body exceeds the configured size limit.', ['PAYLOAD_TOO_LARGE']),
          '500': errorResponse('Unexpected server error.', ['INTERNAL_SERVER_ERROR']),
        },
      },
    },
    '/api/events/{id}': {
      get: {
        tags: ['Events'],
        summary: 'View an event',
        description: 'Published events are public. A draft event can be viewed only by its organizer, identified with x-user-id.',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' }, description: 'Event identifier.' },
          { name: 'x-user-id', in: 'header', required: false, schema: { type: 'string' }, description: 'Optional: identifies the organizer when viewing their own draft event.' },
        ],
        responses: {
          '200': {
            description: 'Event and ticket-tier details, including available seat counts.',
            content: {
              'application/json': {
                schema: ref('EventSummary'),
                example: {
                  id: 'event-123',
                  organizerId: 'organizer-1',
                  title: 'Lagos Tech Meetup',
                  city: 'Lagos',
                  venue: 'Yaba Hub',
                  startsAt: '2027-06-15T17:00:00.000Z',
                  status: 'published',
                  tiers: [{
                    id: 'tier-123',
                    name: 'General',
                    priceCents: 2500,
                    capacity: 20,
                    sold: 3,
                    reserved: 2,
                    availableSeats: 15,
                  }],
                  cheapestPriceCents: 2500,
                  availableSeats: 15,
                },
              },
            },
          },
          '404': errorResponse('Event does not exist or is not visible to this caller.', ['NOT_FOUND']),
          '500': errorResponse('Unexpected server error.', ['INTERNAL_SERVER_ERROR']),
        },
      },
    },
    '/api/bookings': {
      post: {
        tags: ['Bookings'],
        summary: 'Book tickets from a published event tier',
        security: userIdSecurity,
        requestBody: {
          required: true,
          ...json(ref('NewBooking')),
        },
        responses: {
          '201': { description: 'Pending booking created.', ...json(ref('Booking')) },
          '400': errorResponse('Malformed JSON or invalid booking input.', ['BAD_REQUEST', 'VALIDATION']),
          '401': errorResponse('Caller identity is missing.', ['UNAUTHORIZED']),
          '404': errorResponse('Ticket tier does not exist.', ['NOT_FOUND']),
          '409': errorResponse('Inventory is insufficient or the event is not bookable.', ['SOLD_OUT', 'INVALID_STATE']),
          '413': errorResponse('Request body exceeds the configured size limit.', ['PAYLOAD_TOO_LARGE']),
          '500': errorResponse('Unexpected server error.', ['INTERNAL_SERVER_ERROR']),
        },
      },
    },
    '/api/bookings/{reference}': {
      get: {
        tags: ['Bookings'],
        summary: 'View a booking',
        description: 'Only the attendee who created the booking can view it. Payment tokens and card details are never returned.',
        security: userIdSecurity,
        parameters: [
          { name: 'reference', in: 'path', required: true, schema: { type: 'string', minLength: 1 }, description: 'Booking reference.' },
          { name: 'x-user-id', in: 'header', required: true, schema: { type: 'string', minLength: 1 }, description: 'Identifies the attendee who created the booking.' },
        ],
        responses: {
          '200': {
            description: 'Booking status and related event and ticket-tier details.',
            content: {
              'application/json': {
                schema: ref('BookingView'),
                example: {
                  id: 'booking-123',
                  reference: 'BK-ABC123',
                  userId: 'attendee-1',
                  eventId: 'event-123',
                  tierId: 'tier-123',
                  quantity: 2,
                  amountCents: 5000,
                  status: 'paid',
                  event: {
                    id: 'event-123',
                    title: 'Lagos Tech Meetup',
                    city: 'Lagos',
                    venue: 'Yaba Hub',
                    startsAt: '2027-06-15T17:00:00.000Z',
                    status: 'published',
                  },
                  ticketTier: { id: 'tier-123', name: 'General', priceCents: 2500 },
                },
              },
            },
          },
          '400': errorResponse('Booking reference is blank or invalid.', ['VALIDATION']),
          '401': errorResponse('Caller identity is missing.', ['UNAUTHORIZED']),
          '403': errorResponse('Caller does not own the booking.', ['FORBIDDEN']),
          '404': errorResponse('Booking does not exist.', ['NOT_FOUND']),
          '500': errorResponse('Unexpected server error.', ['INTERNAL_SERVER_ERROR']),
        },
      },
    },
    '/api/bookings/{reference}/pay': {
      post: {
        tags: ['Bookings'],
        summary: 'Pay for a pending booking with a mock token',
        description:
          'Only the booking owner can pay. mock-decline leaves the booking pending. Cancelled or already-paid bookings cannot be paid again.',
        security: userIdSecurity,
        parameters: [
          { name: 'reference', in: 'path', required: true, schema: { type: 'string' }, description: 'Booking reference.' },
        ],
        requestBody: {
          required: true,
          ...json(ref('PaymentRequest')),
        },
        responses: {
          '200': { description: 'Booking paid.', ...json(ref('Booking')) },
          '400': errorResponse('Malformed JSON or invalid payment token.', ['BAD_REQUEST', 'VALIDATION']),
          '401': errorResponse('Caller identity is missing.', ['UNAUTHORIZED']),
          '402': errorResponse('Mock payment declined; booking remains pending.', ['PAYMENT_DECLINED']),
          '403': errorResponse('Caller does not own the booking.', ['FORBIDDEN']),
          '404': errorResponse('Booking does not exist.', ['NOT_FOUND']),
          '409': errorResponse('Booking cannot transition to paid.', ['INVALID_TRANSITION']),
          '413': errorResponse('Request body exceeds the configured size limit.', ['PAYLOAD_TOO_LARGE']),
          '500': errorResponse('Unexpected server error.', ['INTERNAL_SERVER_ERROR']),
        },
      },
    },
    '/api/bookings/{reference}/cancel': {
      post: {
        tags: ['Bookings'],
        summary: 'Cancel an unpaid booking',
        description: 'Only the booking owner can cancel; this Build 4 endpoint accepts pending bookings only.',
        security: userIdSecurity,
        parameters: [
          { name: 'reference', in: 'path', required: true, schema: { type: 'string' }, description: 'Booking reference.' },
        ],
        responses: {
          '200': { description: 'Booking cancelled.', ...json(ref('Booking')) },
          '400': errorResponse('Malformed JSON request body.', ['BAD_REQUEST']),
          '401': errorResponse('Caller identity is missing.', ['UNAUTHORIZED']),
          '403': errorResponse('Caller does not own the booking.', ['FORBIDDEN']),
          '404': errorResponse('Booking does not exist.', ['NOT_FOUND']),
          '409': errorResponse('Only a pending booking can be cancelled.', ['INVALID_TRANSITION']),
          '413': errorResponse('Request body exceeds the configured size limit.', ['PAYLOAD_TOO_LARGE']),
          '500': errorResponse('Unexpected server error.', ['INTERNAL_SERVER_ERROR']),
        },
      },
    },
  },
  components: {
    securitySchemes: {
      UserIdHeader: {
        type: 'apiKey',
        in: 'header',
        name: 'x-user-id',
        description: 'Identifies the caller until Build 7 authentication is implemented.',
      },
    },
    schemas: {
      Health: {
        type: 'object',
        required: ['status'],
        properties: { status: { type: 'string', const: 'ok' } },
      },
      Error: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
            },
          },
        },
      },
      NewEvent: {
        type: 'object',
        required: ['title', 'city', 'startsAt'],
        properties: {
          title: { type: 'string', minLength: 1 },
          city: { type: 'string', minLength: 1 },
          venue: { type: 'string' },
          startsAt: {
            type: 'string',
            description: 'ISO date (YYYY-MM-DD) or ISO date-time; normalized to an ISO date-time.',
          },
        },
      },
      Event: {
        type: 'object',
        required: ['id', 'organizerId', 'title', 'city', 'venue', 'startsAt', 'status', 'tierIds'],
        properties: {
          id: { type: 'string', description: 'Event identifier.' },
          organizerId: { type: 'string' },
          title: { type: 'string' },
          city: { type: 'string' },
          venue: { type: 'string' },
          startsAt: { type: 'string', format: 'date-time' },
          status: { type: 'string', enum: ['draft', 'published'] },
          tierIds: { type: 'array', items: { type: 'string' } },
        },
      },
      EventSummary: {
        type: 'object',
        required: ['id', 'organizerId', 'title', 'city', 'venue', 'startsAt', 'status', 'tiers', 'availableSeats'],
        properties: {
          id: { type: 'string' },
          organizerId: { type: 'string' },
          title: { type: 'string' },
          city: { type: 'string' },
          venue: { type: 'string' },
          startsAt: { type: 'string', format: 'date-time' },
          status: { type: 'string', enum: ['draft', 'published'] },
          tiers: { type: 'array', items: ref('TierSummary') },
          cheapestPriceCents: { type: 'integer', minimum: 0 },
          availableSeats: { type: 'integer', minimum: 0 },
        },
      },
      TierSummary: {
        type: 'object',
        required: ['id', 'name', 'priceCents', 'capacity', 'sold', 'reserved', 'availableSeats'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          priceCents: { type: 'integer', minimum: 0, description: 'Price in whole cents.' },
          capacity: { type: 'integer', minimum: 1 },
          sold: { type: 'integer', minimum: 0 },
          reserved: { type: 'integer', minimum: 0, description: 'Seats held for waitlist offers.' },
          availableSeats: { type: 'integer', minimum: 0, description: 'Capacity less sold and reserved seats.' },
        },
      },
      NewTier: {
        type: 'object',
        required: ['name', 'priceCents', 'capacity'],
        properties: {
          name: { type: 'string', minLength: 1 },
          priceCents: { type: 'integer', minimum: 0, description: 'Price in whole cents.' },
          capacity: { type: 'integer', minimum: 1 },
        },
      },
      Tier: {
        type: 'object',
        required: ['id', 'eventId', 'name', 'priceCents', 'capacity', 'sold', 'reserved'],
        properties: {
          id: { type: 'string', description: 'Ticket tier identifier.' },
          eventId: { type: 'string' },
          name: { type: 'string' },
          priceCents: { type: 'integer', minimum: 0, description: 'Price in whole cents.' },
          capacity: { type: 'integer', minimum: 1 },
          sold: { type: 'integer', minimum: 0 },
          reserved: { type: 'integer', minimum: 0 },
        },
      },
      NewBooking: {
        type: 'object',
        required: ['tierId', 'quantity'],
        properties: {
          tierId: { type: 'string', description: 'Ticket tier identifier.' },
          quantity: { type: 'integer', minimum: 1, maximum: 10 },
        },
      },
      Booking: {
        type: 'object',
        required: ['id', 'reference', 'userId', 'tierId', 'quantity', 'amountCents', 'status'],
        properties: {
          id: { type: 'string', description: 'Booking identifier.' },
          reference: { type: 'string', description: 'Public booking reference.' },
          userId: { type: 'string' },
          tierId: { type: 'string' },
          quantity: { type: 'integer', minimum: 1, maximum: 10 },
          amountCents: { type: 'integer', minimum: 0, description: 'Booking amount in whole cents.' },
          status: { type: 'string', enum: ['pending', 'paid', 'cancelled'] },
        },
      },
      BookingView: {
        allOf: [
          ref('Booking'),
          {
            type: 'object',
            required: ['eventId', 'event', 'ticketTier'],
            properties: {
              eventId: { type: 'string', description: 'Identifier of the event containing the booked tier.' },
              event: {
                type: 'object',
                required: ['id', 'title', 'city', 'venue', 'startsAt', 'status'],
                properties: {
                  id: { type: 'string' },
                  title: { type: 'string' },
                  city: { type: 'string' },
                  venue: { type: 'string' },
                  startsAt: { type: 'string', format: 'date-time' },
                  status: { type: 'string', enum: ['draft', 'published'] },
                },
              },
              ticketTier: {
                type: 'object',
                required: ['id', 'name', 'priceCents'],
                properties: {
                  id: { type: 'string' },
                  name: { type: 'string' },
                  priceCents: { type: 'integer', minimum: 0, description: 'Unit price in whole cents.' },
                },
              },
            },
          },
        ],
      },
      PaymentRequest: {
        type: 'object',
        required: ['paymentToken'],
        properties: {
          paymentToken: {
            type: 'string',
            enum: ['mock-success', 'mock-decline'],
            description: 'Mock outcome signal only; never a card number.',
          },
        },
      },
    },
  },
};