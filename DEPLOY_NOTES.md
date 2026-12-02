# DEPLOY_NOTES — Part A

## Backend changes (deploy order)
1. **Code deploy** to Render — includes:
   - `POST /auth/deactivate` — re-auth (password or OTP), blocks on active orders (409 ACTIVE_ORDERS), sets `suspendedAt`, revokes ALL refresh sessions, clears `expoPushToken`.
   - `DELETE /routes/push-token` — unregisters device push token on logout.
   - `GET /auth/me` now returns `user.isGuest`.
   - `validateAccessClaims` now returns `isGuest`; `suspendedAt` users already rejected with 403 ACCOUNT_SUSPENDED on every request.
   - **Default-deny preHandler**: every `/api/*` and `/v1/*` route requires a valid Vonix JWT except the allowlist (auth endpoints, `/v1/catalog`, `/v1/category-icons`, `/v1/search`, `/v1/navigation`, `/v1/security`, `/places`, `/geo`, `/merchants/nearby`, `/food/restaurants`, any path containing `/webhook`, `POST /routes/quote`).
   - Order creation (`POST /orders`, `POST /requests`, `POST /food/orders`) now rejects guest users (403 GUEST_NOT_ALLOWED).
   - `savedAddresses` max raised 8 → 20.
2. **No new migrations** — uses existing `suspendedAt`, `expoPushToken`, `isGuest` columns.
3. **No new env vars.**
4. **Risk note**: default-deny is enforced at the edge; if any public route was missed it will start returning 401 — monitor 401 rates after deploy. WebSocket `/api|/v1/tracking` now requires auth (intended).
