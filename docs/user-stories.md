# Product Backlog: User Stories

Each Build is one sprint. The target Build column identifies the builds that finish each story end to end, including rules, API, and the screen where applicable. Several stories are touched in more than one build.

## Roles

| Role | Responsibilities |
|---|---|
| Organizer | Creates, edits and publishes events and ticket tiers |
| Attendee | Browses, books, pays, cancels and joins waitlists |
| Staff | Checks people in at the door |

## S01 — Attendee signs up and logs in

- **Role:** Attendee
- **Want:** To create an account and log in.
- **Why:** To keep my bookings private.
- **Priority:** Must
- **Target Build:** 7
- **Backend/API:** Completed in Build 7 with attendee-only public signup, scrypt password hashes, expiring HS256 bearer tokens, normalized unique emails and server-side role checks.
- **Frontend:** Login/signup, session revalidation and role-protected pages are available.
- **Acceptance criteria:**
  - **Given** a new email and a password of at least 8 characters, **When** a visitor signs up, **Then** an attendee account is created, the password is stored only as a hash, and a signed token is returned.
  - **Given** an email that is already registered, **When** someone signs up with it, **Then** the request is rejected with `EMAIL_TAKEN`.
  - **Given** correct credentials, **When** the user logs in, **Then** a signed token is returned.
  - **Given** a wrong password or an unknown email, **When** someone logs in, **Then** the request is rejected with `INVALID_CREDENTIALS`, with the same message for both cases.
  - **Given** a missing, edited or expired token, **When** any protected request is made, **Then** it is rejected with `UNAUTHENTICATED`.

## S02 — Organizer creates an event

- **Role:** Organizer
- **Want:** To create an event with title, city, venue and date.
- **Why:** To make it possible for people to find it.
- **Priority:** Must
- **Target Build:** 2 (rules), 4 (API), 7 (screen)
- **Backend/API:** Completed in Builds 2, 4 and 7. Event creation produces a draft event; Build 7 authenticates the organizer and enforces ownership.
- **Frontend:** Completed in Build 7. The organizer dashboard creates and lists the authenticated organizer's draft events through the real API.
- **Acceptance criteria:**
  - **Given** a valid organizer identity and event details, **When** the create API is called, **Then** a draft event is saved with a title, city, venue and date.
  - **Given** missing or invalid event details, **When** creation is attempted, **Then** the request is rejected and no event is saved.
  - **Given** an organizer using the Build 7 screen, **When** valid details are submitted, **Then** the event is created and shown as a draft.

## S03 — Organizer adds ticket tiers

- **Role:** Organizer
- **Want:** To add ticket tiers with a price and capacity.
- **Why:** To sell different kinds of ticket.
- **Priority:** Must
- **Target Build:** 2, 4, 7
- **Backend/API:** Completed in Builds 2 and 4. Tier prices remain whole integer cents/kobo.
- **Frontend:** Completed in Build 7. The organizer dashboard adds tiers through the real API with integer kobo/cents prices.
- **Acceptance criteria:**
  - **Given** an owned draft event, **When** a tier with a valid integer price and capacity is added, **Then** the tier is saved with zero sold seats and the requested capacity.
  - **Given** an invalid price or capacity, **When** tier creation is attempted, **Then** the request is rejected.
  - **Given** an unknown event or a caller that does not own the event, **When** tier creation is attempted, **Then** `NOT_FOUND` or `FORBIDDEN` is returned as appropriate.
  - **Given** the Build 7 organizer screen, **When** the organizer submits valid tier details, **Then** the tier is visible on the event.

## S04 — Organizer publishes and unpublishes events

- **Role:** Organizer
- **Want:** To publish and unpublish an event.
- **Why:** To control when it goes public.
- **Priority:** Must
- **Target Build:** 2, 4, 7
- **Backend/API:** Completed in Builds 2 and 4. Publishing requires at least one tier and ownership; draft events remain private to their organizer.
- **Frontend:** Completed in Build 7. The organizer dashboard publishes and unpublishes owned events through the real API.
- **Acceptance criteria:**
  - **Given** an owned event with at least one tier, **When** the organizer publishes it, **Then** it becomes public and appears in event listings.
  - **Given** a published event, **When** the owner unpublishes it, **Then** it returns to draft and leaves public listings.
  - **Given** an event without tiers, **When** publishing is attempted, **Then** the request is rejected.
  - **Given** a non-owner, **When** publish or unpublish is attempted, **Then** `FORBIDDEN` is returned.

## S05 — Attendee searches, filters and sorts published events

- **Role:** Attendee
- **Want:** To search, filter and sort published events.
- **Why:** To find an event I like.
- **Priority:** Must
- **Target Build:** 2, 4, 6
- **Backend/API:** Completed in Builds 2 and 4.
- **Frontend:** Build 6 uses mock data; Build 7 also provides real API-backed discovery and search in React.
- **Acceptance criteria:**
  - **Given** published mock events, **When** I enter a title or venue search, **Then** matching cards appear.
  - **Given** city and maximum-price controls, **When** I select or enter values, **Then** only matching events remain.
  - **Given** sorting choices, **When** I choose date, price or availability, **Then** the cards are reordered.

## S06 — Attendee books tickets from a selected tier

- **Role:** Attendee
- **Want:** To book a number of tickets from a tier.
- **Why:** To get a place.
- **Priority:** Must
- **Target Build:** 2, 4, 6
- **Backend/API:** Completed in Builds 2, 4 and 5. Atomic SQLite booking inventory prevents overselling.
- **Frontend:** Build 6 uses mock data; Build 7 provides real API-backed bookings and mock payment in React.
- **Acceptance criteria:**
  - **Given** an event page, **When** I select a tier and quantity, **Then** ticket prices and total are shown.
  - **Given** quantity outside 1–10 or remaining inventory, **When** I checkout, **Then** booking is rejected.
  - **Given** a sold-out tier, **When** I view it, **Then** it is clearly unavailable and cannot be submitted.

## S07 — Attendee pays for a booking using mock payment

- **Role:** Attendee
- **Want:** To pay for a booking using mock payment.
- **Why:** To confirm the booking without real money.
- **Priority:** Must
- **Target Build:** 4, 6
- **Backend/API:** Completed in Build 4 with `mock-success` and `mock-decline`.
- **Frontend:** Build 6 uses mock data; Build 7 provides real API-backed mock payment in React.
- **Acceptance criteria:**
  - **Given** a valid pending mock booking, **When** I use `mock-success`, **Then** the booking becomes paid and no real charge occurs.
  - **Given** a valid pending mock booking, **When** I use `mock-decline`, **Then** an error appears and retry remains available while held.
  - **Given** an expired hold, **When** I attempt payment, **Then** payment is blocked and the seats are released once.

## S08 — The last ticket is sold to only one person

- **Role:** Attendee
- **Want:** To be certain the last ticket is sold to only one person.
- **Why:** Nobody should turn up to a full event.
- **Priority:** Must
- **Target Build:** 5
- **Backend/API:** Completed in Build 5. The SQLite conditional update and transaction make concurrent reservation atomic.
- **Frontend:** No overselling demo screen is implemented in Build 6.
- **Acceptance criteria:**
  - **Given** one available seat and 50 concurrent booking requests, **When** the requests run together, **Then** one succeeds and the others receive `SOLD_OUT`.
  - **Given** a booking insert that fails after inventory is reserved, **When** the transaction rolls back, **Then** the inventory change is also undone.

## S09 — Attendee cancels and receives a policy-based refund

- **Role:** Attendee
- **Want:** To cancel a booking and receive a refund according to policy.
- **Why:** To avoid losing value when plans change.
- **Priority:** Must
- **Target Build:** 8
- **Backend/API:** Completed in Build 8. Paid cancellations calculate a whole-cent refund, call the mock gateway and atomically compare-and-set booking status while releasing seats once. `GET /api/bookings/:reference/refund-preview` lets the owner preview first.
- **Frontend:** Completed in Build 8 in the existing React My Tickets page. Paid bookings show the refund amount before a separate confirmation action.
- **Acceptance criteria:**
  - **Given** a paid booking and an event 7 days or more away, **When** the attendee cancels, **Then** 100% is refunded and the seats are released once.
  - **Given** a paid booking and an event at least 2 days but fewer than 7 days away, **When** the attendee cancels, **Then** 50% is refunded and the seats are released once.
  - **Given** an event fewer than 2 days away, **When** a paid booking is cancelled, **Then** no refund is paid and the seats are released once.
  - **Given** an event that has already started, **When** refund calculation is attempted, **Then** the request fails with `EVENT_STARTED`.
  - **Given** a booking that is already cancelled or refunded, **When** the attendee cancels again, **Then** the request is rejected and the seats are not released a second time.
  - **Given** a cancellation screen, **When** a paid booking is selected, **Then** the calculated refund amount is shown before the attendee confirms.

## S10 — Unpaid bookings expire

- **Role:** Attendee
- **Want:** Unpaid bookings to expire.
- **Why:** Seats should not be locked forever.
- **Priority:** Must
- **Target Build:** 8
- **Backend/API:** Completed in Build 8. New bookings record creation time; a ten-minute hold is enforced during payment and by the directly testable maintenance job. A compare-and-set transition cancels an expired pending booking and releases inventory once.
- **Frontend:** The connected React My Tickets page supports the booking lifecycle; expired holds cannot be paid and return `BOOKING_EXPIRED`.
- **Acceptance criteria:**
  - **Given** a pending booking older than the hold time, **When** the expiry job runs, **Then** the booking becomes cancelled and its seats are released once.
  - **Given** an expired booking, **When** the attendee tries to pay, **Then** the request is rejected with `BOOKING_EXPIRED`.
  - **Given** a paid booking, **When** the expiry job runs, **Then** the paid booking is unchanged.
  - **Given** expired holds release seats, **When** a waitlist offer is due, **Then** the maintenance job may offer the seats in waitlist order.

## S11 — Attendee joins a waitlist

- **Role:** Attendee
- **Want:** To join the waitlist for a sold-out tier.
- **Why:** I can still get a seat if one becomes available.
- **Priority:** Should
- **Target Build:** 8
- **Backend/API:** Completed in Build 8. `POST /api/waitlist` validates sold-out status, returns a FIFO position and rejects duplicate active entries.
- **Frontend:** Completed in Build 8 in the existing React event details page, which offers Join waitlist for sold-out tiers.
- **Acceptance criteria:**
  - **Given** a sold-out tier, **When** an attendee joins the waitlist, **Then** the attendee is added at the end of the line.
  - **Given** a tier that still has seats, **When** an attendee tries to join, **Then** the request is rejected with `NOT_SOLD_OUT`.
  - **Given** an attendee already on the waitlist, **When** they join again, **Then** the request is rejected with `ALREADY_ON_WAITLIST`.
  - **Given** the sold-out event screen, **When** the attendee is eligible, **Then** a Join waitlist action is shown.

## S12 — Attendee receives a time-limited waitlist offer

- **Role:** Attendee
- **Want:** To receive a freed seat in order and for a limited time.
- **Why:** The waitlist process should be fair.
- **Priority:** Should
- **Target Build:** 8
- **Backend/API:** Completed in Build 8. Available inventory is reserved transactionally for each eligible FIFO offer for 15 minutes; expiry releases the reservation and immediately attempts the next eligible entry. Attendees can list and accept only their own active offers.
- **Frontend:** Completed in Build 8 in My Tickets, which shows active offers with a live countdown and Accept action.
- **Acceptance criteria:**
  - **Given** waitlist members A, B and C in that order, **When** one seat is freed, **Then** A is offered the seat and the seat is held for A, not B or C.
  - **Given** A does not accept before the offer deadline, **When** the offer expires, **Then** the seat passes to B.
  - **Given** an expired offer, **When** A tries to accept it, **Then** the request is rejected with `OFFER_EXPIRED`.
  - **Given** an active offer, **When** the waiting page is displayed, **Then** it shows the remaining time and an Accept action.
  - **Given** an offer seat, **When** the offer is accepted or rejected or expires, **Then** the reservation is not held for a stale offer a second time.

## S13 — Attendee sees only their own bookings

- **Role:** Attendee
- **Want:** To see only my own bookings.
- **Why:** My booking data is private.
- **Priority:** Must
- **Target Build:** 7
- **Backend/API:** Completed in Build 7. Bearer-token attendee identity filters booking lists and ownership checks protect individual bookings.
- **Frontend:** Completed in Build 7. The My Tickets page lists and cancels the authenticated attendee's eligible bookings.
- **Acceptance criteria:**
  - **Given** attendee A owns a booking, **When** attendee B requests it, **Then** the request is rejected with `FORBIDDEN`.
  - **Given** an authenticated attendee, **When** they request the booking list, **Then** only their own bookings are returned.
  - **Given** organizer A owns an event, **When** organizer B tries to edit it, **Then** the request is rejected with `FORBIDDEN`.
  - **Given** an attendee account, **When** it tries to create an event, **Then** the request is rejected with `FORBIDDEN`.
  - **Given** a protected request with no valid account token, **When** it is made, **Then** it is rejected with `UNAUTHENTICATED`.

## S14 — Staff checks tickets using QR codes

- **Role:** Staff
- **Want:** To scan a ticket QR code at the door.
- **Why:** I can admit the right people.
- **Priority:** Must
- **Target Build:** 9
- **Backend/API:** Build 9 implements owner-only staff assignments, owner-only signed ticket-token issuance, and staff check-in limited to assigned events. An attendee without an assignment receives `FORBIDDEN`; authorized accounts keep their attendee role and booking access.
- **Frontend:** Build 9 provides a staff sign-in, assigned-event selector, manual ticket-code entry, and built-in browser camera decoding where supported. The attendee QR display remains blocked until the original `public/js/qr.js` encoder is supplied.
- **Acceptance criteria:**
  - **Given** a paid booking, **When** staff scan its signed QR code, **Then** the booking is checked in and the check-in time is recorded.
  - **Given** a QR code for a different event, **When** staff scan it at this event, **Then** it is rejected.
  - **Given** an attendee without an assignment, **When** they try to scan through the staff endpoint, **Then** the request is rejected with `FORBIDDEN`.
  - **Given** an attendee account assigned by the event owner and a paid booking, **When** its signed code is entered or scanned, **Then** exactly one valid check-in is recorded for that assigned event.

## S15 — Forged and repeated ticket scans are rejected

- **Role:** Staff
- **Want:** Forged and repeated ticket scans to be rejected.
- **Why:** Nobody should get in twice or enter with a fake ticket.
- **Priority:** Must
- **Target Build:** 9
- **Backend/API:** Build 9 signs and verifies ticket codes, rejects invalid and ineligible bookings, and atomically records check-in and duplicate time in SQLite. The in-memory repository has the same eligibility rules.
- **Frontend:** Build 9 reports invalid, ineligible and duplicate scans on the check-in screen. Displaying a QR on the attendee tickets page remains blocked pending the original encoder file.
- **Acceptance criteria:**
  - **Given** a QR code that was edited or made up, **When** staff scan it, **Then** it is rejected as invalid.
  - **Given** a valid code that has already been scanned, **When** it is scanned again, **Then** it is rejected as a duplicate and the response shows the first check-in time.
  - **Given** a booking that was refunded or cancelled, **When** its code is scanned, **Then** the code is rejected.
  - **Given** two staff scanning the same valid code at the same moment, **When** both requests arrive together, **Then** exactly one is admitted using an atomic check-in update.

## S16 — Automated tests run on every push

- **Role:** Team
- **Want:** Automated tests to run on every push.
- **Why:** To notice breakage early.
- **Priority:** Should
- **Target Build:** 2–9
- **Backend/API:** Build 2 established `node:test`; Builds 2–5 expanded domain, HTTP, API, SQLite and concurrency coverage. Build 9 will add GitHub Actions CI.
- **Frontend:** Future Builds 7–9 should include their frontend behavior in the test suite. Build 6 currently relies on mock API and static-server tests.
- **Acceptance criteria:**
  - **Given** the project, **When** someone runs `npm test`, **Then** every test runs and the command fails if any test fails.
  - **Given** a push or pull request to GitHub, **When** the Build 9 workflow runs, **Then** it sets up Node 22 and runs `npm test`.
  - **Given** a failing test in the workflow, **When** CI completes, **Then** the check is reported as failed.

# Definition of Done

1. The rule works and has at least one test, including an edge case.
2. It is reachable the way a user would reach it: through the API, and through a screen where applicable.
3. The implementation uses the repository's existing plain JavaScript architecture.
4. Accessibility requirements are met where a user interface applies: labeled controls, keyboard-accessible actions and meaningful success/error feedback.
5. The AI log records anything the AI got wrong during implementation.
6. The change is merged through a pull request.
7. No `.env`, secret, credential or real payment/card data is committed.
8. Story status does not claim a future Build is complete until its rules, API and applicable frontend are implemented.
