# Event Ticketing Capstone

A JavaScript event ticketing application built in stages. Builds 1–5 implement the domain, HTTP API, persistent SQLite database and atomic booking inventory. Build 6's static frontend remains available as a mock-data exercise; the existing React frontend uses the authenticated, persistent API and now supports Build 8 booking lifecycle features.

## What the application does

- Organizers create, add tiers to, publish and unpublish events.
- Attendees search, filter and sort published events.
- Attendees view events and ticket tiers and choose quantities.
- Mock bookings receive timed seat holds.
- Mock payments use `mock-success` or `mock-decline`.
- Attendees can cancel paid bookings for policy-based refunds, with the amount previewed before confirmation.
- Sold-out ticket tiers support FIFO waitlists and reserved, time-limited offers.
- Unpaid bookings expire after a 10-minute hold; waitlist offers last 15 minutes.
- SQLite persists event, tier and booking records and prevents overselling.
- Users sign up and log in with scrypt-hashed passwords and expiring HS256 bearer tokens. Public signup always creates attendee accounts and ignores client-supplied roles.
- An operator provisions the first organizer locally; event owners authorize attendee accounts as staff for specific events.
- Server-enforced roles, ownership and event assignments protect organizer features, attendee bookings and staff check-in.
- Paid bookings receive private HMAC-signed ticket codes for single-use check-in. QR rendering is pending the original vendored encoder file.

## Technologies

- Node.js 22.13 or newer
- Plain JavaScript ES modules
- Built-in Node HTTP server
- Built-in `node:sqlite`
- Built-in `node:test`
- Existing Build 6 HTML, CSS and JavaScript frontend
- React 19 frontend in `event-ui/`, built with Vite

## Requirements

- Node.js 22.13 or newer

## Installation

```bash
npm install
```

The backend has no runtime npm dependencies. Install the separate frontend
dependencies with `cd event-ui && npm install` when they are not already present.

## Configure and run the server

```bash
cp .env.example .env
```

Generate two different random values, each at least 32 bytes, with this command
(run it twice):

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Put the values in `AUTH_SECRET` and `TICKET_TOKEN_SECRET` in your local `.env`.
Keep `.env` private and out of Git. `.env.example` contains placeholders only.
The server listens on `http://localhost:3000`; set `PORT` in `.env` to change it.

Create the first organizer with the local operator command. It prompts for an
email and a password that is not echoed or accepted as a command-line value.
It refuses to create another initial organizer once one exists:

```bash
npm run provision:organizer
npm start
```

The root start script remains `node --env-file=.env src/server.js`.

Build 6 mock-data pages (served directly by Node):

- `http://localhost:3000/` — mock event browsing
- `http://localhost:3000/event.html?id=lagos-tech-meetup` — mock event checkout
- `http://localhost:3000/docs.html` — local API reference

## Connected React app

Start the backend in one terminal:

```bash
npm start
```

Start the React development server in another:

```bash
cd event-ui
npm run dev
```

Open the Vite URL (normally `http://localhost:5173`). Vite proxies `/api`
requests to the backend on port 3000. The React app includes public event
discovery and details, login/signup, attendee tickets with refund previews and
waitlist offers, and the organizer dashboard. It uses real SQLite-backed API
data; the old Node-served Build 6 pages continue to use mock data. The Node
server does not serve the React production build.

An attendee can share their account ID with an event organizer, who can
authorize the account for an event through the staff assignment API. The
account keeps its attendee role and its normal booking access; the assignment
adds staff access only for that event. Removing an assignment blocks check-in.

## Seed the SQLite database

```bash
npm run seed
```

Seeding is repeat-safe and updates the existing Lagos General tier price to 500000 kobo without resetting capacity or inventory.

## Automated tests

```bash
npm test
```

This runs the domain, HTTP, authentication, API, OpenAPI, SQLite, ticket,
check-in, rate-limit, overselling, refund-policy, waitlist, maintenance, and
mock frontend API tests.

## Overselling demonstration

```bash
npm run oversell
```

The demonstration uses an isolated SQLite database and 50 concurrent booking requests against one remaining seat.

Other scripts:

```bash
npm run demo
npm run benchmark
```

## API documentation

- HTTP page: `http://localhost:3000/docs.html`
- OpenAPI JSON: `http://localhost:3000/openapi.json`
- Curl examples: [docs/api-examples.md](docs/api-examples.md)

## Project structure

```text
public/
  index.html
  event.html
  docs.html
  css/styles.css
  js/ui.js
  js/mockData.js
  js/api.js
  js/pages/home.js
  js/pages/event.js
src/
  domain/
  http/
  repositories/
  services/
  db/
  lib/
  server.js
test/
scripts/
docs/
data/
event-ui/    Build 7 React app and Vite development proxy
```

## Build progress

- **Build 1:** domain and waitlist foundation
- **Build 2:** event publishing, summaries, search and sorting
- **Build 3:** state machine and HTTP foundation
- **Build 4:** REST API, mock payments and API documentation
- **Build 5:** SQLite persistence and atomic overselling protection
- **Build 6:** mock-data responsive frontend
- **Build 7:** React frontend connected to the real API, authentication and authorization
- **Build 8:** policy-based refunds, paid cancellation, persistent FIFO waitlist offers, booking expiry and maintenance
- **Build 9:** staff ticket scanning and QR validation

Build 6 intentionally keeps checkout and data in browser memory. The React app
uses the real API and secure bearer-token identity; it runs separately from the
legacy static frontend.

## Project Contributors

**Capstone Project – Group 31**

1. Victor Itopa Emmanuel
2. Samuel Emmanuel
3. Blessed Victor
4. Babashola Oluwapelumi Kolade
5. Olanipekun Noah
6. Chukwudi Okwara Kalu
7. Adedayo Rhoda Gbemisola

## Product backlog

See [docs/user-stories.md](docs/user-stories.md) for acceptance criteria and build status.
