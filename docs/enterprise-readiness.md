# Vonix Enterprise Readiness

This specification records the required client, identity, telemetry, dispatch,
and settlement behavior for Vonix's passenger and partner applications.

## Identity and authorization

- Entity identifiers use strict prefixes: `usr_`, `drv_`, `mrt_`, and `ord_`.
- API routing accepts UUID v4 and v7 values only; database-generated IDs default
  to UUID v4.
- Access tokens identify a `usr_` account, carry its current role claims, and
  are bound to an active refresh-session ID.
- A successful sign-in revokes that account's other sessions. Revoked sessions
  cannot refresh tokens or continue using their existing access tokens.
- OTP verification issues or updates identity only for the matching account;
  role authorization remains server-side.

## Live telemetry and dispatch

- Driver GPS updates are streamed over the authenticated tracking WebSocket.
- During temporary network loss, the client retains a bounded in-memory queue
  of up to 100 GPS fixes and reconnects with exponential backoff from 500 ms to
  15 seconds. Queued fixes older than 25 seconds are discarded rather than
  replayed.
- Redis geospatial indexing and publish/subscribe carry live coordinates and
  nearby-driver searches. PostgreSQL stores a durable driver-location snapshot
  at most once every 3 seconds when fixes arrive more frequently, and remains
  the source of durable order and ledger state.
- The server rejects mocked or stale location fixes and implausible vehicle
  velocities. Pickup-arrival transitions require a trusted fix within the
  50-meter pickup geofence.

## Fare, cancellation, and settlement

- Standard provider payouts are 90% of the settled fare; Vonix retains a fixed
  10% commission. Receipts and ledger rows retain the provider account mapping.
- Ride cancellation is free before pickup arrival and during the first minute
  after arrival. A later client cancellation records a pending 200 AMD balance
  on the client's account and allocates 100 AMD to the assigned driver and
  100 AMD to the Vonix platform ledger.
- The next booked trip includes outstanding cancellation balances at checkout.
  The balance is represented in the order and ledger records so collection and
  payout reconciliation remain auditable.
- Daily settlement summaries group ledger gross, commission, payout, and entry
  counts by account and settlement party using Asia/Yerevan calendar days.
  Aggregation is idempotent and can catch up after downtime.

## Payment integration boundary

The ledger and checkout amounts define what is due and how it is allocated.
Actual card or wallet collection requires a configured payment provider; the
ledger must not represent a pending balance as collected cash.
