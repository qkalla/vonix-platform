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
