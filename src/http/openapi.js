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

const bearerSecurity = [{ BearerAuth: [] }];

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Event Ticketing API',
    version: '1.0.0',
    description:
      'Build 7 REST API for event discovery, account authentication, ticket booking, and mock payment. SQLite persists application data. Protected operations use signed bearer tokens and enforce roles and ownership. Payments accept mock payment tokens only; the application does not receive real card numbers. Money is represented as whole integers in the smallest currency unit (cents). Errors use { "error": { "code": "...", "message": "..." } }.',
  },
  servers: [{ url: 'http://localhost:3000', description: 'Local development server' }],
  tags: [
    { name: 'System', description: 'Health and API documentation.' },
    { name: 'Authentication', description: 'Sign up, log in, and retrieve the authenticated account.' },
    { name: 'Events', description: 'Create, publish, and search events.' },
    { name: 'Bookings', description: 'Book and view tickets, pay with mock tokens, and cancel unpaid bookings.' },
  ],
  paths: {
    '/api/auth/signup': {
      post: {
        tags: ['Authentication'],
        summary: 'Create an account',
        requestBody: { required: true, ...json(ref('SignupRequest')) },
        responses: {
          '201': { description: 'Account created with a signed token.', ...json(ref('AuthResponse')) },
          '400': errorResponse('Invalid email, password, or role.', ['VALIDATION']),
          '409': errorResponse('Email is already registered.', ['EMAIL_TAKEN']),
        },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Authentication'],
        summary: 'Log in',
        requestBody: { required: true, ...json(ref('LoginRequest')) },
        responses: {
          '200': { description: 'Authenticated account and signed token.', ...json(ref('AuthResponse')) },
          '400': errorResponse('Invalid request input.', ['VALIDATION']),
          '401': errorResponse('Email or password is incorrect.', ['INVALID_CREDENTIALS']),
        },
      },
    },
    '/api/auth/me': {
      get: {
        tags: ['Authentication'],
        summary: 'Get the authenticated account',
        security: bearerSecurity,
        responses: {
          '200': { description: 'Safe account details.', ...json(ref('CurrentUserResponse')) },
          '401': errorResponse('Missing or invalid bearer token.', ['UNAUTHENTICATED']),
        },
      },
    },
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
        description: 'Requires a bearer token for an organizer. The verified token subject becomes organizerId.',
        security: bearerSecurity,
        requestBody: {
          required: true,
          ...json(ref('NewEvent')),
        },
        responses: {
          '201': { description: 'Event created.', ...json(ref('Event')) },
          '400': errorResponse('Malformed JSON or invalid event input.', ['BAD_REQUEST', 'VALIDATION']),
          '401': errorResponse('Missing or invalid bearer token.', ['UNAUTHENTICATED']),
          '403': errorResponse('Only organizers may create events.', ['FORBIDDEN']),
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
        description: 'Requires the organizer role and ownership of the event.',
        security: bearerSecurity,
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
          '401': errorResponse('Missing or invalid bearer token.', ['UNAUTHENTICATED']),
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
        description: 'Requires the organizer role and ownership of the event.',
        security: bearerSecurity,
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' }, description: 'Event identifier.' },
        ],
        responses: {
          '200': { description: 'Event published.', ...json(ref('Event')) },
          '400': errorResponse('Malformed JSON request body.', ['BAD_REQUEST']),
          '401': errorResponse('Missing or invalid bearer token.', ['UNAUTHENTICATED']),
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
        description: 'Requires the organizer role and ownership of the event.',
        security: bearerSecurity,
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
          '401': errorResponse('Missing or invalid bearer token.', ['UNAUTHENTICATED']),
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
        description: 'Published events are public. A draft event can be viewed only by its authenticated organizer.',
        security: [bearerSecurity[0], {}],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' }, description: 'Event identifier.' },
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
        description: 'Requires the attendee role; the verified token subject owns the booking.',
        security: bearerSecurity,
        requestBody: {
          required: true,
          ...json(ref('NewBooking')),
        },
        responses: {
          '201': { description: 'Pending booking created.', ...json(ref('Booking')) },
          '400': errorResponse('Malformed JSON or invalid booking input.', ['BAD_REQUEST', 'VALIDATION']),
          '401': errorResponse('Missing or invalid bearer token.', ['UNAUTHENTICATED']),
          '403': errorResponse('Only attendees may create bookings.', ['FORBIDDEN']),
          '404': errorResponse('Ticket tier does not exist.', ['NOT_FOUND']),
          '409': errorResponse('Inventory is insufficient or the event is not bookable.', ['SOLD_OUT', 'INVALID_STATE']),
          '413': errorResponse('Request body exceeds the configured size limit.', ['PAYLOAD_TOO_LARGE']),
          '500': errorResponse('Unexpected server error.', ['INTERNAL_SERVER_ERROR']),
        },
      },
      get: {
        tags: ['Bookings'],
        summary: 'List the authenticated attendee’s bookings',
        security: bearerSecurity,
        responses: {
          '200': {
            description: 'Only bookings owned by the authenticated attendee.',
            content: { 'application/json': { schema: ref('BookingList') } },
          },
          '401': errorResponse('Missing or invalid bearer token.', ['UNAUTHENTICATED']),
          '403': errorResponse('Only attendees may list bookings.', ['FORBIDDEN']),
        },
      },
    },
    '/api/bookings/{reference}': {
      get: {
        tags: ['Bookings'],
        summary: 'View a booking',
        description: 'Only the attendee who created the booking can view it. Payment tokens and card details are never returned.',
        security: bearerSecurity,
        parameters: [
          { name: 'reference', in: 'path', required: true, schema: { type: 'string', minLength: 1 }, description: 'Booking reference.' },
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
          '401': errorResponse('Missing or invalid bearer token.', ['UNAUTHENTICATED']),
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
        security: bearerSecurity,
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
          '401': errorResponse('Missing or invalid bearer token.', ['UNAUTHENTICATED']),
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
        security: bearerSecurity,
        parameters: [
          { name: 'reference', in: 'path', required: true, schema: { type: 'string' }, description: 'Booking reference.' },
        ],
        responses: {
          '200': { description: 'Booking cancelled.', ...json(ref('Booking')) },
          '400': errorResponse('Malformed JSON request body.', ['BAD_REQUEST']),
          '401': errorResponse('Missing or invalid bearer token.', ['UNAUTHENTICATED']),
          '403': errorResponse('Caller does not own the booking.', ['FORBIDDEN']),
          '404': errorResponse('Booking does not exist.', ['NOT_FOUND']),
          '409': errorResponse('Only a pending booking can be cancelled.', ['INVALID_TRANSITION']),
          '413': errorResponse('Request body exceeds the configured size limit.', ['PAYLOAD_TOO_LARGE']),
          '500': errorResponse('Unexpected server error.', ['INTERNAL_SERVER_ERROR']),
        },
      },
    },
    '/api/my/events': {
      get: {
        tags: ['Events'],
        summary: 'List the authenticated organizer’s events',
        security: bearerSecurity,
        responses: {
          '200': {
            description: 'Only events owned by the authenticated organizer, including drafts.',
            content: { 'application/json': { schema: ref('OrganizerEventList') } },
          },
          '401': errorResponse('Missing or invalid bearer token.', ['UNAUTHENTICATED']),
          '403': errorResponse('Only organizers may list managed events.', ['FORBIDDEN']),
        },
      },
    },
  },
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Signed HS256 bearer token. Roles and identity are verified by the server.',
      },
    },
    schemas: {
      SignupRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8, writeOnly: true },
          role: { type: 'string', enum: ['attendee', 'organizer', 'staff'], default: 'attendee' },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string', writeOnly: true },
        },
      },
      SafeUser: {
        type: 'object',
        required: ['id', 'email', 'role'],
        properties: {
          id: { type: 'string' },
          email: { type: 'string', format: 'email' },
          role: { type: 'string', enum: ['attendee', 'organizer', 'staff'] },
        },
      },
      AuthResponse: {
        type: 'object',
        required: ['user', 'token'],
        properties: {
          user: ref('SafeUser'),
          token: { type: 'string' },
        },
      },
      CurrentUserResponse: {
        type: 'object',
        required: ['user'],
        properties: { user: ref('SafeUser') },
      },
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
      BookingList: {
        type: 'object',
        required: ['bookings'],
        properties: {
          bookings: { type: 'array', items: ref('BookingView') },
        },
      },
      OrganizerEventList: {
        type: 'object',
        required: ['events'],
        properties: {
          events: { type: 'array', items: ref('EventSummary') },
        },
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