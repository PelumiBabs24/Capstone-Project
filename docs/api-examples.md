# API examples (Build 9)

Set up `.env` with separate `AUTH_SECRET` and `TICKET_TOKEN_SECRET` values of at
least 32 bytes, then create the first organizer with the local operator prompt:

```bash
npm run provision:organizer
npm start
```

The API listens on `http://localhost:3000`. All protected requests use:

```http
Authorization: Bearer <token>
```

The token is signed, not encrypted. Never put passwords or password hashes in
it. Payment is simulated; the only supported outcomes are `mock-success` and
`mock-decline`.

## 1. Log in as the provisioned organizer

Public signup always creates an attendee, even if a client sends another role.
The first organizer is created only by the local provisioning command above.

```bash
curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"<organizer-email>","password":"<organizer-password>"}'
```

The response contains a safe user object and a signed token. Save the token in
your shell for subsequent calls:

```bash
ORGANIZER_TOKEN='paste-the-token-here'
```

Login uses the same credentials and returns a fresh token:

```bash
curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"<organizer-email>","password":"<organizer-password>"}'
```

`GET /api/auth/me` validates the bearer token and returns the current safe user:

```bash
curl -s http://localhost:3000/api/auth/me \
  -H "Authorization: Bearer $ORGANIZER_TOKEN"
```

## 2. Create an event and ticket tier

```bash
curl -s -X POST http://localhost:3000/api/events \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ORGANIZER_TOKEN" \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Yaba Hub","startsAt":"2027-06-15T17:00:00.000Z"}'
```

Copy the event `id`, then add a tier. Money is an integer number of kobo/cents:

```bash
EVENT_ID='paste-event-id'
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/tiers" \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ORGANIZER_TOKEN" \
  -d '{"name":"General","priceCents":250000,"capacity":40}'
```

## 3. Publish and list organizer events

```bash
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/publish" \
  -H "Authorization: Bearer $ORGANIZER_TOKEN"
curl -s http://localhost:3000/api/my/events \
  -H "Authorization: Bearer $ORGANIZER_TOKEN"
```

An event needs at least one tier before it can be published. To unpublish it:

```bash
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/unpublish" \
  -H "Authorization: Bearer $ORGANIZER_TOKEN"
```

Only the event owner may add tiers or change publication status.

### Authorize staff for an event

An attendee shares their account ID from signup or `GET /api/auth/me` with the
event organizer. Only the event owner may assign them. Their account keeps its
attendee role and booking access; the separate assignment adds staff access for
that event only. Staff can access only assigned events.

```bash
STAFF_USER_ID='paste-attendee-user-id-here'
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/staff" \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ORGANIZER_TOKEN" \
  -d "{\"staffUserId\":\"$STAFF_USER_ID\"}"
```

Staff use `/checkin.html` to choose an assigned event and paste a ticket code.
Camera scanning is available when the browser provides built-in QR decoding.
Displaying ticket QR codes remains pending the original `public/js/qr.js`.

## 4. Search and retrieve public events

Published event search is public. Search accepts `q`, `city`, `from`, `to`,
`maxPriceCents`, `onlyAvailable`, and `sort` (`date`, `price`, or `availability`).

```bash
curl -s 'http://localhost:3000/api/events?q=meetup&city=lagos&sort=date'
curl -s "http://localhost:3000/api/events/$EVENT_ID"
```

Draft event details are visible only to the authenticated owner.

## 5. Sign up as an attendee and create a booking

Public signup always creates an attendee, regardless of any role included in
the request. Save the returned token as `ATTENDEE_TOKEN`, then create a booking
with the tier ID returned when adding it:

```bash
curl -s -X POST http://localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"email":"<attendee-email>","password":"<attendee-password>","role":"organizer"}'

ATTENDEE_TOKEN='paste-the-token-here'
TIER_ID='paste-tier-id'
curl -s -X POST http://localhost:3000/api/bookings \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

## 6. List and view your bookings

`GET /api/bookings` returns only the authenticated attendee's own bookings:

```bash
curl -s http://localhost:3000/api/bookings \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

Use the booking `reference` to view its details:

```bash
REFERENCE='paste-booking-reference'
curl -s "http://localhost:3000/api/bookings/$REFERENCE" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

Other attendees receive `403 FORBIDDEN` for this resource.

## 7. Pay using the mock gateway

```bash
curl -s -X POST "http://localhost:3000/api/bookings/$REFERENCE/pay" \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d '{"paymentToken":"mock-success"}'
```

Use `mock-decline` to simulate a decline. The booking stays pending and can be
retried. No card number or real payment is involved.

## 8. Preview and confirm cancellation

For a paid booking, preview the policy calculation before confirming:

```bash
curl -s "http://localhost:3000/api/bookings/$REFERENCE/refund-preview" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

The response contains `refundAmountCents`, an integer amount in the smallest
currency unit. Confirm cancellation (the same route also cancels pending
unpaid bookings):

```bash
curl -s -X POST "http://localhost:3000/api/bookings/$REFERENCE/cancel" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

Paid bookings receive 100% at least seven days before the event, 50% from two
days to less than seven days, and no refund inside two days. The event must not
have started. Pending booking holds expire after ten minutes.

## 9. Join a sold-out tier waitlist

```bash
curl -s -X POST http://localhost:3000/api/waitlist \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":1}"
```

The API rejects tiers with available seats (`NOT_SOLD_OUT`) and duplicate
active entries (`ALREADY_ON_WAITLIST`). When seats become available, eligible
entries receive FIFO offers held for 15 minutes.

## 10. List and accept waitlist offers

```bash
curl -s http://localhost:3000/api/waitlist/offers \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

Accept an offer using its `id`:

```bash
OFFER_ID='paste-offer-id'
curl -s -X POST "http://localhost:3000/api/waitlist/offers/$OFFER_ID/accept" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

An expired offer returns `OFFER_EXPIRED`; expired reservations are released
and offered to the next eligible attendee.

## Errors

Errors use `{ "error": { "code": "...", "message": "..." } }`.

| Code | Status | Meaning |
|---|---:|---|
| `VALIDATION`, `BAD_REQUEST` | 400 | Invalid input or malformed JSON |
| `UNAUTHENTICATED`, `INVALID_CREDENTIALS` | 401 | Missing/invalid token or invalid login |
| `FORBIDDEN` | 403 | Wrong role or not the owner |
| `PAYMENT_DECLINED` | 402 | Mock payment declined; booking remains pending |
| `NOT_FOUND` | 404 | Resource or route does not exist |
| `EMAIL_TAKEN`, `SOLD_OUT`, `NOT_SOLD_OUT`, `ALREADY_ON_WAITLIST`, `OFFER_EXPIRED`, `BOOKING_EXPIRED`, `EVENT_STARTED`, `INVALID_STATE`, `INVALID_TRANSITION` | 409 | Duplicate email, expiry, or conflict with current state |

`AUTH_SECRET` is required when the backend starts. Keep it private and do not
commit it or a `.env` file.
