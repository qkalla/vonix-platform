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

## Process rules

- Sequential work only — no parallel sub-agents.
- Never run builds. Never `git push`. Never `git add -A` / `git add .` —
  stage specific files only; never touch `audit/` or `ios*/build*/`.
- Run `npx tsc --noEmit` and commit after each pass; update `PROGRESS.md`.
