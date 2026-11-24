# Vonix security checklist

Use this checklist for client, partner, and backend changes. Record concrete
evidence in the change review; a checklist is not a substitute for testing.

## Secrets and configuration

- [ ] No server secret, signing key, privileged token, or private credential is
      present in client code or a shipped bundle.
- [ ] `.env` and `.env.*` remain ignored; only explicitly approved example files
      may be tracked, and they contain no real credentials.
- [ ] Public client configuration is restricted to values designed to be public
      and is not treated as an authorization control.

## Identity, storage, and data access

- [ ] Every user-owned profile, trip, order, and support resource is authorized
      server-side and protected by database RLS where applicable.
- [ ] Sensitive credentials use platform-secure storage; plaintext fallbacks
      are not introduced for secrets or authentication tokens.
- [ ] Client screens distinguish server-synced data from device-local
      preferences and do not display fabricated account or transaction data.

## Validation and abuse resistance

- [ ] Server-side schemas validate payload shape, identifiers, quantities,
      amounts, and state transitions.
- [ ] Prices and totals are calculated or verified server-side.
- [ ] Authentication, OTP, order creation, and other abuse-prone endpoints have
      appropriate rate limits and safe error responses.
- [ ] User-controlled text and uploaded files are bounded and validated before
      persistence or processing.

## Concurrency and operational safety

- [ ] Ride/order claims are atomic or transactionally guarded so a request
      cannot be assigned twice.
- [ ] Retries are idempotent where a repeated request could create a duplicate
      payment, ride, or order.
- [ ] Logs and analytics do not expose credentials, access tokens, or sensitive
      personal data.

## Verification

- [ ] Review the client bundle/configuration for accidental secret exposure.
- [ ] Test authorization boundaries for user-owned data.
- [ ] Test duplicate/parallel acceptance and retry behavior on the server.
- [ ] Confirm `.env` files are not tracked and inspect the final diff for
      unrelated native identity or API contract changes.
