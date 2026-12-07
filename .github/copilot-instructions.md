# Vonix Copilot Instructions

These rules apply to the Vonix Customer app and Vonix Business app.

## Design system

- Use Inter only and follow `DESIGN_SPEC.md`.
- Do not nest cards, put icons in tinted or colored squares, or add drop
  shadows to cards.
- Preserve the existing `BrandTokens`, logo artwork, and `assets/3d` models.
- Use `constants/tokens.ts` for visual values and the shared components in
  `components/ui/kit.tsx`: `ScreenState`, `AppScreen`, `Section`, `InfoRow`,
  `PlateBadge`, and `OfflineNotice`.
- Before designing or upgrading a screen, consult the connected 21st MCP for
  visual references. Treat references as inspiration only; implement with
  native React Native and Expo, never copied web HTML or Framer Motion code.

## Screen states and data integrity

- Every data-driven screen must cover loading (skeleton), empty, error,
  offline, ready, and dark-mode states. Reuse `ScreenState` and
  `OfflineNotice`.
- Render only real data. Do not display placeholder items such as
  “Signature Dish”, “Classic Choice”, “Fresh Salad”, or “Demo item”, zero
  ratings, or raw locale keys such as `en`, `ru`, `hy`, or `fr`.
- If required backend data is missing, record the gap in `BACKEND_NEEDS.md`
  and hide the affected UI cleanly. Do not fabricate values or change API
  contracts to fill visual gaps.

## Security and project boundaries

- Follow `PROTECTED_FILES.md`, `SECURITY_CHECKLIST.md`, and `SPEED_RULES.md`.
- Keep backend/API contracts, protected services, auth behavior, app identity,
  native configuration, logos, and 3D assets unchanged unless explicitly
  authorized.
- Never read or expose secrets, credentials, or `.env` values.

## Git and build safety

- Never run `git add -A` or `git add .`; stage only explicitly reviewed files.
- Never stage `audit/`, `ios/build-vonix/`, `ios-business/build-business/`, or
  `.vscode/mcp.json`.
- Never push without explicit approval.
- Run `npx tsc --noEmit` after each completed flow. Commit only the specific,
  verified flow after its tests and typecheck pass.
