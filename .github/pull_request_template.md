## Summary

<!-- What changes, and why. One or two sentences. -->

## Surfaces touched

- [ ] Vonix customer app (`app/`, `components/`, `services/`, `hooks/`, `store/`, `constants/`)
- [ ] Vonix Business app (business/driver/merchant flows, `ios-business/` config only if approved)
- [ ] Backend (`backend/src`, `backend/prisma`, `backend/test`)
- [ ] VONIX OPS (`admin-web/`)
- [ ] Agent kit / docs / CI only (no runtime change)

## Duplicate check

- [ ] I searched with `rg`/`grep` before adding every file, function, hook, route, component, or style.
- [ ] I extended the canonical owner in `SERVICE_REGISTRY.md` instead of forking it.
- [ ] No `*V2`, `*New`, `*Copy`, `*Final`, `*Temp`, `*Old`, or `utils2` files.
- [ ] New owner (if any) added to `SERVICE_REGISTRY.md`; duplicates listed in `DUPLICATES.md`.

Search terms used:

```text
<keywords>
```

## Safety

- [ ] No secret, `.env`, key, token, or credential is included.
- [ ] No change to `app.json` / `app.config.js` identity, `ios*/`, `android/`, icons, splash, or `assets/3d`.
- [ ] Clients send identifiers only; all prices, fees, discounts, totals, and permissions are server-decided.
- [ ] Every new network call has an explicit timeout and a degraded path.
- [ ] Prisma changes are additive only; no applied migration was edited; migration recorded in `DEPLOY_NOTES.md`.

## UI and i18n (if UI changed)

- [ ] Inter only; values come from `constants/tokens.ts` or OPS CSS variables.
- [ ] No card inside a card, no icons in tinted/colored boxes, no card shadows, no gradients.
- [ ] All new user-facing strings exist in `en`, `ru`, `hy`, `fr`; no raw keys.
- [ ] Loading, empty, error, offline, ready, and dark mode states covered.
- [ ] No fabricated data; missing backend data is hidden and logged in `BACKEND_NEEDS.md`.

## Verification

Commands run (paste real results, not assumptions):

```bash
npx tsc --noEmit
cd backend && npx tsc --noEmit && cd ..
node --check admin-web/app.js
```

- [ ] Root TypeScript check passes.
- [ ] Backend TypeScript check passes.
- [ ] `admin-web` syntax check passes.
- [ ] Relevant tests pass (`cd backend && npm test -- <pattern>` / Jest for app logic).
- [ ] For `admin-web/` changes: page loaded in a browser; console errors and failed requests inspected (`.opencode/skills/verify-with-browser/`).
- [ ] Screenshots attached for visual changes.

Pre-existing failures (if any, with reason):

## Deploy / rollback notes

<!-- Migrations in order, new env var names (no values), routes, behavior flags, rollback steps. "None" if not applicable. -->
