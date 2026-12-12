---
name: no-duplicate-code
description: Search-first implementation rule for Vonix. Use before creating any file, function, hook, route, component, style, table, or migration. Requires rg/grep evidence that no equivalent exists, forbids V2/New/Copy duplicates, and records the canonical owner in SERVICE_REGISTRY.md.
---

# No duplicate code

The Vonix owner rejects parallel implementations. Every new symbol must be
justified by a search that proves it does not already exist.

## 1. Search before writing

Run at least two searches with 3–5 distinctive keywords — a concept search and
a name search — across the whole repo surface that could own the concern:

```bash
# Concept search (case-insensitive, file list)
rg -il "pricing|quote|delivery.?fee|surge" \
  app components services hooks store constants backend/src admin-web

# Exact symbol search
rg -n "useSaveAction|SaveAction|savedialog" \
  app components services hooks store backend/src admin-web

# Fallback when rg is missing
grep -Ril "pricing" app components services backend/src admin-web
```

Check `SERVICE_REGISTRY.md` and `DUPLICATES.md` in the same pass. Search for
the *behavior* ("free delivery threshold"), not only the name you intend to
use.

## 2. Decide

| Finding | Action |
|---|---|
| Canonical owner exists | Extend it. Do not create a new file or helper. |
| Similar helper exists with a different name | Rename/reuse the existing one; do not clone it. |
| Two live implementations | Route new code through the production one; add both to `DUPLICATES.md`. |
| Unused duplicate (zero imports, verified) | Delete it in a separate `chore(dedupe)` commit. |
| Nothing exists | Create the smallest module in the correct surface and register it. |

Verify "unused" with an import search, not a name search:

```bash
rg -n "from ['\"].*<module>|require\(['\"].*<module>" app components services hooks backend/src admin-web
```

## 3. Forbidden

Never create or keep, even temporarily:

- `*V2`, `*New`, `*Copy`, `*Final`, `*Temp`, `*Old`, `*-new.*`, `utils2`
- a second pricing/promo/fare engine, API client, i18n layer, token set,
  OPS table, save hook, campaign carousel, or category rail
- "improved", "enhanced", "modern", or "legacy" variants of a live module
- a second route file for a resource that already has one in
  `backend/src/routes/`

## 4. Register

Add or update the owner line in `SERVICE_REGISTRY.md` with:

- concern, canonical path, entry symbol
- what you searched and what you found
- if a duplicate remains: both paths and why both are still used

## 5. Verify the diff

```bash
git diff --name-only
git diff | rg -n "V2|New|Copy|Final|Temp|Old"
```

If a new file appears, the PR description must state which search proved it
was necessary. Then run the gates in `AGENTS.md`.

## Red flags that mean stop

- "I'll just make a quick helper here" without an `rg` result.
- Adding a token/color because the exact token is "close enough".
- Copying a screen to change three lines.
- Adding a route under a new prefix because the existing prefix was awkward.
