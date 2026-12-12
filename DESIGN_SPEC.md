# DESIGN_SPEC — Vonix UI rules (authoritative)

These rules override any generic "Bolt/Uber-style" styling guidance. When a
reference (e.g. 21st.dev) suggests something that conflicts, this file wins.

## Typography

- **Inter only.** Global font family is Inter (`Inter_400Regular`,
  `Inter_500Medium`, `Inter_600SemiBold`, `Inter_700Bold` via
  `@expo-google-fonts/inter`, loaded in `app/_layout.tsx`, names in
  `constants/tokens.ts` `FontFamilies`). No other typeface.
- Keep clean spacing and radius tokens from `constants/tokens.ts`.

## Hard visual rules

- **No card inside a card.** Never nest a rounded/surfaced container inside
  another one; use dividers, whitespace, or flat rows instead.
- **No icons inside tinted/colored squares.** Icons sit bare on the
  background or inside neutral surfaces — never a colored tile behind them.
- **No shadows on cards.** Cards are flat: border + surface color only.
  `createFloatingShadow` is not for cards.
- **Keep existing brand colors** (`BrandTokens`, `LightPalette`,
  `DarkPalette`), the logo, and all 3D models untouched.

## Implementation rules

- 21st MCP is **visual reference only**. Write native React Native using
  `constants/tokens.ts` and the shared kit in `components/ui` (`kit.tsx`,
  `primitives.tsx`, `buttons.tsx`, `inputs.tsx`, `overlays.tsx`).
- Zero hard-coded hex values in new UI code — always go through tokens.
- Every screen implements loading, empty, error, offline, and dark-mode
  states. Backend gaps go in `BACKEND_NEEDS.md` and the element stays hidden.
- Do not modify cart/payment/order logic, API contracts, or protected
  `services/` files for frontend work.

## Locales

- The shipped locale set is `en`, `ru`, `hy`, `fr`
  (`services/language.tsx`). Every user-visible string needs all four.
- OPS copy rendered inside the apps follows the same keys; do not ship a
  key that only has English.
- Never render a raw locale key or a bare locale code as a label.
- Armenian and Russian strings are longer: allow wrapping, never clip.

## Surfaces

- **Vonix / Vonix Business** (`app/`, `components/`): React Native with
  `constants/tokens.ts` + `components/ui/*`. Inter only.
- **VONIX OPS** (`admin-web/`): vanilla HTML/CSS/JS with Inter from
  `admin-web/fonts/` and the CSS variables in `admin-web/styles.css`. Same
  rules apply: no card-inside-card, no tinted icon tiles, no card shadows.
  Reuse existing classes/components in `app.js`; do not add a parallel style
  system.
- **Backend** (`backend/`): no UI, but any HTML/email/notification template
  must follow the same brand tokens and locale set.

## Process rules

- Search before creating any component, token, or style (`rg` first); extend
  the existing kit. Never create `*V2`, `*New`, `*Copy`, or `*Final` files.
- Sequential work only — no parallel sub-agents.
- Never run builds. Never `git push`. Never `git add -A` / `git add .` —
  stage specific files only; never touch `audit/` or `ios*/build*/`.
- Gate before commit: `npx tsc --noEmit` (root and `backend/`) and
  `node --check admin-web/app.js`; for OPS changes also inspect the browser
  console and network (see `.opencode/skills/verify-with-browser/`).
- Run `npx tsc --noEmit` and commit after each pass; update `PROGRESS.md`.
