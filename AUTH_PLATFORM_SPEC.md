WORKING RULES
- Create a backup branch first: git checkout -b backup-before-auth && git checkout ui-redesign.
- Work sequentially. No parallel sub-agents. grep before reading; never re-read a file.
- Do not run builds, simulators or deploys. Do not push. Do not ask questions.
- Never print or log tokens, keys or phone numbers.
- For this task you MAY edit: backend auth/session code and route registration (backend/src), native iOS files needed for the widget and quick actions, app.json. Record every native change in NATIVE_CHANGES.md with exact manual steps. Record every backend change in DEPLOY_NOTES.md (migrations, env vars, order of deploy). Do not touch pricing logic, payments, logos or assets/3d.
- If something needs an Apple Developer or Firebase console setting, write it to MANUAL_STEPS.md and move on.
- Strings: all user-facing text through i18n in en, ru, hy, fr. Money in AMD.

========================================
PART A - SESSIONS, LOGOUT, DEACTIVATE, GUEST GATING, SERVER ENFORCEMENT
========================================

A0. Discovery (read-only, write AUTH_MAP.md)
Map: auth provider(s) (Firebase: Apple, phone +374, email), how the access token is stored and refreshed (services/api.ts), where Redux/AsyncStorage/SecureStore hold user data (cart, booking, active ride, history, saved places, profile, push token, live activities), every place an order, ride, moped, cargo or retail request is created, every backend route and whether it has an auth hook, and the current logout and deactivate flows.

A1. Logout must really log out
Client, in this order:
1. Increment a global session epoch. Abort all in-flight requests. Any response that arrives with an old epoch is ignored (no state updates, no navigation).
2. Call the backend to revoke this session and unregister this device's push token and Live Activity tokens.
3. Sign out of Firebase. Delete tokens from secure storage.
4. End all Live Activities. Clear the widget snapshot (App Group) and reload widget timelines.
5. Clear every user-scoped store: Redux slices (booking, active ride and order, history, saved places, profile, wallet, coins), cached orders, notification badge, support chat. Use one registry (clearUserData) so no key is forgotten. Keep only device-level settings (language, theme) and the guest cart.
6. Reset navigation to the guest Home. No back navigation into a signed-in screen.
Test: after logout, enumerate AsyncStorage and SecureStore keys; none may hold user data.

A2. Deactivate account must really deactivate
- Settings > Account > Deactivate account. Explain consequences. Require recent re-authentication (re-enter Apple, phone code or email) before the final button.
- Block with a clear message if an order or ride is active.
- Backend: mark the user disabled, revoke ALL sessions on all devices (Firebase revokeRefreshTokens and your own session or token-version table), delete push and Live Activity tokens, cancel scheduled items, keep records the law requires (orders, payments) but detach personal data per policy. If the user signed in with Apple, revoke the Apple token (Apple /auth/revoke, or Firebase revokeAccessToken if available). Apple requires in-app account deletion; keep it easy to find.
- Auth middleware rejects disabled users immediately (not only at token expiry).
- Client: on 401 or 403 "account disabled" from ANY request, run the full logout flow and show a "Your account was deactivated" screen.

A3. Auth state, single source of truth
- One hook and selector: isSignedIn, with states loading, signedOut, signedIn. Firebase anonymous users count as signedOut. While loading, protected UI shows a skeleton, never flashes content.
- The Orders tab exists ONLY when signedIn. Guests see Home and Account only. If the user is on Orders and logs out, redirect to Home. Deep links and push taps to protected routes for a guest go to the auth flow first (with returnTo).
- Account tab for guests: Log in / Sign up, language, help. No profile, wallet, favorites or saved places.

A4. Guest can browse, cannot commit
Allowed for guests: Home, browsing stores, menus, search, adding to cart, ride and parcel and cargo price estimates (if the public endpoint exists, rate limited).
Gated (every one of these calls a single guard, never ad-hoc checks): Place order (food, grocery, pharmacy, shops, beauty), Confirm ride, Confirm moped or cargo, apply promo, favorites, saved places, rating, Orders, tracking.
Guard UX: a bottom sheet titled "Log in or sign up to continue" with one line of context (for example "to order from Karas Burger"), buttons Continue with Apple, Phone, Email, and Cancel. It opens the existing auth screens with returnTo and a pendingIntent.

A5. Remember what the guest was doing
- Persist the guest cart (store, lines, options, notes, delivery address, promo text) and ride, parcel or cargo draft (pickup, drop-off, tariff, details) locally.
- pendingIntent = { type, returnTo, createdAt, nonce}. Expires after 30 minutes, single use, deleted on logout, never contains tokens or prices.
- After sign-in, restore the draft, return to the checkout or booking screen, refetch the server quote (prices may have changed), and show "Welcome back, your order is ready". NEVER auto-place: the user must tap Place order or Confirm.
- If sign-in is cancelled, return to where they were with the draft intact. If the app is killed mid sign-in, restore on next launch.
- Cart belongs to the guest key; after login it moves to the user's draft. If the draft store is closed or items are unavailable, tell the user clearly.

A6. Server-side enforcement (this is the real security)
Client checks are UX only. In backend/src:
- Default-deny: a global onRequest hook requires auth for every route under /v1 EXCEPT an explicit allowlist (health, auth endpoints, public catalog and geo read endpoints, webhooks that verify their own signature). A forgotten route must be protected by default.
- Auth hook: verify the Firebase ID token with revocation check; reject anonymous provider tokens; reject disabled users; reject tokens issued before the user's token-version or logout time.
- Ownership: every order, ride, tracking, history, address and rating route checks the resource belongs to the caller (no IDOR). Return 404 for other people's ids.
- Never trust client-set prices or discounts (fareAmd, discountAmd, totalAmd). The server recomputes from the quote or tariff. Reject mismatches.
- Order creation: idempotency key required, server dedupes double submits, per-user and per-IP rate limits, phone must be verified for phone accounts.
- SSE and WebSocket streams (fleet, order tracking) require auth and ownership.
- Review the new savedAddresses route: auth, per-user filter, zod validation, max 20 addresses, no PII in logs.
- Table-driven backend tests generated from the registered route list: every non-allowlisted route returns 401 with no token and with an anonymous token, 403 for a disabled user, 404 for another user's resource.

A7. Red-team yourself (write RED_TEAM.md with pass or fail and the test name)
No token; anonymous token; expired token; revoked token after logout; disabled user; another user's order id; tampered price; replayed idempotency key; double tap on Place order; deep link to a protected screen as a guest; logout while a request is in flight; airplane mode during sign-in; app killed during sign-in; clock skew; two devices with one account, one logs out; rapid language change during checkout.

Gates for Part A: tsc, eslint, jest, backend tests. grep: no direct call to placeFoodOrder or any order creator outside the guarded path.

========================================
PART B - LIVE ACTIVITY AND NOTIFICATION STATUS (NO STUCK, NO DELAY)
========================================
B0. First read services/liveActivity.ts and the native bridge. Write LIVE_ACTIVITY_AUDIT.md with the root causes of stuck or delayed updates before changing anything.
B1. Server is the source of truth. A Live Activity must update when the app is in the background or killed, so it needs APNs push-to-update: the client sends each activity's push token to the backend; the backend sends liveactivity pushes on every status change with event update or end, content-state, a monotonically increasing version, timestamp, stale-date and dismissal-date. Local JS polling is only a fallback.
B2. Client reconciliation (pure function, unit-tested): reconcile(serverActiveOrders, localActivities) returns start, update and end actions. Run it on launch, on foreground, on connectivity regain, and on push receipt. End orphan activities (completed, cancelled, after logout). One activity per order id. Ignore updates with an older version. Throttle updates. Handle skipped states (accepted straight to completed), cancel, driver reassigned, two simultaneous orders.
B3. The widget UI counts down with Text(timerInterval:) so the ETA moves without updates. Compact leading = status icon, trailing = ETA. Expanded = store or driver, status line, progress segments, plate for rides. Minimal = icon. Same status icons and wording as the app (resolveOrderProgressVisual). All strings localized in the user's chosen language.
B4. Push notifications for key transitions (accepted, preparing, picked up, arrived, delivered, cancelled), localized, tapping opens the right tracking screen through the auth guard. Badge cleared on logout.
B5. Write MANUAL_STEPS.md: Push Notifications capability, Live Activities in Info.plist, APNs auth key (.p8) added in Firebase and the backend env, test on a real device.
B6. Tests: reconcile logic, version ordering, idempotent end, logout ends all.

========================================
PART C - IN-APP LANGUAGE SWITCHER (LIKE YANDEX), ZERO MISSING WORDS
========================================
C1. Settings > Language screen: English, Русский, Հայերեն, Français (each in its own language), checkmark on the current one, optional "Same as device". Persist the choice. Also sync it to the user profile on the server so push, Live Activity and emails use it.
C2. Apply: after choosing, show "Restart to apply" and apply immediately by reloading the app (Updates.reloadAppAsync if expo-updates exists; otherwise remount the root with key={language} and reset module-level caches). Never leave a half-translated screen. Hunt for strings and formatters computed at module load (const labels = {...t()}, Intl formatters) and move them inside components or hooks.
C3. iOS per-app language: add CFBundleLocalizations (en, ru, hy, fr) so Vonix appears in iOS Settings > Language. Localize permission strings and quick action titles through the app.json locales mapping (InfoPlist.strings). Read the device language only for the first launch.
C4. Completeness, enforced by tests:
 - jest: every key exists in all four languages, no empty value, no value equal to its key.
 - Script scripts/check-i18n: fails on any t() key that is missing, and on literal user-facing strings in JSX text or props (placeholder, label, title, accessibilityLabel). Known leaks to fix first: "Reorder", "Apt / Suite", "Entrance", "Floor", "Show all", "Nothing in this section yet", "Free delivery unlocked", "Add X for free delivery".
 - Dev-only pseudo-locale that wraps every string in [brackets] so untranslated text is visible.
C5. Correct grammar: Russian plurals (1, 2-4, 5+), Armenian and French plurals, one shared formatItemCount and formatAmd per language, dates and numbers per locale, AMD symbol.
C6. Server-originated text: map error codes and statuses to local keys; never show raw server text. Merchant-entered names and descriptions stay as entered.

========================================
PART D - HOME SCREEN WIDGET AND QUICK ACTIONS
========================================
D1. Widget (WidgetKit, added to the existing widget extension or a new one; App Group shared with the app; NATIVE_CHANGES.md lists the Xcode steps).
 - Small: "Where to?" opens ride booking; if an order is active, shows store or ride, status and ETA instead.
 - Medium: four actions (Ride, Food, Market, Pharmacy) plus the active order row if one exists.
 - Lock screen: accessoryRectangular and accessoryCircular with ETA of the active order.
 - The app writes a small JSON snapshot to the App Group on status change and calls WidgetCenter reloadAllTimelines. Logout clears the snapshot immediately. Guests see only the quick actions, no personal data.
 - Localized, dark mode and iOS tinted mode supported.
D2. Deep links: vonix://ride, vonix://food, vonix://market, vonix://pharmacy, vonix://order/<id>. Validate ids, no open redirect, orders go through the auth guard.
D3. Quick actions (long-press or Haptic Touch on the app icon): exactly four, in this order: Ride, Restaurants, Market, Pharmacy. Use UIApplicationShortcutItems with SF Symbols (for example car.fill, fork.knife, basket.fill, cross.case.fill) and titles from the existing service names in services/language.tsx, localized via InfoPlist.strings. Handle cold start and warm start. They open browse or booking screens (allowed for guests).
D4. Tests: deep-link parser, snapshot serializer, snapshot cleared on logout.

FINAL GATES (every Part): tsc, eslint, jest, backend tests. Commit message per Part. Update PROGRESS.md, DECISIONS.md. List anything that needs my manual action in MANUAL_STEPS.md.
