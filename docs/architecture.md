# Build 3 Architecture

## Application layers

```mermaid
flowchart TD
  Browser --> Routes
  Routes --> Services
  Services --> DomainRules
  Services --> Repositories
  Repositories --> Database
```

- **Routes/HTTP** may translate HTTP requests and responses and call services; they may not contain business rules or access storage directly.
- **Services** may coordinate domain rules and repositories; they may not depend on HTTP details or presentation code.
- **Domain rules** may validate and transform domain data; they may not perform HTTP, file or database I/O.
- **Repositories/data** may read and write persistence; they may not call routes or contain user-facing request handling.

## Data model

```mermaid
erDiagram
  USERS ||--o{ EVENTS : organizes
  EVENTS ||--o{ TICKET_TIERS : offers
  USERS ||--o{ BOOKINGS : makes
  TICKET_TIERS ||--o{ BOOKINGS : reserves
  USERS {
    string id PK
    string name
    string email
  }
  EVENTS {
    string id PK
    string organizer_id FK
    string title
    string city
    datetime starts_at
    string status
  }
  TICKET_TIERS {
    string id PK
    string event_id FK
    string name
    integer price_cents
    integer capacity
    integer sold
  }
  BOOKINGS {
    string id PK
    string user_id FK
    string tier_id FK
    integer quantity
    integer amount_cents
    string status
  }
```

Prices and booking amounts are integer minor currency units, never decimal currency values.

## Booking life cycle

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> paid
  pending --> cancelled
  paid --> checked_in
  paid --> refunded
  paid --> cancelled
  cancelled --> [*]
  refunded --> [*]
  checked_in --> [*]
```
