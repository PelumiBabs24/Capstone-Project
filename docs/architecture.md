# Build 8 Architecture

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
    refundPolicy.js                 pure time-based refund calculation
    sorting.js                      stable merge sort
    validation.js                   shared text, date, quantity and inventory rules
    waitlistQueue.js                 FIFO linked-list queue
  http/
    apiRoutes.js                    route registration and request translation
    guards.js                       bearer verification and role authorization
    app.js                          HTTP parsing, routing, static files and errors
    router.js                       route matching and registration metadata
    openapi.js                      OpenAPI 3.1 document
    async.mjs                       standalone async/await example
  lib/
    clock.js                        injectable millisecond clock
    password.js                     salted scrypt password hashes
    token.js                        expiring HS256 bearer tokens
    mockPaymentGateway.js            success/decline simulation using mock tokens
  repositories/
    memory.js                       asynchronous Map-backed data access for tests
    sqlite.js                       asynchronous SQLite repository interface
  services/
    authService.js                  signup, login and safe current-user lookup
    bookingService.js               booking, payment, refund and cancellation use cases
    domainStore.js                  adapts repository snapshots for domain rules
    eventService.js                 event use cases and event visibility
    seatService.js                   inventory and waitlist persistence boundary
    waitlistService.js               FIFO waitlist offers and acceptance
  jobs/
    maintenance.js                  expired booking and waitlist-offer maintenance

test/                               node:test domain, HTTP, API, OpenAPI and SQLite tests
scripts/
  seed.js                           idempotently adds one sample event and tier
  oversell-demo.js                  isolated Stage 1 stale-snapshot demonstration
public/
  index.html                        mock-data event browsing page
  event.html                        individual event and mock checkout page
  css/styles.css                    responsive frontend styles
  js/ui.js                          safe DOM element helper and shared money formatting
  js/mockData.js                    deterministic frontend sample events
  js/api.js                         Promise-based mock API with backend-shaped responses
  js/pages/home.js                  homepage filtering, sorting and card rendering
  js/pages/event.js                 tier selection, holds, countdown and mock payment
  docs.html                         Scalar API reference client
event-ui/                            Build 7 React client and Vite proxy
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

`server.js` creates one SQLite database and `SqliteRepository`, injects the shared clock, repository-backed seat service, waitlist service, mock payment gateway and auth/event/booking services, then passes them to `createApp()`. It also schedules the directly testable maintenance job with `setInterval`. The HTTP app uses the existing `Router`; `apiRoutes.js` registers handlers that extract path parameters and request bodies, authenticate protected calls, invoke services and choose HTTP success statuses. Business rules remain in services and `src/domain/`, not in route handlers. The same service factories are tested with `MemoryRepository`.

`Router.routes` exposes read-only copies of registered method/path pairs. The OpenAPI test compares this metadata to the documented methods and paths so additions or removals cannot silently drift from the API reference.

## Repository and domain boundary

`SqliteRepository` implements the same asynchronous methods as `MemoryRepository`. It maps SQL rows back to event, ticket-tier, booking, waitlist-entry and offer shapes; event `tierIds` are reconstructed from ticket tiers. SQL values use bound parameters. The schema relates users, events, tiers, bookings, waitlist entries and offers with foreign keys, unique booking references, status and quantity checks, and `CHECK (sold >= 0 AND sold <= capacity)`. Booking creation time, refund amount, and expiry time are nullable on migrated legacy bookings; existing rows remain readable, while new bookings record their creation time. `MemoryRepository` remains available for fast service and HTTP tests and returns structured clones.

The user table keeps nullable authentication columns for legacy placeholder rows. Database initialization adds missing email, password-hash and role columns and a partial unique email index without deleting existing rows. Build 1–6 placeholder users have no email or password hash and cannot log in; registered users are stored with normalized email and a valid role.

The existing domain functions in `src/domain/` are synchronous and operate on the `createStore()` Maps. `loadDomainStore()` loads event, tier and booking snapshots for those rules. The production waitlist uses dedicated repository operations instead of transient queue snapshots so FIFO entries and active offers persist across restarts. The shared `validation.js` is the authoritative source for required text, dates, integer values, quantities, sold-out checks and available-seat calculation. Availability subtracts both sold seats and seats reserved for waitlist offers.

## Events

`eventService` coordinates event rules and repository access:

- Create builds a draft event. The verified token subject is passed as its `organizerId`; the client cannot supply an owner ID.
- Add-tier and publish operations verify that the caller owns the event before invoking the corresponding domain rule and saving changes.
- Unpublish verifies ownership and requires the event to be published. The domain rule changes its status to `draft`; the event fields and ticket tiers are retained.
- List search returns published event summaries and delegates filtering and sorting to `eventSearch.js`.
- View returns a complete summary with ticket tiers, prices, capacity, sold and reserved quantities, and available seats. Published events are public. Draft events are visible only when a valid optional bearer token identifies their organizer; otherwise the service returns `NOT_FOUND`.
- `GET /api/my/events` filters event summaries to the authenticated organizer, including their drafts.

The summary shape is produced by `listEventSummaries()` and is shared by event search and single-event retrieval. This avoids separate tier or inventory calculations for the view endpoint.

## Bookings and mock payment

`bookingService` coordinates domain booking rules, state transitions and repository writes. Booking creation validates the event, tier, user and quantity and prepares a pending booking without consulting the snapshot's `sold` value. `SqliteRepository.createBookingWithInventory()` performs one parameterized conditional `UPDATE` and the booking `INSERT` in a single transaction. A zero-row update is rolled back and returned as `SOLD_OUT`; an insert error rolls back the inventory change as well. The memory repository implements the same method for service compatibility. Prices and amounts are integer cents.

The isolated oversell demo starts with one seat remaining, then invokes 50 booking-service requests using `Promise.all`. The Stage 1 implementation exposed stale snapshots: 50 requests succeeded, creating 99 booking rows for capacity 50 even though the `sold` counter remained 50. With the Stage 2 atomic reservation, one request succeeds and 49 receive `SOLD_OUT`; the database contains 50 booking rows total, the sold counter is 50, and no booking rows exceed capacity. The `sold <= capacity` CHECK remains enabled; it is a final invariant, while the conditional update provides the expected `SOLD_OUT` application behavior. `Promise.all` starts the asynchronous service calls together; it does not promise parallel SQLite execution.

Viewing a booking uses the repository's reference lookup, checks that the verified token subject matches the booking owner, then reads the related ticket tier and event through the injected repository. The response includes an allowlisted set of booking, event, and tier fields; it does not expose payment tokens or card details. The view is read-only and returns booking status without changing it. `GET /api/bookings` returns the same safe details filtered to the authenticated attendee.

Paid cancellation computes the refund from the event start time and injected clock. The mock gateway accepts only an integer-cent refund request. The repository uses a transaction and a conditional booking-status update to release the booking quantity from `sold` only once; a repeated cancellation cannot match the expected prior state. Pending bookings can also be cancelled, and the freed seats are offered to eligible waitlist members.

New pending bookings store their creation time. The ten-minute hold is checked on payment, and `createMaintenanceJob()` independently scans older pending bookings, uses the same compare-and-set seat release, then offers released inventory. The server runs this job once per minute; tests invoke it directly with an injected clock.

The waitlist is persisted in FIFO creation order. Joining requires no available seats and rejects an attendee who already has a waiting entry or active offer. When inventory becomes available, each eligible entry is offered seats and the tier’s `reserved` count is increased atomically with offer creation. Offers expire after 15 minutes; expiration releases the reservation and immediately attempts the next eligible entry. Acceptance atomically moves reserved seats to sold inventory and creates a pending booking with a fresh ten-minute hold.

Payment first finds the booking and checks that its `userId` matches the verified token subject. `bookingStateMachine.js` permits the transition from pending to paid. The injected mock gateway accepts only `mock-success` and `mock-decline`; it receives no card number. A decline leaves the booking pending, and invalid or repeated transitions are rejected. Cancellation is limited to the owner and supports pending or paid bookings; repository compare-and-set operations prevent repeated status changes from releasing sold seats twice.

## Authentication and authorization

`authService` normalizes email, always creates public signups as attendees (ignoring any submitted role), hashes passwords with `scrypt`, and returns a safe user plus a signed token. The local `provision:organizer` command invokes a one-time repository operation that succeeds only when no organizer exists. Login uses the same `INVALID_CREDENTIALS` code and message for an unknown account and a wrong password. Safe API user objects contain only `id`, `email` and `role`.

`token.js` signs and verifies HS256 tokens with `AUTH_SECRET`. Tokens include `sub`, `role`, `iat` and `exp`; verification rejects unsupported algorithms, malformed or changed signatures, missing claims and expired tokens. `AUTH_SECRET` is required at server startup and must contain at least 32 bytes. Passwords and hashes are never put in token claims.

`guards.js` reads only the bearer token and derives identity and role from its verified claims. Organizer routes require the organizer role and the event service checks ownership. Booking routes require the attendee role and booking services check ownership. Organizers authorize existing attendee accounts through an event assignment after the service verifies event ownership. The attendee's global role remains unchanged; the `event_staff` row grants staff access only to that event. Staff event listing and check-in require authentication and the assignment, checked again by the repository's atomic check-in update. A different authenticated account receives `FORBIDDEN`; missing or invalid tokens receive `UNAUTHENTICATED`. Public event search and published event details remain public.

Ticket codes use HMAC-SHA256 with `TICKET_TOKEN_SECRET`, which must be distinct from the authentication secret. Their payload contains only the booking reference and issue timestamp. The check-in service verifies the signature, then the repository conditionally changes only a paid, unchecked booking whose tier belongs to the selected event and has an assignment for the caller. SQLite performs this in one `UPDATE`; the memory repository applies the same predicate synchronously. Startup migrates legacy Build 8 booking tables to accept the `checked_in` state while preserving their rows.

The React app in `event-ui/` uses one API client for HTTP calls, stores only a token and safe user in session storage, and revalidates the token with `/api/auth/me` on reload. Vite proxies `/api` to the backend. Its event page offers waitlist joining for sold-out tiers, while My Tickets shows refund previews and active offers with countdowns and acceptance. The older `public/` Build 6 pages remain mock-data examples and are not the connected client.

## HTTP errors

Domain and request failures use the JSON envelope `{ "error": { "code": "...", "message": "..." } }`. The HTTP app maps known codes to statuses, including validation and malformed JSON to 400, missing resources to 404, unauthenticated access and invalid credentials to 401, duplicate email and invalid states to 409, ownership or role failures to 403, payment declines to 402, and sold-out inventory to 409. Unexpected errors are logged server-side and return a generic 500 response without a stack trace.

## OpenAPI and Scalar

`src/http/openapi.js` exports the OpenAPI 3.1 document. `createApp()` registers `GET /openapi.json` on the existing Router and serializes that document as JSON. `public/docs.html` loads Scalar's API Reference ESM client and points it at the same-origin `/openapi.json` endpoint. The OpenAPI consistency test compares actual Router registrations with documented operations; other tests check request/response schemas, security requirements and mock payment tokens.
