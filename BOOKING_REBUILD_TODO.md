# VONIX BOOKING REBUILD (Ride, Moped/Delivery, Cargo)

NEXT: N1 Stopgap on the OLD screen (so the user can test today): re-measure the collapsed height when the vehicle list mounts or its data changes, add `paddingBottom = footerHeight` to the scroll content, and keep the footer from covering content. Max 40 lines.

commit: N0-setup

## Task list (from spec section 5)

- [x] N0 Setup: read the three rule files, create the todo, check gorhom compatibility, report
- [ ] N1 Stopgap on the OLD screen (so the user can test today): re-measure the collapsed height when the vehicle list mounts or its data changes, add `paddingBottom = footerHeight` to the scroll content, and keep the footer from covering content. Max 40 lines.
- [ ] N2 Address and booking state: `useBookingState` with source locks ('gps' | 'manual' | 'pin'), 350 ms debounced pin geocoding with a monotonic requestId, tests
- [ ] N3 `BookingSheet` + `BookingFooter` + `RouteBlock` (not wired), shown in `app/dev/gallery.tsx`
- [ ] N4 `VehicleRow` + `VehicleList` (skeleton, error, empty states)
- [ ] N5 `BookingScreen` for Ride with states S1 to S3 and S6, wired to the existing quote service; map padding
- [ ] N6 Moped config and `ParcelSection` (S4)
- [ ] N7 Cargo config and `CargoSection` (S5)
- [ ] N8 Pin picker mode and map polish (section 4)
- [ ] N9 Switch the routes to `BookingScreen`; after parity is verified delete the old `ServiceBookingScreen` and unused helpers in a separate `chore(dedupe)` commit
- [ ] N10 QA: write `BOOKING_QA.md` and run the checks below

## QA checks (manual)

- Open Ride, Moped and Cargo 20 times each (no cut content at first render, no touch needed)
- Drag the sheet 20 times in both directions
- Change the address 10 times
- Airplane mode while quoting
- Slow network (6 s quote) shows Retry
- Small phone and large phone
- Dark and light
- en, ru, hy (long texts wrap)
- Keyboard open in the Moped form (footer and fields stay reachable)
- Rotate the app to background and back
