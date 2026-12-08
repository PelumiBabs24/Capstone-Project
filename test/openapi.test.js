import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/http/app.js';
import { openApiDocument } from '../src/http/openapi.js';
import { EVENT_SEARCH_QUERY_PARAMETERS } from '../src/http/apiRoutes.js';
import { Router } from '../src/http/router.js';
import { MemoryRepository } from '../src/repositories/memory.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createAuthService } from '../src/services/authService.js';
import { createSeatService } from '../src/services/seatService.js';
import { createWaitlistService } from '../src/services/waitlistService.js';
import { createCheckinService } from '../src/services/checkinService.js';

process.env.AUTH_SECRET = 'build-seven-test-secret-0123456789abcdef';
process.env.TICKET_TOKEN_SECRET = 'build-nine-ticket-test-secret-0123456789abcdef';

function createConfiguredApp(router = new Router()) {
  const repository = new MemoryRepository();
  const seatService = createSeatService(repository);
  const waitlistService = createWaitlistService(repository, { seatService });
  return createApp({
    router,
    eventService: createEventService(repository),
    bookingService: createBookingService(repository, createMockPaymentGateway(), {
      seatService,
      waitlistService,
    }),
    waitlistService,
    authService: createAuthService(repository),
    checkinService: createCheckinService(repository),
  });
}

function canonicalPath(path) {
  return path.replace(/:([A-Za-z][A-Za-z0-9_]*)/g, '{$1}');
}

function documentedOperations(document) {
  return Object.entries(document.paths).flatMap(([path, pathItem]) =>
    Object.keys(pathItem)
      .filter((method) => ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(method))
      .map((method) => `${method.toUpperCase()} ${path}`),
  );
}

test('OpenAPI document identifies the Build 9 API and current project version', () => {
  assert.equal(openApiDocument.openapi, '3.1.0');
  assert.equal(openApiDocument.info.title, 'Event Ticketing API');
  assert.equal(openApiDocument.info.version, '1.0.0');
  assert.match(openApiDocument.info.description, /Build 9/);
  assert.match(openApiDocument.info.description, /SQLite persists/i);
  assert.match(openApiDocument.info.description, /bearer tokens/i);
  assert.match(openApiDocument.info.description, /mock payment tokens/i);
  assert.match(openApiDocument.info.description, /does not receive real card numbers/i);
  assert.match(openApiDocument.info.description, /whole integers/i);
  assert.match(openApiDocument.info.description, /"error"/);
});

test('OpenAPI paths and methods exactly match the actual Router registrations', () => {
  const router = new Router();
  const app = createConfiguredApp(router);
  assert.ok(app);

  const actual = router.routes.map(({ method, path }) => `${method} ${canonicalPath(path)}`).sort();
  const documented = documentedOperations(openApiDocument).sort();
  assert.deepEqual(documented, actual);
  assert.ok(documented.includes('GET /openapi.json'));
  assert.ok(documented.includes('GET /health'));
  assert.ok(documented.includes('POST /api/events/{id}/tiers'));
  assert.ok(documented.includes('GET /api/events/{id}'));
  assert.ok(documented.includes('POST /api/events/{id}/unpublish'));
  assert.ok(documented.includes('GET /api/bookings/{reference}'));
  assert.ok(documented.includes('GET /api/bookings/{reference}/ticket'));
  assert.ok(documented.includes('GET /api/events/{id}/staff'));
  assert.ok(documented.includes('POST /api/events/{id}/staff'));
  assert.ok(documented.includes('DELETE /api/events/{id}/staff/{staffUserId}'));
  assert.ok(documented.includes('GET /api/staff/events'));
  assert.ok(documented.includes('POST /api/checkin'));
  assert.ok(documented.includes('POST /api/bookings/{reference}/pay'));
  assert.ok(documented.includes('GET /api/bookings/{reference}/refund-preview'));
  assert.ok(documented.includes('POST /api/waitlist'));
  assert.ok(documented.includes('GET /api/waitlist/offers'));
  assert.ok(documented.includes('POST /api/waitlist/offers/{id}/accept'));
  assert.ok(documented.includes('POST /api/auth/signup'));
  assert.ok(documented.includes('POST /api/auth/login'));
  assert.ok(documented.includes('GET /api/auth/me'));
  assert.ok(documented.includes('GET /api/bookings'));
  assert.ok(documented.includes('GET /api/my/events'));
  assert.ok(documented.every((operation) => !operation.includes('/:')));
});

test('bearer identity security applies to protected endpoints while discovery remains public', () => {
  assert.deepEqual(openApiDocument.components.securitySchemes.BearerAuth, {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
    description: 'Signed HS256 bearer token. Roles and identity are verified by the server.',
  });

  for (const [path, methods] of Object.entries(openApiDocument.paths)) {
    for (const operation of Object.values(methods)) {
      if (
        (path === '/api/events' && operation.summary === 'Search published events') ||
        path === '/api/auth/signup' ||
        path === '/api/auth/login'
      ) {
        assert.equal(operation.security, undefined);
      } else if (path === '/api/events/{id}') {
        assert.deepEqual(operation.security, [{ BearerAuth: [] }, {}]);
      } else if (path.startsWith('/api/')) {
        assert.deepEqual(operation.security, [{ BearerAuth: [] }]);
      }
    }
  }

  const viewEvent = openApiDocument.paths['/api/events/{id}'].get;
  assert.deepEqual(viewEvent.parameters[0], {
    name: 'id',
    in: 'path',
    required: true,
    schema: { type: 'string' },
    description: 'Event identifier.',
  });
  assert.equal(viewEvent.responses['200'].content['application/json'].schema.$ref, '#/components/schemas/EventSummary');
  assert.equal(viewEvent.responses['404'].content['application/json'].schema.$ref, '#/components/schemas/Error');

  const unpublishEvent = openApiDocument.paths['/api/events/{id}/unpublish'].post;
  assert.deepEqual(unpublishEvent.security, [{ BearerAuth: [] }]);
  assert.equal(unpublishEvent.responses['200'].content['application/json'].schema.$ref, '#/components/schemas/Event');
  assert.equal(unpublishEvent.responses['403'].content['application/json'].schema.$ref, '#/components/schemas/Error');
  assert.equal(unpublishEvent.responses['409'].content['application/json'].schema.$ref, '#/components/schemas/Error');
});

test('error schema matches the nested JSON error envelope and duplicate check-in details', () => {
  const errorSchema = openApiDocument.components.schemas.Error;
  assert.deepEqual(errorSchema.required, ['error']);
  assert.deepEqual(errorSchema.properties.error.required, ['code', 'message']);
  assert.deepEqual(
    Object.keys(errorSchema.properties.error.properties).sort(),
    ['code', 'details', 'message'],
  );
  assert.equal(
    errorSchema.properties.error.properties.details.properties.checkedAt.type.includes('null'),
    true,
  );
});

test('payment schema uses the mock gateway tokens and contains no card fields', () => {
  const paymentSchema = openApiDocument.components.schemas.PaymentRequest;
  assert.deepEqual(paymentSchema.required, ['paymentToken']);
  assert.deepEqual(paymentSchema.properties.paymentToken.enum, ['mock-success', 'mock-decline']);
  assert.equal(Object.hasOwn(paymentSchema.properties, 'cardNumber'), false);
  assert.equal(Object.hasOwn(paymentSchema.properties, 'cvv'), false);

  const paymentOperation = openApiDocument.paths['/api/bookings/{reference}/pay'].post;
  assert.match(paymentOperation.description, /mock-decline leaves the booking pending/i);
  assert.match(paymentOperation.description, /Only the booking owner can pay/i);
  assert.match(paymentOperation.description, /Cancelled or already-paid bookings cannot be paid again/i);
});

test('booking view documentation requires caller identity and describes its safe response', () => {
  const operation = openApiDocument.paths['/api/bookings/{reference}'].get;
  assert.deepEqual(operation.security, [{ BearerAuth: [] }]);
  assert.deepEqual(
    operation.parameters.map(({ name, in: location, required }) => [name, location, required]),
    [
      ['reference', 'path', true],
    ],
  );
  assert.equal(operation.responses['200'].content['application/json'].schema.$ref, '#/components/schemas/BookingView');
  assert.equal(operation.responses['401'].content['application/json'].schema.$ref, '#/components/schemas/Error');
  assert.equal(operation.responses['403'].content['application/json'].schema.$ref, '#/components/schemas/Error');
  assert.equal(operation.responses['404'].content['application/json'].schema.$ref, '#/components/schemas/Error');
  assert.equal(openApiDocument.components.schemas.BookingView.allOf[1].required.includes('eventId'), true);
  assert.match(operation.description, /Only the attendee who created the booking can view it/i);
  assert.match(operation.description, /Payment tokens and card details are never returned/i);
});

test('event search documentation exposes the implemented query parameters only', () => {
  const parameters = openApiDocument.paths['/api/events'].get.parameters;
  assert.strictEqual(parameters, EVENT_SEARCH_QUERY_PARAMETERS);
  assert.deepEqual(
    parameters.map(({ name }) => name),
    ['q', 'city', 'from', 'to', 'maxPriceCents', 'onlyAvailable', 'sort'],
  );
  assert.deepEqual(parameters.find(({ name }) => name === 'sort').schema.enum, [
    'date',
    'price',
    'availability',
  ]);
  assert.equal(parameters.find(({ name }) => name === 'maxPriceCents').schema.minimum, 0);
  assert.equal(parameters.find(({ name }) => name === 'onlyAvailable').schema.type, 'boolean');
});

test('OpenAPI documents the implemented Build 9 ticket and staff routes', () => {
  const paths = Object.keys(openApiDocument.paths);
  assert.ok(paths.includes('/api/bookings/{reference}/ticket'));
  assert.ok(paths.includes('/api/events/{id}/staff'));
  assert.ok(paths.includes('/api/events/{id}/staff/{staffUserId}'));
  assert.ok(paths.includes('/api/staff/events'));
  assert.ok(paths.includes('/api/checkin'));
  assert.ok(paths.includes('/api/bookings/{reference}/refund-preview'));
  assert.ok(paths.includes('/api/waitlist'));
  assert.ok(paths.includes('/api/waitlist/offers'));
  assert.ok(paths.includes('/api/events/{id}'));
  assert.ok(paths.includes('/api/events/{id}/unpublish'));
  assert.equal(Object.hasOwn(openApiDocument.components.securitySchemes, 'BearerAuth'), true);
  assert.equal(Object.hasOwn(openApiDocument.components.schemas.SafeUser.properties, 'passwordHash'), false);
});

test('real server returns the OpenAPI JSON and preserves health, API, and static routes', async () => {
  const server = createConfiguredApp();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const specificationResponse = await fetch(`${baseUrl}/openapi.json`);
    assert.equal(specificationResponse.status, 200);
    assert.match(specificationResponse.headers.get('content-type'), /application\/json/i);
    assert.deepEqual(await specificationResponse.json(), openApiDocument);

    const healthResponse = await fetch(`${baseUrl}/health`);
    assert.equal(healthResponse.status, 200);
    assert.deepEqual(await healthResponse.json(), { status: 'ok' });

    const apiResponse = await fetch(`${baseUrl}/api/events`);
    assert.equal(apiResponse.status, 200);
    assert.deepEqual(await apiResponse.json(), []);

    const filteredResponse = await fetch(
      `${baseUrl}/api/events?from=2027-01-01&to=2027-12-31&maxPriceCents=0&onlyAvailable=false&sort=availability`,
    );
    assert.equal(filteredResponse.status, 200);
    assert.deepEqual(await filteredResponse.json(), []);

    const docsResponse = await fetch(`${baseUrl}/docs.html`);
    assert.equal(docsResponse.status, 200);
    assert.match(docsResponse.headers.get('content-type'), /text\/html/i);
    assert.match(await docsResponse.text(), /Event Ticketing API/);

    const indexResponse = await fetch(`${baseUrl}/`);
    assert.equal(indexResponse.status, 200);
    assert.match(await indexResponse.text(), /Event Ticketing/);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});