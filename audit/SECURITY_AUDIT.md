# Vonix Comprehensive Security Audit

This document details findings from a read-only audit across the Vonix customer mobile app, business app, admin portal, and backend service.

---

## 1. Hardcoded Keys, Secrets, and Tokens

### Finding 1.1: Embedded Basemap API Key
- **File**: `constants/mapStyle.ts:14`
- **Severity**: Medium
- **Details**: `CARTO_API_KEY` contains a default hardcoded JWT-style key fallback (`eyJh...`).
- **Exact Fix**: Do not provide a fallback secret in source. Fallback to empty string and fail gracefully or throw if `process.env.EXPO_PUBLIC_CARTO_API_KEY` is undefined.
  ```typescript
  const CARTO_API_KEY = process.env.EXPO_PUBLIC_CARTO_API_KEY?.trim();
  if (!CARTO_API_KEY) {
    console.error("Missing EXPO_PUBLIC_CARTO_API_KEY");
  }
  ```

### Finding 1.2: Hardcoded Unit Test JWT Secret in Code
- **File**: `backend/package.json:15`
- **Severity**: Low
- **Details**: `JWT_ACCESS_SECRET=unit...` hardcoded directly into the npm test command.
- **Exact Fix**: Move test environment variables into a `.env.test` file and add it to `.gitignore`.

---

## 2. Tracked Files, Secrets, and `.gitignore` Coverage

### Finding 2.1: Committed GoogleService-Info.plist Files
- **File**: `GoogleService-Info.plist`, `firebase/GoogleService-Info.plist`, `ios/Vonix/GoogleService-Info.plist`
- **Severity**: High
- **Details**: Firebase configuration plists containing API keys (`AIza...`) and Project IDs are tracked directly in git history.
- **Exact Fix**: Remove files from git tracking and add to `.gitignore`:
  ```bash
  git rm --cached GoogleService-Info.plist firebase/GoogleService-Info.plist ios/Vonix/GoogleService-Info.plist
  ```
  Append to `.gitignore`:
  ```gitignore
  GoogleService-Info.plist
  firebase/GoogleService-Info.plist
  ios/**/GoogleService-Info.plist
  android/**/google-services.json
  ```

### Finding 2.2: Tracked Android Keystore
- **File**: `android/app/debug.keystore`
- **Severity**: Low (Debug only, but risky if replaced with release key)
- **Details**: Keystore files tracked in source control.
- **Exact Fix**: Add `*.keystore` and `*.jks` to `.gitignore`.

---

## 3. Console Logs Exposing PII or Internal URLs

### Finding 3.1: Verbose Warning/Error Logs
- **File**: `app/whatsapp-otp.tsx:99, 118`
- **Severity**: Low
- **Details**: Logs authentication flow failures. No direct phone numbers printed, but trace data might expose state.
- **Exact Fix**: Replace with a standardized client-side logger that sanitizes metadata and disables outputs in production builds (`__DEV__` guard).

---

## 4. Git History Secrets

### Finding 4.1: Historical Commits Containing Plist / Config Secrets
- **Severity**: High
- **Details**: Plist files containing Firebase API keys (`AIza...`) have been present across multiple commits.
- **Exact Fix**: Rotate the Firebase Web/API Keys in Google Cloud Console. Restrict the keys by iOS Bundle Identifier (`com.vonix.app`) and Android Package Name.

---

## 5. Client-Side Trusted Prices / Price Tampering Vulnerabilities

### Finding 5.1: Order Placement Validates Against Server Quotes
- **File**: `services/foodOrders.ts:1151`
- **Severity**: Low / Verified Safe
- **Details**: The client sends a `quoteId` obtained from `/food/orders/quote` alongside selected items, avoiding direct client price injection (`totalAmd`). The backend re-verifies prices against the quote record.
- **Exact Fix**: Ensure backend endpoint `/food/orders` enforces that prices and promotions attached to `quoteId` are immutable and have a strict expiry (e.g., 10 minutes).

### Finding 5.2: Client-side Promo Computation
- **File**: `app/checkout.tsx:144`
- **Severity**: Medium
- **Details**: Promo discounts (`appliedPromo.discountAmd`) are rendered on client. 
- **Exact Fix**: Enforce that discount application is exclusively calculated server-side during checkout quote creation, never relying on client discount math.

---

## 6. Authentication and Unauthenticated Endpoints

### Finding 6.1: Publicly Exposed Dispatch & Tracking Endpoints
- **File**: `backend/src/routes/tracking.ts`
- **Severity**: Medium
- **Details**: Ensure live order/driver tracking routes require signed/ephemeral customer tokens rather than open public access by `orderId`.
- **Exact Fix**: Attach customer JWT authentication middleware (`fastify.authenticate`) to `/tracking/:orderId`.

---

## 7. Admin Web: InnerHTML & LocalStorage Tokens

### Finding 7.1: LocalStorage Token Persistence
- **File**: `admin-web/partner.js:5, 463`, `admin-web/app.js:32`
- **Severity**: Medium
- **Details**: Administrative JWT tokens are stored in `localStorage` (`TOKEN_KEY`), leaving them exposed to Cross-Site Scripting (XSS).
- **Exact Fix**: Migrate admin session management to `HttpOnly`, `SameSite=Strict`, `Secure` cookies.

### Finding 7.2: Extensive `innerHTML` Usage Without Strict Sanitization
- **File**: `admin-web/partner.js:48, 79`, `admin-web/app.js:253, 965`
- **Severity**: High
- **Details**: Dynamic template interpolation into `innerHTML` (e.g. rendering order entries, driver data, and error messages). If order notes or driver names contain HTML/JS, it triggers stored XSS.
- **Exact Fix**: Use `textContent` for plain text, or pass HTML through a DOMPurify sanitizer prior to setting `innerHTML`.

---

## 8. Webhook Signature Handling

### Finding 8.1: Driver App Payment Signature Verification
- **File**: `backend/src/routes/driverApp.ts:480`
- **Severity**: Low / Verified Safe
- **Details**: Uses `createHmac("sha256", secret)` and `timingSafeEqual` to verify `x-vonix-signature`, avoiding timing attacks.
- **Exact Fix**: Maintain strict timing-safe comparisons across all external webhooks (e.g. Ballerine, payment processors).

---

## 9. Dependency Security and Outdated Libraries

### Finding 9.1: Fastify and Core Libraries
- **File**: `backend/package.json`
- **Severity**: Low
- **Details**: Uses modern Fastify `^5.6.1` and Prisma `^6.19.0`.
- **Exact Fix**: Run continuous dependency scanning in CI (`npm audit` or Dependabot/Snyk) to flag zero-day disclosures.
