# Workspace Agent Instructions

These instructions apply to every agent, human or automated, working in this
repository. They are permanent and override convenience. When a request
conflicts with a rule here, stop and ask the owner.

## Read before you touch code

Read these in order at the start of a session:

1. `VONIX_MASTER_SPEC.md` — product boundaries, hard rules, task protocol.
2. `MASTER_TODO.md` — current state and the next task.
3. `PROJECT_RULES.md`, `SECURITY_CHECKLIST.md`, `SPEED_RULES.md`.
4. `DESIGN_SPEC.md`, `SERVICE_REGISTRY.md`, `DEPLOY_NOTES.md`.
5. `DUPLICATES.md`, `BACKEND_NEEDS.md`, `MANUAL_STEPS.md` when relevant.

Do not re-read a file you already read in the same session. Never print or
copy secrets.

## Repository map (actual layout)

| Surface | Location | Notes |
|---|---|---|
| Vonix (customer app, `com.vonix.app`) | `app/`, `components/`, `services/`, `hooks/`, `store/`, `constants/`, `assets/` | Expo / React Native + TypeScript |
| Vonix Business (driver, courier, cargo, merchant app, `com.vonix.business`) | same tree behind `VONIX_APP_VARIANT=business`; iOS project in `ios-business/`, `app/business/`, `app/driver/`, `app/dashboard/`, `app/store/`, `app/restaurant-manager/` | One codebase, two native identities |
| Backend API | `backend/src`, `backend/prisma`, `backend/test` | Fastify + Zod + Prisma + PostgreSQL + Redis |
| VONIX OPS (admin web) | `admin-web/` (`index.html`, `app.js`, `styles.css`, `partner.*`, `support-widget.js`) | Vanilla JS, no framework, no build step |
| Infra / deploy | `render.yaml`, `deploy/`, `eas.json`, `backend/Dockerfile` | Never deploy from an agent session |

## Non-negotiable rules

### 1. Search before you write — never duplicate

- Before creating **any** file, function, component, hook, helper, route,
  table, or style: search first with `rg` (or `grep -R` when `rg` is absent)
  across the relevant app + `backend/` + `admin-web/`. Use 3–5 distinctive
  keywords and search for concepts, not just names.
- If an equivalent exists, extend it. Do not fork a second implementation.
- Never create `*V2`, `*New`, `*Copy`, `*Final`, `*Temp`, `*Old`, `utils2`,
  `*-new.*`, or "improved" parallel modules. This is a hard rejection.
- Record what you found and where the canonical implementation lives in
  `SERVICE_REGISTRY.md`. When two live implementations of the same concern
  exist, list both in `DUPLICATES.md` and route new code through the one used
  by production paths. Delete an unused duplicate only in a separate
  `chore(dedupe)` change after verifying no imports remain.
- There is exactly one of each: pricing engine, promo engine, routing/distance
  service, API client, i18n layer, design tokens, OPS table, Business save
  hook, campaign carousel.

### 2. The server owns money and permissions

- All prices, fees, discounts, promo validation, totals, ETAs, availability,
  roles, and permissions are computed and enforced by `backend/`.
- Clients send identifiers only (`quoteId`, `promoCode`, `merchantId`, item
  and option ids, address). They never send an amount, price, discount, role,
  or permission the server trusts.
- Recompute on the server at order creation and reject mismatches.
- Never display a price, rating, discount, banner, or ETA that is not backed
  by server data. Hide the element when data is missing; do not fabricate.

### 3. Secrets never enter Git

- Never commit `.env`, `.env.*` (except `*.env.example`), `*.pem`, `*.key`,
  `LOCAL_CREDENTIALS.md`, `COMPANY_DASHBOARD_CREDENTIALS.md`, tokens, service
  account JSON, or credentials of any kind.
- Never paste secrets into source, tests, fixtures, docs, commit messages, or
  logs. If a secret is already tracked, report it; do not silently rewrite
  history.
- New environment variables must be optional/fail-closed and documented in
  `DEPLOY_NOTES.md` without values.

### 4. Git discipline: never push or merge to `main`

- `main` is protected. Never `git push` to `main`, never merge into `main`,
  never force-push, rebase shared branches, or run `git reset --hard`.
- Work on a task branch (`feat/…`, `fix/…`, `chore/…`) and open a pull request.
  Pushing any branch requires explicit owner approval.
- Stage explicit paths only. Never `git add -A`, `git add .`, or stage
  `audit/`, `dist/`, `node_modules/`, build output, or local `.claude/` state.
  The only tracked `.claude/` paths are the kit definitions in
  `.claude/agents/`.
- Commit `wip(scope): …` frequently; make the final commit only after every
  gate passes.

### 5. Prisma migrations are additive only

- Additive changes only: new tables, new nullable columns, new columns with
  defaults, new indexes. Never drop/rename columns or tables, tighten
  nullability, or change types destructively.
- Never edit an applied migration. Never run `migrate dev`, `migrate reset`,
  `db push`, or any migration against a real database from an agent session.
- Record every migration in `DEPLOY_NOTES.md` in apply order.
- Schema changes must keep old code working, so migration and deploy can
  happen in either order.

### 6. Every network call has a timeout

- Wrap every `fetch`, HTTP client, WebSocket handshake, and third-party SDK
  call in an `AbortController` (or equivalent) with an explicit timeout.
- Default 15 s; 4 s for background/resume work. Retry only idempotent GETs,
  with exponential backoff and jitter, max 3 attempts.
- Location, routing, geocoding, payments, OTP, AI, and storage calls always
  have their own timeout and a degraded path. No unbounded awaits.

### 7. Design system is fixed

- **Inter only.** Load from `@expo-google-fonts/inter`; use `FontFamilies` in
  `constants/tokens.ts`. No other typeface.
- **Tokens only.** Use `constants/tokens.ts` (`LightPalette`,
  `DarkPalette`, `BrandTokens`, spacing, radius). No hard-coded hex, spacing,
  or radius in new UI. OPS uses its CSS variables in `admin-web/styles.css`.
- **No card inside a card.** Use dividers, whitespace, or flat rows.
- **No icons inside tinted or colored boxes/tiles.** Icons sit bare or on
  neutral surfaces.
- No shadows/gradients/glow on cards; no emoji in product UI.
- Preserve brand colors, logo files, `assets/3d` models, and the locked
  Home/Map layout.
- Every data-driven screen implements loading (skeleton), empty, error,
  offline, ready, and dark mode.

### 8. Full i18n for `en`, `ru`, `hy`, `fr`

- All user-facing text goes through the shared i18n layer
  (`services/language.tsx`, `components/ui/i18n.ts`). Do not hard-code English
  strings in screens or OPS UI copy that the apps render.
- Add keys for **all four locales**: `en`, `ru`, `hy`, `fr`. Never ship a key
  that exists only in English, and never render a raw key.
- Armenian and Russian are longer than English: layouts must wrap, not clip.
- Numbers, currency (AMD), dates, and phone input (`+374`) are localized.
  Do not claim a locale is supported until it is complete.

### 9. Verify before you commit

Run all three gates from the repository root and report real output:

```bash
npx tsc --noEmit
cd backend && npx tsc --noEmit && cd ..
node --check admin-web/app.js
```

- Run backend tests for money/state changes
  (`cd backend && npm test -- <pattern>`) and app tests for changed logic.
- Report pre-existing failures honestly; never hide or "fix" them by weakening
  tests. Do not commit while a gate you touched is red.
- `admin-web` has no build step: `node --check` plus a real browser check
  (console + network) is the gate.

### 10. Locked app identity and native configuration

Treat the Vonix Client app (`com.vonix.app`) and Vonix Business app
(`com.vonix.business`) identity/configuration as read-only. Do not edit,
regenerate, overwrite, or delete:

- `app.json` or `app.config.js` identity values, including app names, bundle
  identifiers, package IDs, icons, and splash screens
- Native identity configuration or assets under `ios/`, `ios-business/`, and
  `android/`
- Icon and splash image assets used by either app

Before running any build, prebuild, sync, or generation command, confirm that
it will not change these locked values or files. Do not run commands such as
Expo prebuild when they may rewrite the native projects. If a requested
feature would require changing a locked item, stop and ask for explicit
direction rather than making the change.

### 11. Optional native module safety (mobile)

Never use top-level static `import * as X from "expo-*"` for optional native
Expo modules in the mobile app — a missing native binding crashes the JS bundle
on dev clients built before the module was added. Always probe at runtime via
`requireOptionalNativeModule` from `expo-modules-core` and no-op when absent.
Reference implementations: `services/navigationVoice.ts` (expo-speech),
`services/haptics.ts` (expo-haptics). Core-required modules (secure-store,
location, file-system, constants) may keep static imports.

### 12. Surgical changes only

- Do not rewrite working screens, navigation, themes, or API contracts.
- Do not alter backend API contracts as part of frontend work.
- Keep the diff scoped to the task. No drive-by refactors, reformatting, or
  dependency upgrades unless the task is exactly that.
- Sequential work only: no parallel sub-agents mutating this repository.

## Agent kit

- Subagent definitions: `.claude/agents/` (never add a paid `model:` pin).
- Shared skills: `.opencode/skills/no-duplicate-code/`,
  `.opencode/skills/verify-with-browser/`.
- CI and review: `.github/workflows/ci.yml`, `.github/CODEOWNERS`,
  `.github/pull_request_template.md`.
