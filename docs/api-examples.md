# Build 4 API examples

Start the server with `npm start`. The API listens on `http://localhost:3000` by default. All write requests use `x-user-id` to identify the caller; payment uses mock tokens only.

## 1. Create an event

```bash
curl -i -X POST http://localhost:3000/api/events \
  -H 'content-type: application/json' \
  -H 'x-user-id: organizer-1' \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Yaba Hub","startsAt":"2027-06-15T17:00:00.000Z"}'
```

Copy the returned event `id` for the next request.

## 2. Add a ticket tier

```bash
curl -i -X POST http://localhost:3000/api/events/EVENT_ID/tiers \
  -H 'content-type: application/json' \
  -H 'x-user-id: organizer-1' \
  -d '{"name":"General","priceCents":2500,"capacity":20}'
```

## 3. Publish the event

```bash
curl -i -X POST http://localhost:3000/api/events/EVENT_ID/publish \
  -H 'x-user-id: organizer-1'
```

## 4. Search and retrieve events

```bash
curl -i 'http://localhost:3000/api/events?q=meetup&city=lagos&maxPriceCents=5000&onlyAvailable=true&sort=date'
```

## 5. Create a booking

```bash
curl -i -X POST http://localhost:3000/api/bookings \
  -H 'content-type: application/json' \
  -H 'x-user-id: attendee-1' \
  -d '{"tierId":"TIER_ID","quantity":2}'
```

Copy the returned booking `reference` for viewing, payment, and cancellation.

## 6. View your booking

Use the reference returned by the booking request above:

```bash
curl -i http://localhost:3000/api/bookings/BOOKING_REFERENCE \
  -H 'x-user-id: attendee-1'
```

Only the attendee who created the booking can view it. The response includes booking status and amount, plus the related event and ticket-tier details.

## 7. Pay for a booking

```bash
curl -i -X POST http://localhost:3000/api/bookings/BOOKING_REFERENCE/pay \
  -H 'content-type: application/json' \
  -H 'x-user-id: attendee-1' \
  -d '{"paymentToken":"mock-success"}'
```

Use `mock-decline` instead of `mock-success` to test a declined payment. The declined booking remains pending.

## 8. Cancel an unpaid booking

Create another booking, then cancel its reference while it is still pending:

```bash
curl -i -X POST http://localhost:3000/api/bookings/UNPAID_BOOKING_REFERENCE/cancel \
  -H 'x-user-id: attendee-1'
```