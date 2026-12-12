# Seat Booking

100 seats, one event, many people booking at once.

**Stack:** React (Vite) · Hono on Bun, TypeScript · PostgreSQL with Drizzle ORM

## Run it

You need [Bun](https://bun.sh) 1.2+ and PostgreSQL 14+.

```sh
bun install
cp .env.example .env     # then set your Postgres password in DATABASE_URL
bun run db:migrate       # creates the database, tables and the 100 seats
bun run dev              # API on :3001, web on :5173
```

Open http://localhost:5173.

No local Postgres? `docker compose up -d` starts one that matches `.env.example`.

## Race test

```sh
bun run race-test
```

Sends 50 hold requests for the same seat at the same time. Expected output:

```
Sending 50 simultaneous hold requests for seat 42 to http://localhost:55830
  succeeded: 1
  rejected (seat taken): 49
  errors: 0
PASS: exactly 1 request succeeded
```

It picks a free seat and releases it afterwards, so it can be run repeatedly. It starts
its own API on a random port; to aim it at a running server, set
`API_URL=http://localhost:3001`.

## Tests

```sh
bun run test         # integration tests for all three rules (uses a separate seat_booking_test database)
bun run typecheck
```

## Rules Implemented

### Data model

| table        | purpose                                                                                |
| ------------ | -------------------------------------------------------------------------------------- |
| `seats`    | the 100 seats                                                                          |
| `holds`    | one row per hold attempt that won: `active` → `paid` / `expired` / `released` |
| `payments` | one row per hold that was paid for (`succeeded` or `failed`)                       |

A seat has no status column. Its state is derived from `holds`: **booked** if it has a
`paid` hold, **held** if it has an `active` hold that has not expired, otherwise **free**.
There is only one source of truth, so nothing can drift out of sync.

### 1. A seat is never held or sold to two people

A partial unique index:

```sql
CREATE UNIQUE INDEX holds_one_live_per_seat ON holds (seat_id)
WHERE status IN ('active', 'paid');
```

Creating a hold is one transaction ([services/holds.ts](server/src/services/holds.ts)):

1. Mark any expired `active` hold on this seat as `expired`.
2. `INSERT ... ON CONFLICT DO NOTHING`. No row returned means `409 seat_unavailable`.

With 50 simultaneous requests, Postgres lets one insert through; the others wait for it
to commit and then insert nothing. We never "check, then insert", which has a gap between
the two steps. Because the database enforces this, it stays true with any number of API
servers; an in-memory lock would not.

### 2. Unpaid holds free up after 5 minutes

Each hold stores `expires_at`, set using the **database** clock. Expiry is lazy:

- Reading seats ignores expired holds, so the seat shows free immediately.
- The next person to hold that seat flips the old row to `expired` in the same transaction.
- Paying an expired hold is refused.

No timers or cron jobs, so nothing is lost if the server restarts.

### 3. A payment is never processed twice

`holdId` is the idempotency key. In one transaction
([services/payments.ts](server/src/services/payments.ts)):

1. `SELECT ... FOR UPDATE` on the hold, so calls for the same hold run one at a time.
2. If a payment already exists for the hold, return it unchanged.
3. Otherwise record `succeeded` (and mark the hold `paid`) or `failed` if the hold expired.

`payments.hold_id` is also `UNIQUE`, as a database-level backstop. A repeat gets the same
HTTP status and body as the original, plus the header `Idempotent-Replayed: true`.

**Payment vs. expiry at the same instant:** both need to update the same hold row, so
Postgres orders them. Either the payment commits first and the new hold gets a 409, or
the expiry commits first and the payment fails. Never both.

## API

| method & path         | body                       | responses                                                                                 |
| --------------------- | -------------------------- | ----------------------------------------------------------------------------------------- |
| `GET /seats`        |                            | `200` all seats with `free` / `held` / `booked`                                   |
| `POST /holds`       | `{ "seatId", "name" }`   | `201` hold · `409` seat taken                                                        |
| `GET /holds/:id`    |                            | `200` hold · `404`                                                                   |
| `DELETE /holds/:id` |                            | `204` released · `409` not active                                                    |
| `POST /payments`    | `{ "holdId", "amount" }` | `200` succeeded · `409` failed or different amount · `422` wrong price · `404` |
| `GET /health`       |                            | `200` if the API can reach the database                                                 |

Invalid input returns `400`. Errors look like `{ "error": "code", "message": "..." }`.

## Migrations

Migrations are SQL files in [server/drizzle](server/drizzle), applied in order and
recorded by Drizzle so each runs once.

- `0000_init.sql` – tables, constraints, indexes
- `0001_seed_seats.sql` – inserts seats 1–100

To change the schema: edit [schema.ts](server/src/db/schema.ts), run `bun run db:generate`,
review the new SQL file, then `bun run db:migrate`.

## Project layout

```
server/
  src/
    routes/     HTTP: parse and validate input, shape responses
    services/   business rules and transactions
    db/         Drizzle schema, client, migration runner
  drizzle/      SQL migrations
  scripts/      race test
  test/         integration tests
web/
  src/pages/    SeatsPage (grid + hold), CheckoutPage (pay + send duplicate)
```

## Scaling further

The API keeps no state in memory, so you can run several instances behind a load
balancer; all coordination happens in Postgres. Beyond this exercise, I would:

- **Real payment gateway:** don't hold a database transaction open during a network call.
  Insert a `pending` payment and commit, call the gateway with `holdId` as its idempotency
  key, then record the result (with a webhook or reconciliation job for lost responses).
- **Connections:** put PgBouncer in front when instances × `DB_POOL_SIZE` gets large.
- **Reads:** cache `GET /seats` for about a second, or push changes over SSE instead of polling.
- **Abuse:** authentication, rate limiting, and a per-user hold limit.
