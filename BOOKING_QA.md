# BOOKING_QA

Manual verification checks for the booking flow (M1–M9). Run on iOS/Android
simulators and a physical device where possible, in both light and dark mode.

1. **Sheet drag (M1/M6)** — Open the booking sheet and drag it down/up 20 times.
   The sticky footer must stay glued to the bottom, the scroll area must keep
   its `paddingBottom` equal to the measured footer height, and no vehicle row
   may be hidden behind the footer.
2. **Three vehicle rows visible (M1/M2)** — On a 6.1 in screen and on a small
   screen (e.g. iPhone SE), all three vehicle rows (Start / Comfort / Electro
   or Moped / Cargo) must be fully visible above the footer with no clipping.
3. **Rotate address changes (M5/M8)** — Enter a pickup and drop-off, then
   rotate the device. The addresses must survive (manual/pin source takes
   precedence over GPS/reverse-geocode) and `formatRecentAddress` must keep
   producing `{title, subtitle}` without a trailing country.
4. **Offline (M3/M4)** — Enable airplane mode. The quote must show an offline
   clear message, the CTA must show "Choose destination" when no destination is
   set, and no price/fare may be computed client-side.
5. **Quote retry (M3)** — Trigger a quote failure, wait past 6 s, confirm the
   error message appears with a Retry button, and that tapping Retry re-calls
   the server quote (never a client-computed fare).
6. **Small phone (M1/M2)** — On a small-screen device, the vehicle row must
   remain 72 high with the 84×52 art container, 16 semibold name, 13 muted
   ETA, and 16 bold tabular price; selected state shows the 1.5 brand border.
7. **CTA states (M4)** — No destination → "Choose destination" (enabled, opens
   destination search). Quoting → "Getting price…" (disabled). Ready →
   "Confirm <Tariff> · <price>". CTA height 54, radius 16. No floating
   "Choose a destination" text. Below the CTA one row shows payment (Cash +
   chevron), promo, preferences.
8. **Dark and light mode (M7)** — Toggle theme. Dark map roads must keep raised
   contrast; sheet/footer/CTA must use tokens, no hard-coded hex; all four
   locales (en, ru, hy, fr) render without clipped text.
9. **Safe area (M1/M6)** — On a device with a notch/home indicator, the sheet
   handle, footer, and CTA must respect safe-area insets and not overlap the
   home indicator.
10. **Pin mode "Use this address" (M7)** — Enter pin mode, drag the map, tap
    "Use this address", and confirm the pinned address is applied as pickup or
    drop-off without being overwritten by a later GPS or reverse-geocode update.
