# Vonix project rules

These rules apply to the Vonix Client (`com.vonix.app`) and Vonix Business
(`com.vonix.business`) apps, including future UI, service, and release work.
Keep native app identity values, logos, 3D assets, and backend API contracts
unchanged unless their owner explicitly authorizes a change.

## Brand and locale

- Preserve the Vonix fingerprint: Electric Blue `#0066FF`, Pure White
  `#FFFFFF`, Cool Surface `#F3F6FA`, Primary Ink `#0F172A`, and Dark Surface
  `#0B0B0F`.
- Use `+374` for Armenian phone entry and format all AMD amounts with
  `tabular-nums` where supported.
- The target locale set is English (EN), Russian (RU), Armenian (HY), French
  (FR), Arabic (AR, including right-to-left layout), and Spanish (ES). Do not
  imply a locale is fully supported until its UI strings and RTL behavior have
  been verified.
- Keep account, payment, order, and availability states grounded in returned
  server data or clearly identified device-local data. Never present sample or
  fabricated values as a signed-in user's data.

## Frontend reliability and speed

- Keep image assets lightweight; prefer optimized WebP or compressed assets and
  lazy-load remote media.
- Paginate growing lists and request bounded pages (default `LIMIT 20`) rather
  than loading an unbounded history or catalog.
- Avoid N+1 API/database request patterns. Use indexed server queries and
  response/state caching when it preserves freshness and user privacy.
- Provide skeleton loading for data-driven surfaces and a branded offline state.
  Never leave a service on a blank or frozen-looking screen while loading or
  offline.
- Keep reconnect checks bounded and stop rapid retry loops immediately when
  connectivity is restored.

## Security and concurrency

- Keep secret keys and privileged credentials on the server. Never embed them
  in frontend source or client bundles.
- Enforce authentication/authorization and Row-Level Security (RLS) for
  user-owned profiles, trips, and orders.
- Validate request payloads, quantities, and prices on the server; do not trust
  client-only validation.
- Rate-limit authentication, OTP, and order-creation endpoints.
- Keep `.env` files ignored by Git; commit only non-secret examples.
- Use server-side transactions, atomic locks, or conditional updates for ride
  and order acceptance so a request can only be claimed once.
- Keep ordinary UI interactions responsive; do not substitute client-side
  polling or blocking locks for server-side concurrency controls.

## Change and release discipline

- Preserve `app.json`, `app.config.js`, native identity configuration, icon and
  splash assets, and the locked Home/Map screen layout.
- Do not alter backend API contracts as part of frontend or offline UX work.
- Run the repository TypeScript check before building. Build and install the
  Client first and Business second when a sequential dual-app release is
  requested.
- Review `SECURITY_CHECKLIST.md` and `SPEED_RULES.md` alongside this file before
  shipping.