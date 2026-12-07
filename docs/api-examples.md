# API examples (Build 7)

Start the backend with `AUTH_SECRET` set to at least 32 bytes:

```bash
AUTH_SECRET='replace-with-a-private-32-byte-or-longer-value' npm start
```

The API listens on `http://localhost:3000`. All protected requests use:

```http
Authorization: Bearer <token>
```

The token is signed, not encrypted. Never put passwords or password hashes in
it. Payment is simulated; the only supported outcomes are `mock-success` and
`mock-decline`.

## 1. Sign up as an organizer

The default role is `attendee`. Select `organizer` explicitly to manage events.

```bash
curl -s -X POST http://localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"email":"organizer@example.com","password":"correct-horse-battery","role":"organizer"}'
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
  -d '{"email":"organizer@example.com","password":"correct-horse-battery"}'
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

## 4. Search and retrieve public events

Published event search is public. Search accepts `q`, `city`, `from`, `to`,
`maxPriceCents`, `onlyAvailable`, and `sort` (`date`, `price`, or `availability`).

```bash
curl -s 'http://localhost:3000/api/events?q=meetup&city=lagos&sort=date'
curl -s "http://localhost:3000/api/events/$EVENT_ID"
```

Draft event details are visible only to the authenticated owner.

## 5. Sign up as an attendee and create a booking

```bash
curl -s -X POST http://localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"email":"attendee@example.com","password":"correct-horse-battery","role":"attendee"}'
```

Save the returned token as `ATTENDEE_TOKEN`, then create a booking with the tier
id returned when adding the tier:

```bash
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

## 8. Cancel a pending booking

```bash
curl -s -X POST "http://localhost:3000/api/bookings/$REFERENCE/cancel" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

Only an attendee's own pending booking can be cancelled in this build. Refunds
for paid bookings are a Build 8 feature.

## Errors

Errors use `{ "error": { "code": "...", "message": "..." } }`.

| Code | Status | Meaning |
|---|---:|---|
| `VALIDATION`, `BAD_REQUEST` | 400 | Invalid input or malformed JSON |
| `UNAUTHENTICATED`, `INVALID_CREDENTIALS` | 401 | Missing/invalid token or invalid login |
| `FORBIDDEN` | 403 | Wrong role or not the owner |
| `PAYMENT_DECLINED` | 402 | Mock payment declined; booking remains pending |
| `NOT_FOUND` | 404 | Resource or route does not exist |
| `EMAIL_TAKEN`, `SOLD_OUT`, `INVALID_STATE`, `INVALID_TRANSITION` | 409 | Duplicate email or conflict with current state |

`AUTH_SECRET` is required when the backend starts. Keep it private and do not
commit it or a `.env` file.
