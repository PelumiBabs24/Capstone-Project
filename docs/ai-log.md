Build 1


Prompt 1: Build 1 prompt (docs/build-1.md)


What I asked: Explain and check for bugs in waitlistQueue.js line 1 -52


What came back:How it works
waitlistQueue.js implements a FIFO queue using a linked list.

Node
Each Node contains:

value: the item stored in the node.
next: a reference to the following node, or null when it is the final node.
Nodes are not exported, so callers can only interact with the queue through its public methods.

Queue
The Queue maintains:

#head: the next item to remove.
#tail: the most recently added item.
#size: the number of items.
The # fields are private, JavaScript’s private class fields.

enqueue(value)
enqueue() creates a node and adds it at the tail.

If the queue is empty, the node becomes both the head and tail.
Otherwise, the old tail points to the new node, and the new node becomes the tail.
The size is incremented.
This is O(1) because it never walks through existing nodes.

dequeue()
dequeue() removes the head:

Returns undefined for an empty queue.
Saves the head’s value.
Moves the head to head.next.
Sets the tail to null if the queue becomes empty.
Decrements the size.
Returns the saved value.
This is also O(1).

For example:


The linked list is now:


peek()
peek() returns the head value without removing it.

It returns undefined if the queue is empty.

size
size is a getter backed by #size.

It is O(1). It does not count nodes by traversing the list.

toArray()
toArray() visits every node and creates a normal array snapshot.

It is O(n), but it is only a convenience/debugging method. It does not use Array.shift() and does not alter the queue.

Bug check
No bug is visible in the queue’s core behavior:

Empty queue: works.
Add to empty queue: sets head and tail.
Add multiple items: linked in arrival order.
Dequeue one item: removes and retains the remaining order.
Dequeue the final item: clears both head and tail.
Reuse after emptying: works.
size: stays synchronized.
The implementation meets the FIFO and O(1) requirements for enqueue, dequeue, peek, and size.

Minor point
The queue is generic, but it does not itself validate values. It accepts undefined, null, or any JavaScript value. If the waitlist requires valid entries, validation belongs in joinWaitlist(), which it already performs for the user ID and quantity.

The class could also remain simple and omit toArray(), but it is useful for tests and debugging.


What was wrong (or "nothing"):I noticed a waitlist bug occurs because offering tickets removes a customer from the queue without reserving the available seats. As a result, multiple customers can receive offers for the same seats, causing over-allocation.




Prompt 2:


What I asked:Fix the waitlist bug: reserve seats immediately when offering tickets, prevent duplicate offers, and release reservations when offers are accepted, rejected or expire. Preserve FIFO order and add tests for all scenarios.

Follow existing project conventions. Work only on `build-1`; never push to or modify shared `main`. Ensure money remains stored as whole integers in kobo/cents.


What came back:Updated the waitlist implementation on build-1.

Changes:

Reserved offered seats immediately.
Added duplicate waitlist and active-offer prevention.
Added accept, reject, and expiry lifecycle functions.
Preserved FIFO queue order.
Kept money in whole integer cents.
Added 6 waitlist lifecycle tests in test/waitlistOffers.test.js.
Verification:

All 6 waitlist tests pass.
npm run demo passes.
npm run benchmark passes.
Branch remains build-1; nothing was pushed or modified on main.
What was wrong (or "nothing"):nothing

Build 2

Prompt: Implement event publishing and summaries, stable merge sort, event filtering/search/sorting, and tests for Build 2 acceptance criteria.

What came back: Added domain sorting and search helpers, publishing and summary functions, unpublishing to satisfy the S04 acceptance criteria, a Node test script, and acceptance-focused tests.

What was wrong (or "nothing"): The first date-sort test expected title order before considering that one event had an earlier time on the same day. The test expectation was corrected to check chronological order first, then title and id for equal timestamps. No implementation rule was uncertain.

Build 3

Prompt: Document the layered architecture and booking lifecycle, add the booking state machine, and build a minimal HTTP router/server with static files, configuration, and tests.

What came back: Added the architecture diagrams, booking state machine, HTTP router and app, server configuration/entrypoint, a minimal public index page, and tests for state transitions, routing, HTTP health, error responses, malformed JSON, and static path containment.

What was wrong (or "nothing"): The workspace had no public/ directory, so a minimal index.html was added to make the static-file server demonstrably usable. No prompt rules were unclear.

Post-Review Fixes

Booking state machine (`src/services/domain/bookingStateMachine.js`): Updated `canTransition()` to check `Object.hasOwn(BOOKING_TRANSITIONS, from)` before reading the transitions. This prevents inherited properties such as `toString` and `constructor` from being treated as booking states. Unknown booking states safely return `false`.

Architecture documentation (`docs/architecture.md`): Changed `EVENTS ||--|{ TICKET_TIERS : offers` to `EVENTS ||--o{ TICKET_TIERS : offers`, representing that an event can have zero or more ticket tiers, including drafts that do not yet have tiers.

Testing and verification during the Build 3 review before merging PR #4:
- `node --test test/bookingStateMachine.test.js`: 3 passed, 0 failed.
- `npm test`: 42 passed, 0 failed.

Build 4

Prompt: Build the in-memory REST API using the existing HTTP foundation and domain modules, with injected repository/services, mock-token payments, API examples, and real-server tests.

What came back: Added the Map-backed memory repository, event and booking services, mock payment gateway, API route registration, curl examples, and HTTP-level API tests. At that point, the domain modules were located in `src/services/domain/`; they were later intentionally moved to `src/domain/`. The app and server compose dependencies without adding storage or packages.

What was wrong (or "nothing"): nothing. The mock gateway accepts only `mock-success` and `mock-decline`; event creation and organizer changes use the `x-user-id` as the organizer identity.

Build 4 follow-up: Integrated the existing shared validation helpers into inventory and event search, preserving date-only ISO inputs and accounting for reserved waitlist seats. Added the OpenAPI 3.1 document and `/openapi.json` route, a `/docs.html` page generated from the document, and validation, route-consistency, and HTTP documentation tests. The Build 4 API description uses mock tokens only and reflects the current in-memory behavior.

Build 4 event routes and architecture

Prompt: Add organizer-only event unpublishing and a single-event view, document the actual Build 4 architecture, and include the routes in OpenAPI and Scalar.

What came back: Reused the event domain rules and summary builder, added the two service-backed routes, documented their access rules and response examples in OpenAPI, expanded HTTP and OpenAPI tests, and replaced the historical Build 3 architecture description with the current Build 4 structure and data flow.

What was wrong (or "nothing"): no unrelated implementation issue was found. Published events remain public; draft events are visible only to their organizer, which is identified by the existing `x-user-id` header. Unpublishing a draft is rejected with `INVALID_STATE`.

Build 4: View a booking

Prompt: Add `GET /api/bookings/:reference` so an attendee can retrieve only their own booking, including booking status and related event and ticket-tier details. Add real-server tests, OpenAPI/Scalar documentation, a curl example, and architecture notes without changing create, pay, or cancel behavior.

What came back: Added a read-only service operation using the injected repository, required the existing `x-user-id` identity in the route, returned allowlisted booking/event/tier fields, and documented and tested the endpoint for pending, paid, and cancelled bookings.

What was wrong (or "nothing"): Nothing found. A whitespace-only path reference returns `VALIDATION`, an unknown reference returns `NOT_FOUND`, and an owner mismatch returns `FORBIDDEN`.

Verification: `npm test` passed (76 tests); the focused API and OpenAPI tests passed (22 tests); `npm run demo` and `npm run benchmark` passed. A live HTTP check confirmed the owner can view pending, paid and cancelled bookings, another user receives `403`, and create, pay and cancel still work. The OpenAPI route and Scalar page were checked over HTTP, and the rendered Scalar navigation displays `GET /api/bookings/{reference}`.

Build 5: SQLite and overselling, Stage 1

Prompt: Add a built-in `node:sqlite` connection, schema, SQLite repository implementing the existing memory repository interface, persistent server composition, repeat-safe seeding, and an isolated 50-request oversell demo. Keep the `sold <= capacity` CHECK and do not implement the atomic Stage 2 fix.

What came back: The server now injects `SqliteRepository`; the same event and booking services continue to work with either SQLite or `MemoryRepository`. The schema creates users, events, ticket tiers and bookings with foreign keys, uniqueness and validation constraints. The seed can run repeatedly, and the oversell demo uses a temporary database.

What was wrong (or "nothing"): The Stage 1 result is the intended bug: each service call can load the same sold-count snapshot before yielding, approve the remaining seat in its own local store, and then save an absolute sold count of capacity. The run produced 50 successful requests, 0 failed requests (0 proper `SOLD_OUT` responses and 0 SQLite CHECK errors), and 99 booking rows for capacity 50; the sold counter remained 50. The constraint protects the counter; it does not ensure the counter agrees with booking rows. An initial test expected the tier's pre-booking sold count and assumed a SQLite error code; I corrected it to assert the persisted increment and the runtime's CHECK/FK error messages.

Verification: `npm test` passed (80 tests); `npm run seed` passed twice; `npm run demo` and `npm run benchmark` passed. `npm run oversell` reproduced the mismatch above. The SQLite restart test created and read event/booking data through the HTTP API across server/database close and reopen. Node v24.21.0 exposes `node:sqlite`; the required CHECK was separately verified to reject an out-of-range sold count.

Build 5: SQLite and overselling, Stage 2

Prompt: Fix overselling in SQLite with a conditional atomic seat update and booking insert in one transaction. A zero-row update must return `SOLD_OUT`; the insert must roll back the seat update if it fails. Add a 50-request SQLite concurrency test and report before/after demo numbers.

What came back: The booking service now prepares a booking without relying on stale inventory or writing `saveTier()`. Both repositories implement `createBookingWithInventory`; SQLite uses a conditional `UPDATE` and `INSERT` inside one transaction, while memory performs its corresponding check-and-write synchronously. Tests cover 50 concurrent requests and rollback after a duplicate-reference insert failure.

What was wrong (or "nothing"): The first focused run exposed a missing `tierId` assignment in the new domain booking-record helper; I corrected it before proceeding. No double-check or JavaScript lock is used for SQLite reservation. A JavaScript lock only coordinates callers sharing that one process and disappears across processes; a separate read/check followed by a write lets competing requests observe the same seat before either reserves it.

Verification: `npm test` passed (82 tests); `node --test test/oversell.test.js` passed (2 tests). The final `npm run oversell` reported 1 successful booking, 49 `SOLD_OUT` failures, 1 newly booked seat, zero SQLite CHECK errors, and zero overbooked booking rows (50 existing plus the winner for capacity 50). Before the fix, the Stage 1 run reported 50 successes and 49 overbooked rows. `npm run demo` and `npm run benchmark` passed after the final code changes.

## Build 7: Authentication, authorization and connected React frontend

### Prompt 1: Build 7 implementation (attached Build 7 specification)
- **What I asked:** Implement password signup/login, expiring signed tokens, role and ownership enforcement, SQLite migration, missing private list endpoints, a real API-backed React frontend, documentation, and regression tests.
- **What came back:** Added scrypt password hashes, HS256 bearer tokens, `AUTH_SECRET` startup validation, safe auth endpoints, legacy-safe SQLite user columns and unique emails, role/ownership guards, organizer and attendee list routes, and React pages for discovery, event checkout, login/signup, tickets and organizer event management.
- **What was wrong (or "nothing"):** The target repository did not contain `docs/build-7.md`; the detailed attached prompt was used as the specification. An initial SQLite schema draft placed a table constraint before a later column and failed fresh database creation; reordered it and added a fresh/migrated database regression. A first focused API run exposed OpenAPI assertions that still expected the old header scheme; updated them to bearer authentication. Login originally skipped password hashing for unknown emails, risking a timing-based account-existence signal; it now verifies against a process-random dummy hash.
- **What I corrected and verified:** Added API tests for signup, roles, duplicate normalized email, login error parity, malformed/modified/expired tokens, booking privacy, event ownership and role enforcement. Added a legacy SQLite migration test confirming existing events and bookings survive and registered users persist after restart. Final checks: `npm test` passes all 96 tests; `event-ui/npm run lint` passes without warnings; `event-ui/npm run build` succeeds.
- **Decisions/uncertainties:** Existing placeholder user rows remain with null auth fields so old event/booking foreign keys remain intact and those rows cannot log in. The Build 7 React client is the separate `event-ui/` app already present as untracked starter work; the Build 6 static `public/` frontend remains mock-based. For conflicting booking-privacy wording in the supplied materials, followed the explicit final acceptance criteria and API story: another attendee receives HTTP 403 `FORBIDDEN`. Browser automation successfully signed up an organizer and opened the dashboard, but the browser tool disconnected before the rest of the flow could be run. Automated real-server API tests cover event creation, tiering, publish/list, attendee booking and payment; the full click-through in the browser remains to be demonstrated.

Build 6: Mock-data frontend

Prompt: Replace the starter frontend with the required mock-data homepage and event/checkout pages. Use ES modules, a reusable safe DOM helper, backend-compatible mock API shapes, a 10-minute seat hold, mock success/decline payments, responsive styling, documentation and focused tests. Preserve `public/docs.html`, seeded price changes and the existing backend.

What came back: Added `public/event.html`, `public/css/styles.css`, `public/js/ui.js`, `public/js/mockData.js`, `public/js/api.js`, `public/js/pages/home.js`, and `public/js/pages/event.js`. The homepage now loads mock event summaries, exposes text, city, maximum-price and sort controls, and links to individual event pages. The event page shows tiers and seats, validates 1–10 quantities, holds seats in memory, shows a live countdown, and handles both mock payment outcomes. The `el()` helper uses DOM nodes and `textContent` rather than `innerHTML`; no frontend JavaScript uses `fetch()`.

Added mock API tests for filtering, sorting, detail shapes, sold-out tiers, quantity validation, successful and declined payments, retry behavior and one-time hold release. Added `docs/user-stories.md`, updated `README.md`, and preserved the existing seeded Lagos General tier price correction.

What was wrong (or "nothing"): The starter homepage and modal implementation were replaced rather than retained as unused or duplicate frontend code. The mock 10-minute hold is an explicitly in-memory frontend simulation; it is not presented as existing production API behavior.

## Build 8: refunds, waitlist offers and booking maintenance

- **What I implemented:** Added an injectable millisecond clock and pure integer-cent refund policy; backward-compatible SQLite columns for booking creation, refund and expiry times; persistent FIFO waitlist entry/offer tables; atomic compare-and-set booking cancellation and seat release; mock refunds; sold-out waitlist join, active offer listing and accept APIs; a 10-minute unpaid hold; a 15-minute waitlist offer; a directly testable maintenance job scheduled once per minute; React refund previews, sold-out Join waitlist actions, and active offer countdown/acceptance; and updated API, architecture and story documentation.
- **What was wrong (or "nothing"):** My first OpenAPI edit accidentally nested the new refund-preview and waitlist paths under the cancellation path. The route/schema consistency test exposed the mismatch; I moved them to top-level paths and reran the focused checks. An existing API test expected that paid bookings could not be cancelled; I updated its expectation to match the new Build 8 requirement and added a repeated-cancellation check.
- **What I tested:** Refund tests cover exactly 7 days, 6 days 23 hours, exactly 2 days, 1 day 23 hours, started events and invalid inputs. API/service tests cover refund preview, paid cancellation twice with one release, waitlist sold-out and duplicate errors, FIFO order, expiry handoff, expired-offer rejection, exact hold threshold behavior, hold expiry and re-offering released seats. A SQLite restart test verifies persistent offer state and atomic acceptance.
- **Password handling:** Preserved the Build 7 implementation in `src/lib/password.js`: scrypt, a fresh cryptographically random 16-byte salt for each hash, equal-length verification buffers, and `timingSafeEqual`. No password or salt is added to booking/waitlist responses or logs.
- **Debugging exercise status:** No `docs/debugging-exercise.md` exists in this checkout, and fetching the corresponding file from the supplied upstream repository returned HTTP 404. The exercise instructions were therefore unavailable to inspect; I have not invented a debugging scenario or claimed the required exercise write-up is complete. Provide the instructor’s instructions before that item can be finished.

## Build 9: signed tickets, event staff check-in and security

- **What I implemented:** Made public signup ignore client roles and always create attendees; added the one-time local organizer provisioning service and hidden-password CLI; made organizer-owned event assignments the source of staff permission while preserving the attendee role and ticket access; bounded and cleaned rate-limit IP buckets; migrated old Build 8 SQLite booking constraints to permit `checked_in`; retained ticket HMAC signing, owner-only token issuance and conditional atomic check-in; and updated setup, security, API, architecture and story documentation.
- **What was wrong (or "nothing"):** The audit found that public signup could mint organizer and staff roles. During implementation I initially considered promoting assigned attendees globally; that would have removed their attendee-only booking access. I changed the authorization design to keep the attendee role and grant only event-scoped staff access through the existing owner-controlled assignment table. The original vendored `public/js/qr.js` is absent, so I did not invent or substitute an encoder and left attendee QR rendering pending that file.
- **Follow-up correction:** An interim change disabled public signup without support in the Build 9 requirements. It was removed; public signup remains available by default and assigns the attendee role regardless of client input. The original QR encoder is absent, so QR rendering remains pending that file.
- **Final verification:** The full backend, frontend lint/build and diff checks were rerun after the final code change; see the completion report for fresh results.
