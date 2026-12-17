# BLOCKERS

## H3 — "Vonix QA Kitchen" Bolt Food bag cover (runtime data, not in repo)

- **What we tried:** Grepped the whole repo (TS/TSX/JS/SQL/JSON/MD, excluding
  `node_modules`) for `Vonix QA Kitchen`, `QA Kitchen`, Bolt/Glovo/Wolt/Yandex/
  McDonald's/KFC imagery and image URLs in seed scripts (`backend/scripts/seed-*`),
  `backend/prisma`, `services/`, `components/`, `app/`, and checked
  `admin-web/studio-assets/`. No competitor imagery exists in the repo — the only
  brand mentions are two code comments ("Uber Eats / Yandex Eats standard").
- **Blocker:** The Bolt Food bag cover URL lives in production data (the merchant
  was created via OPS with a pasted cover URL), not in any seed or source file.
  There is no repo string to replace, and inventing a replacement asset URL is
  not allowed.
- **Safe path (verified):** Clearing `coverImageUrl` in OPS immediately falls back
  to the flat `surfaceMuted` surface with the store monogram (`StoreMedia.tsx`
  lines 210-229, `getStoreInitials`). OPS should clear or replace that merchant's
  cover; the new "No third-party logos" review line in the campaign image studio
  guards future picks.

## R8 — Cargo helpers 0–3 and description/weight/floor/elevator fields (booking contract)

- **What we tried:** Audited `app/services/cargo.tsx` (vehicle tiers with capacity
  copy ✓, movers selector, packing switch), `services/deliveryPricing.ts`
  (`cargoAddOnFareAmd`, `buildCargoDeliveryDetails`), and `services/vonixApi.ts`
  (`DeliveryBookingDetails` cargo variant). Helpers are typed `0 | 1 | 2` in all
  three places with a per-count surcharge table; the cargo details contract only
  carries `vehicleClass | movers | packingMaterials` — no description, weight,
  floor, or elevator fields exist to bind new inputs to.
- **Blocker:** Extending helpers to 3 and adding description/weight/floor/elevator
  requires widening the client contract (`movers: 0|1|2|3`, surcharge entry) AND
  confirming the backend order schema accepts them. Sending unaccepted values
  would break cargo checkout, so this needs a coordinated client+backend change.
- **Done anyway:** vehicle list always renders for moped/cargo (skeleton while
  loading, localized empty message when ready-but-empty, localized error with
  Retry on failure); splash overlay already removed in R6; moped parcel chips +
  recipient name/phone already present.
