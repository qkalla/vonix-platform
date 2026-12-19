# VONIX BOOKING QA

## QA checks (manual)

| # | Check | Pass |
|---|-------|------|
| 1 | Open Ride 20x — no cut content at first render, no touch needed | |
| 2 | Open Moped/Delivery 20x — no cut content at first render | |
| 3 | Open Cargo 20x — no cut content at first render | |
| 4 | Drag the sheet 20x in both directions (collapse/expand) | |
| 5 | Change the address 10x — sheet re-measures, footer stays visible | |
| 6 | Airplane mode while quoting — error row with Retry shows | |
| 7 | Slow network (6 s quote) — "Getting price…" then Retry after timeout | |
| 8 | Small phone (iPhone SE) — no clipping, all rows visible | |
| 9 | Large phone (iPhone 14 Pro Max) — layout fills correctly | |
| 10 | Dark mode — all colors invert, no hard-coded hex | |
| 11 | Light mode — default colors correct | |
| 12 | en locale — all text renders, no clipping | |
| 13 | ru locale — longer texts wrap, no clipping | |
| 14 | hy locale — Armenian texts wrap, no clipping | |
| 15 | fr locale — French texts wrap, no clipping | |
| 16 | Keyboard open in Moped form — footer and fields stay reachable | |
| 17 | Rotate app to background and back — state preserved, sheet re-opens | |

## Verification gates (all must exit 0)

1. `npx tsc --noEmit` (root)
2. `(cd backend && npm run build)`
3. `node --check admin-web/app.js`

## Notes

- `ServiceBookingScreen` is NOT deleted in this work — deletion happens in a separate `chore(dedupe)` commit after parity is verified (per spec section 5, N9).
- The old screen remains imported nowhere after N9 route switching.
