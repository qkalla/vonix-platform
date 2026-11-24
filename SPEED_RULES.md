# Vonix speed and frontend reliability rules

Apply these rules to customer, driver/courier, merchant, and business screens.

## Data access

- Bound list requests to `LIMIT 20` (or an equivalent paginated page size) and
  fetch additional records only as needed.
- Use indexed predicates and avoid N+1 requests; aggregate related data through
  existing server endpoints where possible.
- Cache stable responses and local UI state with explicit freshness and
  invalidation rules. Never let a cache bypass authorization.

## Media and rendering

- Prefer lightweight WebP or compressed image assets, correct dimensions, and
  lazy loading for remote images.
- Avoid rendering large unbounded collections. Use the existing list/windowing
  patterns and stable keys.
- Keep expensive calculations outside render paths or memoize them when
  profiling shows measurable benefit.

## Loading and offline UX

- Every data-driven screen must show a Vonix-branded skeleton while the first
  request is pending, including slow-network and offline entry states.
- Keep cached content visible when it is safe and available; do not replace
  useful content with an indefinite spinner.
- Show a concise offline/reconnecting state and retry automatically at a
  bounded cadence while offline. Stop the rapid retry cadence as soon as the
  connection is restored.
- Re-fetch active content once after reconnect. Do not discard unsaved user
  input or create duplicate submissions.
- Use explicit empty, error, and retry states after loading ends; never leave a
  blank or frozen-looking screen.

## Release checks

- Run the TypeScript check and targeted tests for changed loading, caching, and
  pagination behavior.
- Confirm production app builds use the configured HTTPS API and do not depend
  on localhost or Metro.
- Do not run generation or prebuild commands that could rewrite locked native
  identity values or assets.
