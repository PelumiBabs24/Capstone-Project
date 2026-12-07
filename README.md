# Event Ticketing Capstone

A plain JavaScript event ticketing application built in stages. Builds 1–5 implement the domain, HTTP API, persistent SQLite database and atomic booking inventory. Build 6 adds a responsive attendee frontend that uses deterministic mock data; it does not connect to the real API yet.

## What the application does

- Organizers create, add tiers to, publish and unpublish events.
- Attendees search, filter and sort published events.
- Attendees view events and ticket tiers and choose quantities.
- Mock bookings receive timed seat holds.
- Mock payments use `mock-success` or `mock-decline`.
- SQLite persists event, tier and booking records and prevents overselling.

## Technologies

- Node.js 22.13 or newer
- Plain JavaScript ES modules
- Built-in Node HTTP server
- Built-in `node:sqlite`
- Built-in `node:test`
- HTML and CSS; no frontend framework or build tool

## Requirements

- Node.js 22.13 or newer

## Installation

```bash
npm install
npm start
```

There are currently no runtime npm dependencies.

## Run the server

```bash
npm start
```

The server listens on `http://localhost:3000` by default. Set `PORT` to change it:

```bash
PORT=3001 npm start
```

Build 6 pages:

- `http://localhost:3000/` — mock event browsing
- `http://localhost:3000/event.html?id=lagos-tech-meetup` — mock event checkout
- `http://localhost:3000/docs.html` — Scalar API documentation

## Seed the SQLite database

```bash
npm run seed
```

Seeding is repeat-safe and updates the existing Lagos General tier price to 500000 kobo without resetting capacity or inventory.

## Automated tests

```bash
npm test
```

This runs the domain, HTTP, API, OpenAPI, SQLite, overselling and mock frontend API tests.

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
```

## Build progress

- **Build 1:** domain and waitlist foundation
- **Build 2:** event publishing, summaries, search and sorting
- **Build 3:** state machine and HTTP foundation
- **Build 4:** REST API, mock payments and API documentation
- **Build 5:** SQLite persistence and atomic overselling protection
- **Build 6:** mock-data responsive frontend
- **Build 7:** connect the frontend to the real API and introduce authentication
- **Build 8:** cancellation policies, booking expiry and waitlist offers
- **Build 9:** staff ticket scanning and QR validation

Build 6 intentionally keeps checkout and data in browser memory. Build 7 will replace the mock API abstraction with real API calls and secure caller identity.

## Product backlog

See [docs/user-stories.md](docs/user-stories.md) for acceptance criteria and build status.
