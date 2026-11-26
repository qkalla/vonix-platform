# Security and Concurrency Audit (`SECURITY_BACKEND_CHECKLIST.md`)

Audit conducted on the Vonix mobile clients (`com.vonix.app` and `com.vonix.business`) and deployment config without modifying protected backend code or reading secrets.

---

## 1. Client Security Audit Findings

### Secrets & `.env` Exposure
- **Tracked `.env` check**: `git ls-files | grep -i "\.env"` confirmed only non-secret templates (`backend/.env.example`, `backend/.env.production.example`, `deploy/*/.env.example`, `ios*/.xcode.env`) are tracked. `.env`, `.env.*`, `.env.local`, `.env.production`, `*.pem`, `*.key`, and credential docs remain ignored in `.gitignore`.
- **Client source scan**: No server secrets, JWT signing keys, database URLs, or private API credentials appear in `app/`, `components/`, or `constants/`. Public `EXPO_PUBLIC_*` variables are restricted to public endpoints (`config.ts`).

### Storage Safety
- **Authentication tokens**: Customer access tokens (`vonix.api.accessToken`) and partner tokens (`services/partnerAuth.ts`) are stored in `expo-secure-store` (Keychain/Keystore), not plaintext `AsyncStorage`.
- **Profile & local preferences**: Non-secret UI preferences (appearance, language, notification toggles, saved places) use `AsyncStorage`. Passenger profile (`components/account/accountStorage.ts`) prefers `SecureStore` with an explicit fallback only when Keychain is unavailable.
- **Session cleanup**: Customer log out (`clearCustomerSessionAndLocalData`) deletes the access token from `SecureStore`, clears profile storage, and dispatches `resetBooking()` to clear active trip state.

### Verbose Error / PII Logging
- **Console scan**: Zero `console.log(...)` calls exist in `app/` or `components/`. Existing `console.warn`/`console.error` statements log operational failure context without printing phone numbers, OTP codes, tokens, passwords, or GPS coordinates.
- **UI error sanitization**: Fixed `app/order-tracking.tsx` where raw `err.message` was previously shown in the UI; it now renders a calm user-facing fallback message.

### Route & Deep-Link Parameter Validation
- **`app/order-tracking.tsx`**: Now validates `orderId` against `/^[a-zA-Z0-9_-]{1,128}$/` before fetching order state.
- **`app/map.tsx`**: Now validates `orderId` against `/^[a-zA-Z0-9_-]{1,128}$/` before calling `getOrderType` or subscribing to route state.
- **`app/rate.tsx`**: Validates `orderId` non-empty and clamps `stars` to integer `1..5`, redirecting safely to `/(tabs)` when invalid.
- **`app/services/food.tsx`**: Validates `retailCategory` via `isRetailCategory()` and `hub` against an explicit allowlist (`restaurants | grocery | shop | retail | market`).

### Client-Only Guards & Single-Action Locking
- `PartnerAccessGate.tsx` and route redirects (`IS_BUSINESS_APP`) are UX guards only; they must never substitute for server-side authorization.
- Every shared pressable (`components/ui/`) and critical write trigger (`Confirm`, `Place order`, `Accept`, `Decline`, `Cancel`, `Save`, `Delete`, `Rate`) uses `useLockedPress` to prevent rapid duplicate submissions.
- `ConnectionRecoveryBanner` / `useConnectionRecovery` retries only the read-only health check (`GET /health/live`) up to 5 times (~3s + up to 1s jitter) and stops; it never auto-retries write mutations.

---

## 2. Required Backend Protections (Server-Side Checklist)

These controls live in the protected `backend/` service and must be verified on the server:

### Authentication, Authorization & Row-Level Security (RLS)
- [ ] Enforce JWT / session verification on every customer, driver, merchant, and admin endpoint.
- [ ] Enforce row-level ownership (`accountId` / `partnerId` / `merchantId`) on profiles, saved places, orders, trips, reviews, wallets, and support tickets so one user cannot read or mutate another user's records by guessing an ID.
- [ ] Validate partner role and `approved` verification status server-side before allowing dispatch acceptance, menu edits, or payouts (do not rely on `PartnerAccessGate.tsx` alone).
- [ ] Add `DELETE /account` endpoint with re-authentication and cascading/anonymized cleanup rather than client-only logout.

### Input, Quantity, & Price Validation
- [ ] Validate all request bodies with strict server-side schemas (types, string lengths, coordinate bounds, positive integer quantities, allowed enum transitions).
- [ ] Compute and verify all ride fares, surge multipliers, delivery fees, service fees, discounts, tips, and order totals server-side; ignore client-submitted prices.
- [ ] Validate uploaded files (support attachments, partner verification documents, prescriptions) for MIME type, magic bytes, and size limits (max 8 MB).

### Rate Limiting & Abuse Prevention
- [ ] Rate-limit OTP send (`POST /auth/whatsapp/send-otp`), OTP verify, login, password reset, and Turnstile verification per IP, install ID, and phone number with exponential backoff / lockout.
- [ ] Rate-limit order creation, ride requests, promo code redemption, and support chat submissions.

### Webhook Signature Verification (`HMAC-SHA256`)
- [ ] Verify inbound payment, messaging, and identity webhook signatures using `HMAC-SHA256` over the raw request body.
- [ ] Use constant-time comparison (`crypto.timingSafeEqual`) after checking buffer lengths, and enforce a replay timestamp window (e.g. ≤ 5 minutes) to prevent timing and replay attacks.

### Concurrency, Atomic Locks & Idempotency
- [ ] Require `Idempotency-Key` headers on `POST /orders`, `POST /rides` confirmation, cancellation, payment capture, tipping, and rating submission so retries never create duplicate charges or orders.
- [ ] Wrap driver/courier offer claims (`accept`) and merchant order acceptance in database transactions with conditional `WHERE status = 'pending' AND assigned_driver_id IS NULL` updates or row-level locks (`SELECT ... FOR UPDATE`) so an offer can only be claimed once.
- [ ] Use atomic state-machine transitions (`matching -> driver_assigned -> en_route -> in_progress -> completed`) rejecting out-of-order or concurrent conflicting transitions with `409 Conflict`.
