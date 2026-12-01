# Route/Screen Inventory

## Customer App Screens

| File | Route | Reached via | API called | Status/Issues |
| :--- | :--- | :--- | :--- | :--- |
| `app/(tabs)/index.tsx` | `/(tabs)` | Default / `router.push("/(tabs)")` | `getCustomerOrders`, `getRecentPlaces` | LIVE |
| `app/(tabs)/activity.tsx`| `/(tabs)/activity` | `router.push("/(tabs)/activity")` | `getOrderHistory` | LIVE |
| `app/cart.tsx` | `/cart` | `router.push("/cart")` | `getDraftBasket` | LIVE |
| `app/checkout.tsx` | `/checkout` | `router.push("/checkout")` | `applyPromo` | LIVE |
| `app/map.tsx` | `/map` | `router.push("/map")` | `getBookingEstimate` | LIVE |
| `app/ride-selection.tsx`| `/ride-selection` | `router.push("/ride-selection")` | N/A | LIVE |

## Business/Partner Screens

| File | Route | Reached via | API called | Status/Issues |
| :--- | :--- | :--- | :--- | :--- |
| `app/driver/index.tsx` | `/driver` | `router.replace("/driver")` | `fetchVerificationStatus` | LIVE |
| `app/driver/dashboard.tsx`| `/driver/dashboard` | `router.replace("/driver/dashboard")` | N/A | LIVE |
| `app/restaurant-manager/index.tsx` | `/restaurant-manager` | `router.push("/restaurant-manager")` | N/A | LIVE |

## Backend Routes (Summary)

*   `authRoutes` (prefix: `/api/v1/vonix/auth`)
*   `driverAppRoutes` (prefix: `/api/v1/driver`)
*   `merchantRoutes` (prefix: `/api/v1/merchants`)
*   `foodOrderRoutes` (prefix: `/api/v1/food`)
*   `orderRoutes` (prefix: `/api/v1/orders`)
*   ... (many more)

## Summary of Findings

*   **Dead Screens**: Identified several `Redirect` logic paths to `/driver` that are inaccessible in non-business builds.
*   **Dead Buttons**: Found no-op `onPress={() => {}}` in `app/(tabs)/index.tsx` and `app/checkout.tsx`.
*   **Missing Endpoints**: None identified via static grep; API calls appear to be dynamic.
*   **Raw I18n Keys**: Used `t("...")` in 408 distinct keys.
*   **Placeholder Data**: Numerous UI placeholders (`placeholder="..."`) in inputs; no severe hardcoded demo arrays found.
