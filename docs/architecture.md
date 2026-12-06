# Build 4 Architecture

Build 5 is a plain JavaScript ES-module application running on Node.js. The server uses SQLite through the built-in `node:sqlite` module, and application data persists in `data/ticketing.db` unless `DATABASE_PATH` selects another file. Tests can continue to inject the in-memory repository. The API has no npm runtime dependencies; the Scalar documentation page loads its API-reference module from a CDN.

## Project structure

```text
src/
  config.js                         validates the server port
  server.js                         constructs SQLite-backed dependencies and starts the server
  db/
    connection.js                   opens SQLite and applies the schema
    schema.sql                      users, events, tiers, bookings and constraints
  domain/
    bookingStateMachine.js          allowed booking status transitions
    errors.js                       DomainError type and error codes
    eventSearch.js                  event filters, search and sorting composition
    ids.js                          event, tier, booking IDs and references
    inventory.js                    events, tiers, bookings, summaries and waitlists
    sorting.js                      stable merge sort
    validation.js                   shared text, date, quantity and inventory rules
    waitlistQueue.js                 FIFO linked-list queue
  http/
    apiRoutes.js                    route registration and request translation
    app.js                          HTTP parsing, routing, static files and errors
    router.js                       route matching and registration metadata
    openapi.js                      OpenAPI 3.1 document
    async.mjs                       standalone async/await example
  lib/
    mockPaymentGateway.js            success/decline simulation using mock tokens
  repositories/
    memory.js                       asynchronous Map-backed data access for tests
    sqlite.js                       asynchronous SQLite repository interface
  services/
    bookingService.js               booking, payment and cancellation use cases
    domainStore.js                  adapts repository snapshots for domain rules
    eventService.js                 event use cases and event visibility

test/                               node:test domain, HTTP, API, OpenAPI and SQLite tests
scripts/
  seed.js                           idempotently adds one sample event and tier
  oversell-demo.js                  isolated Stage 1 stale-snapshot demonstration
public/
  index.html                        minimal static page
  docs.html                         Scalar API reference client
```

## Request flow

```mermaid
flowchart LR
  Client --> App[HTTP app]
  App --> Router
  Router --> Routes[API route handlers]
  Routes --> Services
  Services --> Domain[Domain rules]
  Services --> Repository[MemoryRepository]
  Repository --> SQLite[(data/ticketing.db)]
  App --> Static[Static-file handler]
  Scalar[Scalar docs page] -->|GET /openapi.json| App
```

`server.js` creates one SQLite database and `SqliteRepository`, injects that repository into `eventService` and `bookingService`, injects the mock payment gateway into the booking service, and passes those services to `createApp()`. The HTTP app uses the existing `Router`; `apiRoutes.js` registers handlers that extract path parameters, request bodies and caller identity, invoke services, and choose HTTP success statuses. Business rules remain in services and `src/domain/`, not in route handlers. The same service factories are still tested with `MemoryRepository`.

`Router.routes` exposes read-only copies of registered method/path pairs. The OpenAPI test compares this metadata to the documented methods and paths so additions or removals cannot silently drift from the API reference.

## Repository and domain boundary

`SqliteRepository` implements the same asynchronous methods as `MemoryRepository`. It maps SQL rows back to the existing event, ticket-tier and booking shapes; event `tierIds` are reconstructed from ticket tiers. SQL values use bound parameters. The schema relates users, events, tiers and bookings with foreign keys, unique booking references, status and quantity checks, and `CHECK (sold >= 0 AND sold <= capacity)`. `MemoryRepository` remains available for fast domain and HTTP tests and returns structured clones.

The existing domain functions in `src/domain/` are synchronous and operate on the `createStore()` Maps. `loadDomainStore()` loads repository snapshots and builds that expected domain shape, including event tier IDs, booking-reference lookup maps and empty waitlist queues. Services call the domain functions, then save entities changed by a use case through the injected repository. The shared `validation.js` is the authoritative source for required text, dates, integer values, quantities, sold-out checks and available-seat calculation. Availability subtracts both sold seats and seats reserved for waitlist offers.

## Events

`eventService` coordinates event rules and repository access:

- Create builds a draft event. The `x-user-id` on the request is passed as its `organizerId`.
- Add-tier and publish operations verify that the caller owns the event before invoking the corresponding domain rule and saving changes.
- Unpublish verifies ownership and requires the event to be published. The domain rule changes its status to `draft`; the event fields and ticket tiers are retained.
- List search returns published event summaries and delegates filtering and sorting to `eventSearch.js`.
- View returns a complete summary with ticket tiers, prices, capacity, sold and reserved quantities, and available seats. Published events are public. Draft events are visible only when the optional `x-user-id` matches their organizer; otherwise the service returns `NOT_FOUND`.

The summary shape is produced by `listEventSummaries()` and is shared by event search and single-event retrieval. This avoids separate tier or inventory calculations for the view endpoint.

## Bookings and mock payment

`bookingService` coordinates domain booking rules, state transitions and repository writes. Booking creation checks that the tier belongs to a published event, validates the requested quantity through the domain rules, reserves seats by increasing sold inventory, and stores the pending booking. Prices and amounts are integer cents. In this Stage 1 of Build 5, the service still loads a snapshot, checks inventory in JavaScript, and writes the resulting sold count; the atomic conditional update is intentionally not implemented yet.

The isolated oversell demo starts with one seat remaining, then invokes 50 booking-service requests using `Promise.all`. Each request can load the same pre-booking snapshot before any request writes, so each local domain store can approve the seat and insert a booking. The `sold <= capacity` CHECK remains enabled: the stale writes set the inventory counter to capacity, while the sum of booking quantities can exceed capacity. That is a booking/inventory consistency bug, not a CHECK constraint failure or a proper `SOLD_OUT` response. `Promise.all` starts the asynchronous service calls together; it does not promise parallel SQLite execution.

Viewing a booking uses the repository's reference lookup, checks that the requesting `x-user-id` matches the booking owner, then reads the related ticket tier and event through the injected repository. The response includes an allowlisted set of booking, event, and tier fields; it does not expose payment tokens or card details. The view is read-only and returns pending, paid, and cancelled bookings without changing their state.

Payment first finds the booking and checks that its `userId` matches `x-user-id`. `bookingStateMachine.js` permits the transition from pending to paid. The injected mock gateway accepts only `mock-success` and `mock-decline`; it receives no card number. A decline leaves the booking pending, and invalid or repeated transitions are rejected. Cancellation is limited to the owner’s pending booking and releases its sold seats through the domain inventory rule.

## Caller identity and visibility

This build uses the `x-user-id` header as a temporary caller identity until Build 7 authentication is implemented. It is not a login system or a secure identity provider. Event writes are restricted to the matching organizer ID; booking payment and cancellation are restricted to the matching attendee ID. Event list search and published event views are public. A draft can be viewed only by its organizer.

## HTTP errors

Domain and request failures use the JSON envelope `{ "error": { "code": "...", "message": "..." } }`. The HTTP app maps known codes to statuses, including validation and malformed JSON to 400, missing resources to 404, missing caller identity to 401, ownership failures to 403, payment declines to 402, and invalid states or sold-out inventory to 409. Unexpected errors are logged server-side and return a generic 500 response without a stack trace.

## OpenAPI and Scalar

`src/http/openapi.js` exports the OpenAPI 3.1 document. `createApp()` registers `GET /openapi.json` on the existing Router and serializes that document as JSON. `public/docs.html` loads Scalar's API Reference ESM client and points it at the same-origin `/openapi.json` endpoint. The OpenAPI consistency test compares actual Router registrations with documented operations; other tests check request/response schemas, security requirements and mock payment tokens.
