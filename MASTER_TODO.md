# Vonix Master Task State

NEXT: `agent/feat-yandex-ux-sessions-agreements` — persistent sessions + device manager, booking-sheet route preservation + shimmer, strict surge cap, OPS map fallback DONE. Promo commission-override + e-HDM OPS panel + 3-page trilingual agreement PDF remain (foundations exist; see notes).

## Branch `agent/feat-yandex-ux-sessions-agreements`
- [x] Persistent 365-day sessions: RefreshSession device columns (idempotent migration
      `20261220000000_refresh_session_device_metadata`), `/v1/auth/sessions` list/revoke,
      Redis `revoked_session` guard returning `SESSION_REVOKED`, body-token refresh.
- [x] Mobile single-flight refresh (existing) + 60s timeout + refresh-token persistence +
      device headers; only clears tokens on explicit 401/403, never on abort/offline/5xx.
- [x] Active Devices screen (shared) in Vonix + Vonix Business (dark/light, en/ru/hy/fr).
- [x] Booking sheet: GPS no longer overwrites user pickup/route on AppState resume
      (`useAutoOrigin.shouldOverwriteOnResume`); price shimmer on quote refresh;
      Uber-minimalist compact tariff card (no blue price/ETA, no card shadow, no tinted tile).
- [x] Strict surge ceiling `STRICT_SURGE_CEILING = 1.45` (fare + zone engine clamped); tests added.
- [x] OPS map: Carto Voyager fallback under TomTom + resize on tab open (no black map).
- [ ] Promo `newAccountsOnly` + partner commission-override settlement + dual-app promo UI
      (existing engine already covers atomic cap / per-user / phone+device anti-abuse / release).
- [ ] e-HDM OPS configuration panel (fiscal receipt generation already exists server-side).
- [ ] 3-page trilingual agreement PDF generator + in-app KYC signature (PDF signature helper exists).

## Known pre-existing test failures (NOT caused by this branch — verified on baseline)
- `test/fare.test.ts` "applies all six ride class rates…" and "applies real-time demand surge…"
  fail on the branch baseline without any of this branch's changes.

## Ops auth + stability fixes (agent/fix-ops-auth-stability)
- [x] OPS partner form: repaired `$("#…")` double-hash selectors that aborted render before the submit handler was registered; form now submits
- [x] OPS partner form: backend-mirrored inline validation, loading/disabled state, inline API errors, partner table refresh on success
- [x] OPS `api()`: 20 s AbortController timeout per request (no indefinite spinner)
- [x] Merchant SSE: 401/403/4xx stop reconnecting (no loop), single retry timer, backoff reset, malformed frames ignored
- [x] Merchant SSE: pauses in background, resumes on active, cleans up timers/listeners/abort on unmount
- [x] `/auth/me`: 15 s timeout; stale sessions clear cleanly instead of background 401 spam
- [x] Mobile API client: default 20 s timeout, no retry once aborted; `/addresses` payload guarded for null/NaN
- [x] Verified: OPS form flow in Chromium (0 console errors, 0 failed requests), root/backend tsc, admin-web syntax, merchantEvents/api/authState tests

## Uber UI transplant — verification (commit 88c5f6f / bb78f00 / 6629b70f)
- [x] UI commits stay inside app/ components/ constants/ (no forbidden dirs, no duplicate files)
- [x] App tsc 0 errors, backend tsc 0 errors, admin-web node --check pass
- [x] Uber layout primitives verified present (map sheet + floating buttons, compact
      VehicleOptionCard art/details/AMD, ServicesGrid 3D art, PromoCarousel, grouped checkout)
- [ ] BLOCKED: tokens.ts brand blue changed to #0057FF, conflicts with PROJECT_RULES.md
      and tokensAndUi.test.ts (#0066FF) — awaiting owner decision
- [ ] 8 foodOrders tests assert removed bundled fallback / old quote shape (test maintenance)
- [ ] Optional: Home skeleton + greeting, storefront tabs/legal sheet, Activity segments

- [x] T0 Map, duplicate scan, baseline (read-only)
  commit: 9a9fb5e4
- [x] T1 One pricing engine (Glovo-style zones) for delivery, ride, moped, cargo
  commit: 66a8dc0d
- [x] T2 Stability: background freeze, timeouts, polling, watchdog
  commit: aa9177a8
- [x] T3 Category tiles: shared CategoryRail and proper hub layout
  commit: f268bf21
- [x] T4 Promo/ad/sponsored backend engine
  commit: 31a5680c
- [x] T5 Consumer promos and working discount checkout flow
  commit: 2615fbba
- [x] T6 OPS Announcements upgrade
  commit: aafd1e72
- [x] T7 Merchant onboarding order and server enforcement
  commit: 3a123185
- [x] T8 Saved / Done hook across Vonix Business
  commit: b28e1a6e
- [x] T9 Legal info and private fields
  commit: 644e8e89
- [x] T10a OPS foundation: security, shared table, RBAC
  commit: existing
- [x] T10b OPS overview dashboard and alert center
  commit: existing
- [x] T10c OPS global search and quick actions
  commit: existing
- [x] T10d OPS live operations and maps
  commit: existing
- [x] T10e OPS zones, surge and pricing editor
  commit: existing
- [x] T10f OPS finance and payouts
  commit: existing
- [x] T10g OPS support, compliance and remote config
  commit: existing
- [x] T11 Final QA and handover
  commit: dbc2f6be
