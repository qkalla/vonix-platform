# Vonix Audit: Feature Gaps and Resilience

## Part 1 — Business Feature Gaps

| Persona | Feature | Present in Vonix? | In Bolt/Yandex/Wolt? | Launch Importance |
| :--- | :--- | :--- | :--- | :--- |
| **Driver** | Shift Scheduling | Missing | Yes | P1 |
| **Driver** | Earnings Breakdown | Yes (`/app/driver`) | Yes | P0 |
| **Driver** | Quests/Bonuses | Missing | Yes | P1 |
| **Driver** | Heatmaps | Missing | Yes | P1 |
| **Driver** | Navigation Integration | Partial (`OSRM`) | Yes | P0 |
| **Driver** | Document Expiry Alerts | Missing | Yes | P1 |
| **Driver** | Ratings/Appeals | Yes (`/app/rate`) | Yes | P0 |
| **Driver** | Instant Payout | Missing | Yes | P2 |
| **Vendor** | Menu Management (Modifiers/86ing) | Yes (`/services/restaurant`) | Yes | P0 |
| **Vendor** | Order Tablet Flow | Yes (`/components/RestaurantKitchenTerminal`) | Yes | P0 |
| **Vendor** | Prep-time Settings | Missing | Yes | P1 |
| **Vendor** | Promotions/Discounts | Partial (`/services/promotions`) | Yes | P1 |
| **Vendor** | Branch Hours | Partial | Yes | P1 |
| **Vendor** | Courier Handoff | Partial (`/services/restaurant`) | Yes | P0 |

## Part 2 — Current Resilience Behavior

### a) Internet lost MID-RIDE
- **Behavior**: Relies on `services/connectivity.tsx` which polls `/health/live`. If offline, `components/ConnectionRecoveryBanner.tsx` is shown.
- **Should**: The app must continue to display the last known driver location and allow the user to view the ride progress locally if cached. It should not break the UI.

### b) Internet lost MID-CHECKOUT
- **Behavior**: `components/CheckoutScreen.tsx` submits payment. If network fails, the user is likely left with an error state (checked in `services/vonixApi.ts`).
- **Should**: Payment attempts must be idempotent (`backend/src/idempotency.ts` is present). The app should queue the checkout request and retry automatically when connectivity returns.

### c) Internet lost mid ORDER-TRACKING
- **Behavior**: `app/order-tracking.tsx` uses `services/foodOrderTracking.ts` for polling. If offline, polling fails and the UI may become stale.
- **Should**: Use the `connectivity` service to pause polling and inform the user that the data is stale, not just show an error.

### d) Backend returns 500 or times out
- **Behavior**: `backend/src/server.ts` handles 500s. `services/vonixApi.ts` likely throws an error which components must catch.
- **Should**: Centralized error handling should map these to user-friendly messages, with a retry mechanism for transient errors.

### e) Token expired mid-session
- **Behavior**: `backend/src/routes/partnerAuth.ts` and `backend/src/auth.ts` throw 401. `services/partnerAuth.ts` has `handleExpiredPartnerSession`.
- **Should**: Automatically refresh token or trigger a re-login flow without losing session state.

### f) App killed and reopened DURING a ride
- **Behavior**: `services/driverActiveTripStorage.ts` saves state to `AsyncStorage`. On reopen, the app should rehydrate the ride from this storage.
- **Should**: The active ride must be restored immediately to ensure the driver does not lose the trip data or context.

### g) Null/missing fields from server
- **Behavior**: `services/driverApi.ts` has `parse*` functions. If parsing fails, it throws or causes issues.
- **Should**: Use Zod or similar schema validation (already in `backend/src/schemas.ts`) to ensure robust parsing and provide sensible defaults if fields are missing.
