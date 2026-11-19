# Vonix Dispatch & Real-Time Architecture Spec

This document specifies the production dispatch engine, spatial indexing, and
concurrency guarantees for ride, food, cargo, and moped order assignment.

## 1. Order Lifecycle

```
POST /v1/requests (or /food/orders, merchant checkout)
  -> Order(status=REQUESTED, driverProfileId=null)
  -> publishDriverOrderCreated(orderId)  // Redis pub/sub wake-up
  -> DRIVER_DISPATCH_CHANNEL notifies every connected driver socket
  -> each driver socket runs poll() -> getOffers(driver)
  -> eligible driver receives `offer.created` (push) within ~1.5s
  -> driver accepts via POST /v1/driver/requests/:id/accept
     (idempotency-key required) or lets the 30s offer expire
```

## 2. Offer Eligibility (fail-closed)

A driver receives an offer only when ALL hold:

- `isOnline === true`, `isVerified === true`
- `cashDebtAmd < DRIVER_CASH_DEBT_LIMIT_AMD`
- `dispatchBlockedUntil` is null or in the past
- `latitude`/`longitude` present
- `canDriverServeOrder(qualification, order)` — role + vehicle + tier match
- order is `REQUESTED`, `isOnHold=false`, unassigned, not previously rejected
- pickup within the 5 km search box of the driver's position
- driver is present in the geo index within 5 km of their own last fix

## 3. Winner Selection & Race Conditions

Offers are single-winner per order (Yandex-style nearest-first cascade):

- `claimDispatchOfferTarget(orderId, driverId)` is an atomic Redis `EVAL`
  (`SET NX`-equivalent via Lua): only one driver can hold the target key.
- The target key TTL is `DISPATCH_OFFER_TTL_SECONDS = 30`; attempted drivers
  are recorded in `dispatch:attempted:{orderId}` so the same driver is not
  re-offered the same order.
- `acquireOrderOfferLock` + `releaseOrderOfferLock` guard accept/reject
  mutations; acceptance additionally re-checks order status inside a
  transaction (`updateMany` with status predicate — optimistic concurrency).
- `POST /requests/:id/accept` requires an `Idempotency-Key` header, so
  double-taps and retries cannot double-assign.
- Admin reassignment locks the order row `FOR UPDATE` before mutating.

## 4. Spatial Indexing

Driver positions are indexed in Redis GEO (`drivers:locations`), which is a
geohash-based hierarchical grid index — functionally equivalent to H3/Google
S2 cell partitioning for radius queries at city scale:

- `GEOSEARCH drivers:locations FROMLONLAT ... BYRADIUS ... ASC WITHDIST`
  returns drivers sorted by true distance.
- Writes happen on every accepted location ping via
  `publishDriverLocationUpdate` (geoadd + pub/sub in one pipeline).
- `driverRecoveryScheduler` removes offline/stale entries (`zrem`) so the
  index never serves dead sessions.

Search radii cascade with order age: `dispatchRadiusForElapsedMs` grows
1 km per 8 s up to `DISPATCH_MAX_PROXIMITY_METERS = 5_000`.

## 5. Stale Driver Exclusion (3-minute rule)

Winner candidacy requires `locationRecordedAt >= now - 3 minutes`. Drivers
whose app was backgrounded/killed stop emitting telemetry, their
`locationRecordedAt` ages out, and they can no longer win dispatch targets —
preventing offers from being stranded on unreachable devices. Verified in
`driverApp.ts` `getOffers` winner query.

## 6. Real-Time Transport

- Driver events: authenticated WebSocket `/v1/driver/events` with JWT
  handshake, 1.5 s offer poll, 5 s heartbeat, auto-reconnect client-side,
  Redis pub/sub wake-up on `DRIVER_DISPATCH_CHANNEL` for sub-second latency.
- Order tracking: `/v1/tracking` socket channel per order for client
  Live Activity / map updates.

## 7. Financial Security

- All wallet/settlement/statement endpoints require `requireDriver`
  (JWT + role + fresh role claims) and scope every query by
  `driverProfileId`/`customerId` from the token — never from client input.
- Cash settlement webhooks require `x-vonix-signature` HMAC-SHA256 over the
  exact body and fail closed (503) when no provider secret is configured.
- Order creation runs inside `createOrderWithPendingCancellationFees`
  transaction with `lockCustomerFeeBalance` row lock — concurrent checkouts
  cannot double-spend coins or race welcome-discount quotas.
- All transactional inputs validated with strict Zod schemas
  (`.strict()` — unknown keys rejected).

## 8. Development Simulation

`VONIX_ORDER_SIMULATION_ENABLED` (development only): when no real online
driver can serve an order, a spec-matched demo driver is auto-provisioned
(`demo.ride.sim` / `demo.cargo.sim` / `demo.car.sim` / `demo.moped.sim`)
and the full lifecycle runs over real sockets. When a real driver is online,
simulation yields immediately.
