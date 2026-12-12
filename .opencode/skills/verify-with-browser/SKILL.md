---
name: verify-with-browser
description: Verify admin-web changes for real. Use after any change under admin-web/ or any backend route the OPS portal calls. Requires Context7 for library docs before writing code, and the Playwright MCP to load the page, read console errors, inspect failed network requests, and look at a screenshot.
---

# Verify with browser

`node --check` proves syntax, not correctness. Any `admin-web/` change ships
only after a real browser load of the affected screen.

## 1. Library docs first (Context7)

Before writing code that uses a library, SDK, or API you have not already used
in this repo, get current docs:

1. `tools.context7["resolve-library-id"]` with the library name and version
   from `package.json` / the lockfile.
2. `tools.context7["query-docs"]` with that library ID and the specific API.

Do this for framework, charting, map, upload, auth, or SDK work. Skip it only
for edits that reuse APIs already present in the file you are editing. If
Context7 has no match, say so and cite the official docs instead.

## 2. Start the app under test

- OPS is served by the backend from `admin-web/` at `/admin`
  (`backend/src/routes/adminPortal.ts`). Confirm the actual dev port from
  `backend/src/config.ts` / `.env`; the documented default is 4000.
- Start only a local dev process. Never deploy, never run migrations, never
  point at production data.
- If you cannot start a server, ask the owner for a URL instead of inventing
  one.

## 3. Drive Playwright MCP

1. `tools.playwright.browser_navigate` → `http://localhost:<port>/admin`.
2. `tools.playwright.browser_console_messages` — read **all** messages.
   Errors and CSP violations fail the check.
3. `tools.playwright.browser_network_requests` — look for 4xx/5xx, aborted
   requests, missing static assets, duplicate fetches.
4. `tools.playwright.browser_network_request` with the request number for the
   full status, headers, and body of anything suspicious.
5. `tools.playwright.browser_snapshot` to confirm the affected panel actually
   rendered (a passing console is not proof).
6. `tools.playwright.browser_click` / `browser_fill_form` / `browser_type` to
   exercise the changed flow, including one failure path.
7. `tools.playwright.browser_take_screenshot` and look at it for layout
   regressions, clipped text, card-inside-card, and tinted icon boxes.
8. `tools.playwright.browser_emulate_media` with `colorScheme: "dark"` when
   the change affects theme behavior.
9. `tools.playwright.browser_close` when finished.

## 4. What must be true

- Zero uncaught console errors and zero failed requests caused by the change.
- The changed panel loads real data (or a correct empty/error state), not a
  spinner forever and not fabricated rows.
- Auth/RBAC still behaves: unauthenticated and wrong-role paths fail closed.
- No raw HTML injection: server text appears as text.
- Existing modules still load (no broken global helper in `app.js`).
- Screenshot matches `DESIGN_SPEC.md`: Inter, tokens, no nested cards, no
  tinted icon tiles, no card shadows.

## 5. Report

List: URL, viewport, console result, failed requests, what you clicked, what
changed on screen, screenshot path, and any pre-existing issue you saw but did
not cause. Never claim "verified" from a syntax check alone.
