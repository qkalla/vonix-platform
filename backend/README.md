# Vonix API

Fastify API with PostgreSQL/PostGIS, Redis-backed OTP/auth controls, rotating
HttpOnly refresh cookies, and WebSocket location tracking.

Access-token signature verification uses a bounded in-process LRU cache
(1,000 verified tokens). Cache entries expire no later than the configured
access-token lifetime. Driver WebSocket heartbeats use the already
authenticated connection and do not repeat token verification for each ping;
REST dashboard polling uses authenticated requests and clients retry safe GETs
once with a refreshed token after an authorization response.

## Entity IDs and authorization

User, driver-profile, merchant-profile, and order IDs accept UUID v4 or v7
values with distinct prefixes: `usr_`, `drv_`, `mrt_`, and `ord_`. New database
IDs default to v4; API route parameters and WebSocket order subscriptions
validate the matching prefix and UUID version before lookup. Access tokens
must identify an existing `usr_` account, match its current roles, and refer
to an active refresh session. A successful new sign-in revokes the account's
other sessions, invalidating their access and refresh tokens. Driver
operations additionally require a driver role; sending location telemetry
requires a verified driver profile. Order creation requires the client role.
Merchant writes remain restricted to the owning merchant account. The order
ledger stores the corresponding `drv_` or `mrt_` payout account ID and checks
that it matches the linked profile.

The prefixed-ID migration updates existing relational references. Since user
IDs are included in access tokens, clients should refresh their access token
after applying the migration; sign in again if the refresh session is no
longer available.

## WhatsApp OTP authentication

The public endpoints are `POST /api/v1/auth/whatsapp/send-otp` and
`POST /api/v1/auth/whatsapp/verify-otp`. Vonix clients may also use
`POST /api/v1/vonix/auth/whatsapp/send-otp` and
`POST /api/v1/vonix/auth/whatsapp/verify-otp`. Send accepts `phoneNumber` and
an optional `appSource` (`business` or `vonix`, defaulting to `vonix`); verify
accepts `phoneNumber` and the six-digit `code`. Phone numbers may be E.164,
`00`-prefixed international, or Armenian local numbers. OTP hashes are stored
in Redis for five minutes, resending is limited to once per 60 seconds, and
five invalid submissions consume the challenge. Successful verification marks the account phone
verified and returns a Bearer access token with the existing HttpOnly refresh
cookie.

When `GREEN_API_ID_INSTANCE` and `GREEN_API_TOKEN_INSTANCE` are configured,
GREEN-API is attempted first. The instance token is a secret and must be
provided through a managed secret store or the ignored local `.env`; never
commit it. The API formats the recipient as `<E.164 digits>@c.us` and only
reports delivery success when GREEN-API returns a message ID. If GREEN-API is
unavailable, configured fallback providers may be attempted.

For production fallback delivery, configure `WHATSAPP_META_ACCESS_TOKEN` and
`WHATSAPP_META_PHONE_NUMBER_ID`. Create and approve the English Cloud API message templates named by
`WHATSAPP_META_BUSINESS_TEMPLATE` and `WHATSAPP_META_VONIX_TEMPLATE`. Each
template must have one body text parameter for the OTP code. Use this body for
the Business template:
`[Vonix Business] Your verification code is: {{1}}. Valid for 5 minutes. Do not share this code.`
Use `[Vonix] Your verification code is: {{1}}. Valid for 5 minutes. Do not
share this code.` for the Vonix template. Configure the Graph API version with
`WHATSAPP_META_GRAPH_API_VERSION`.

Baileys is available as a development-only self-hosted sender. Set
`WHATSAPP_BAILEYS_ENABLED=true` to enable the linked WhatsApp Web session as a
fallback sender. GREEN-API is attempted first when configured, followed by
Baileys and then Meta Cloud API. On a private local machine,
`WHATSAPP_BAILEYS_PRINT_QR=true` prints a pairing QR in the terminal. Keep the
`.whatsapp-auth` session directory private and persistent. The API rejects
Baileys configuration in production because it is an unofficial WhatsApp Web
integration. The
global CORS allowlist and preflight handling apply to these routes as to the
rest of the API.

## Run locally

The OPS System Health view reports independent dependency pings for
`CORE_MOBILITY_DB`, `COMMERCE_STORE_DB`, `AUDIT_ANALYTICS_DB`,
`REALTIME_REDIS`, and Cloudflare R2. The optional PostgreSQL URLs fall back to
`DATABASE_URL`; `REALTIME_REDIS` falls back to `REDIS_URL`. Set
`MEDIA_OBJECT_STORE` to the Cloudflare R2 S3 endpoint, and provide the R2
account/access credentials and bucket through the existing `R2_*` variables.
The OPS connection drawer can test candidate endpoints, but intentionally does
not persist credentials, enable dual-write, or promote connections: this
deployment has no cross-domain schema/data migration and runtime cutover
coordinator. Keep active connection changes in the managed deployment secret
store until a coordinated migration and rollback plan is available. The split
PostgreSQL URLs currently provide independent health probes and scoped client
configuration; existing business routes continue to use the shared
`DATABASE_URL` Prisma client.

1. Install PostgreSQL with PostGIS and Redis.
2. Copy `.env.example` to `.env`; use unique secrets and configure a private OTP
   delivery endpoint. The endpoint must accept authenticated JSON containing
   `destination`, `channel`, and `code`. For local testing, leave
   `USE_REAL_OTP=false` to receive development OTPs in the challenge response.
   Set `USE_REAL_OTP=true` with a valid delivery URL and token to send real OTPs
   from development. Production always requires delivery credentials and never
   returns or logs OTP codes. For local registration testing only, set
   `BYPASS_PARTNER_EMAIL_VERIFICATION=true` to skip email OTP and issue a
   development phone code; the API rejects this flag outside development.
   Development OTP Skip is only shown when the backend returns a code for an
   exact allowlisted sandbox identity; the app submits that code through the
   normal verification endpoint. Do not configure production identities in the
   sandbox allowlist.
   Set `CORS_ORIGINS` to a comma-separated list of
   exact browser origins. Set
   `TRUST_PROXY` to the trusted proxy hop count or, preferably, the trusted
   proxy IP/CIDR list. Render deployments use one proxy hop by default in
   production; override this when the deployment topology differs.
   Partner and client accounts receive a unique `VNX-XXXXX` Account ID. The
   authenticated identity-status endpoint returns it for the in-office review
   option. Manual approval is available only to an authenticated administrator
   at `POST /api/v1/admin/verification/manual-approve`; `verifiedByWorkerId`
   must match that administrator's Account ID or internal user ID, and each
   approval is audited.
   `POST /api/v1/verification/start` starts a Ballerine workflow when Ballerine
   is configured and returns its workflow runtime ID as the mobile
   `sessionId`. Otherwise, it falls back to Sumsub access-token initialization
   when `SUMSUB_APP_TOKEN`, `SUMSUB_SECRET_KEY`, and `SUMSUB_LEVEL_NAME` are
   configured.
   Merchant KYB submissions are handled at
   `POST /api/v1/merchants/verification/submit`; merchant status is available
   before profile creation at `GET /api/v1/merchants/verification/status`.
   New merchant profiles use the address selected in the onboarding form.
   Required document files are
   stored privately; the `businessLicenseUrl`, `taxRegistrationUrl`,
   `healthPermitUrl`, and `ownerIdUrl` database fields contain private object
   keys rather than publicly accessible URLs. `bankIban` is encrypted at rest
   with AES-256-GCM and is never returned by merchant profile or dashboard APIs.
   Set `MERCHANT_BANKING_ENCRYPTION_KEY` to a stable, random 32-byte secret in
   production. Local development derives a separate key from the JWT secret;
   preserve the configured encryption key to retain access to stored IBANs.
   Configure `BALLERINE_API_URL`, `BALLERINE_API_KEY`,
   `BALLERINE_PUBLIC_API_URL`, separate business and individual workflow IDs,
   and `BALLERINE_WEBHOOK_SECRET` in `.env`. Legacy API base URL/token names
   remain supported. Local development may use HTTP loopback and
   `host.docker.internal`; production URLs must use HTTPS. The Ballerine
   workflows endpoint must be reachable by the backend;
   the public API URL must be reachable by Ballerine for short-lived signed
   document downloads. Configure the Ballerine workflows with OCR, business
   registry/tax checks and beneficial-owner checks for KYB; configure ID OCR,
   liveness and face comparison with a minimum 0.92 match score for individual
   workflows. Set the workflow webhook subscription to
   `POST /api/v1/verification/ballerine/webhook` and use the same secret used
   for Ballerine HMAC signatures. Only final `approved`/`auto_approved` and
   `rejected`/`auto_rejected` workflow events change Vonix account state;
   intermediate events are acknowledged without changing status. Live
   The mobile identity flow uploads captured documents to Vonix; once the
   required documents are present, Vonix attaches short-lived signed document
   links to the existing Ballerine runtime rather than creating a second
   workflow. The captured liveness video is not uploaded; a still selfie image
   is included as verification evidence. Live automated verification requires
   these external Ballerine workflows and credentials. Without them, merchant submissions remain `PENDING_REVIEW` in
   `IN_OFFICE` mode for manual approval; the API never simulates an automated
   pass. Individual document uploads likewise remain pending until an
   automated workflow is configured or an administrator approves them.
3. Install packages, generate Prisma Client, and apply the database migrations:

   ```sh
   cd backend
   npm install
   npm run db:generate
   npm run db:deploy
   npm run dev
   ```

4. Production deployments use `npm run db:deploy`, `npm run build`, and
   `npm start`. Provide secrets through a managed secret store/environment;
   `.env` is for local development and is git-ignored.

## Local ride lifecycle test

The driver dashboard adapter is available under `/api/driver` (and the
`/api/v1` and `/v1` aliases). For an isolated two-app test, use a dedicated
PostGIS database named `vonix_test`, a loopback-only Redis instance, and
development-only API secrets. Seed accounts only with:

```sh
NODE_ENV=development VONIX_E2E_SEED=1 \
  VONIX_E2E_PASSWORD='<unique local password, at least 16 characters>' \
  npm run e2e:seed
```

The seed script refuses to run outside development or against a database whose
name does not include `vonix_test`. It creates
`client.e2e@vonix.local` and a verified `driver.e2e@vonix.local` with a CAR
profile; use this only with an isolated local test database. With the API
running and `DATABASE_URL`/`REDIS_URL` pointed at the isolated test services,
the full quote → offer → accept → location trail → completion check can be
repeated with:

```sh
VONIX_E2E_PASSWORD='<the same local password>' npm run e2e:ride
```

The script also verifies customer history, driver earnings, completion counts,
and persisted tracking points, then returns the driver offline.

## Demo merchant-to-moped-courier flow

The local demo environment seeds available grocery, restaurant, pharmacy,
beauty, and shop catalogs, a customer, store-specific couriers, and a shared
moped courier account that can receive eligible merchant and direct moped
deliveries. It is restricted to development with the loopback
`vonix_test` database and Redis services. Set a unique local-only password and
run:

```sh
VONIX_DEMO_SEED=1 VONIX_DEMO_PASSWORD='<unique local password, at least 16 characters>' \
  npm run demo:seed
VONIX_DEMO_PASSWORD='<the same local password>' npm run e2e:store-courier
```

The retail demo picker also includes separate pharmacy, beauty, and shop
accounts (`pharmacy.demo@vonix.local`, `beauty.demo@vonix.local`, and
`shop.demo@vonix.local`). Sign in to the moped courier demo as
`courier.demo@vonix.local` and switch availability online before placing a
merchant order. Each merchant shows its order-specific pickup QR after
accepting the order; the courier scans it after arriving at pickup. The demo
courier is intentionally seeded offline.

The same guarded seed includes the verified, cargo-qualified partner
`cargo.demo@vonix.am` (partner role `cargo_driver`). Its profile is seeded
offline; the cargo lifecycle test turns it online only while testing and resets
it offline afterward. With the local API running, verify partner login, queue
dispatch, active driver-map routing, and persisted route tracking with:

```sh
VONIX_DEMO_PASSWORD='<the local demo seed password>' \
  VONIX_CARGO_DEMO_PASSWORD='11223311' npm run e2e:cargo
```

The cargo test submits a real cargo quote and request to the isolated local
backend, waits for a dispatch offer over the driver WebSocket, accepts and
completes the job, and checks the active-job route plus persisted tracking
points. It cancels an incomplete request and returns the driver offline during
cleanup.

## Vonix Business live demo sign-in

The Business app's **Try a demo account** action uses
`POST /v1/partner/auth/demo-session` to authenticate one of the seeded partner
profiles. It does not create local sample dashboards: availability, dispatch
offers, restaurant/shop orders, delivery progress, and driver location use the
same API and WebSocket paths as normal partner sessions.

Demo JWTs carry a signed development-only `demoMode` claim. Allowlisted demo
partner accounts retain this claim through refresh-token rotation. Only a
development-mode demo session may submit flexible intermediate stop
coordinates to `POST /api/v1/orders`; accepted stops are normalized to the
same bounded `{ location: { lat, lng }, label }` format used by production.
Production and normal sessions remain strict. Demo tokens retain only the
roles assigned to their authenticated database user; the demo claim does not
grant additional roles.

Run the API in development with `VONIX_DEMO_PASSWORD` set to the same password
used by `demo:seed`; the endpoint is disabled outside development. If a legacy
cargo profile uses a separate password, configure it as
`VONIX_CARGO_DEMO_PASSWORD`; cargo sign-in checks that credential and then the
shared demo password for compatibility. Seed the isolated `vonix_test`
database before signing in. Demo sign-in is available for the seeded ride,
cargo, moped, restaurant, pharmacy/shop, and grocery roles.

For local end-to-end testing, set `VONIX_ORDER_SIMULATION_ENABLED=true` in the
development API environment after running the guarded demo seed. Newly created
ride, moped, cargo, restaurant, grocery, and pharmacy orders are assigned to an
eligible verified demo driver, advanced through their order statuses, and emit
the existing order-status and tracking events. Merchant screens refresh
automatically during development. The flag is rejected outside
`NODE_ENV=development` and is disabled by default.

The E2E runner creates real grocery and restaurant orders through the
customer checkout API, verifies them in merchant dashboards, advances each
store through accepted/preparing/ready states, waits for the tier-matched
moped dispatch WebSocket offer, accepts as the courier, and completes pickup
and delivery while checking driver and passenger socket events. Demo accounts
use `customer.demo@vonix.local`, `courier.demo@vonix.local`, `grocery.demo@vonix.local`,
`restaurant.demo@vonix.local`, `courier.grocery.demo@vonix.local`, and
`courier.food.demo@vonix.local`; their password is supplied only via the local
environment variable. Couriers are reset offline when seeding and after each
test run.

## DigitalOcean Ubuntu Droplet deployment

The repository includes a Docker Compose deployment under
`../deploy/digitalocean/`. It runs the API, PostgreSQL 15 with PostGIS, and
Redis on a private Docker network. Only the API is published, and it is bound
to `127.0.0.1:4000`; host Nginx terminates TLS and proxies HTTP and WebSocket
traffic. All containers use Docker's `always` restart policy to recover from
process failures and host reboots. Docker Compose manages the API process, so
do not run PM2 inside the API container.

On a fresh Ubuntu Droplet, clone this repository to `/opt/vonix`, point a DNS
A record for the API hostname at the Droplet's public IPv4 address, then run:

```sh
cd /opt/vonix/deploy/digitalocean
sudo ./setup.sh
sudo ./deploy.sh
sudo ./configure-tls.sh api.example.com operations@example.com
```

`setup.sh` installs Docker Compose, Nginx, and Certbot, then prompts for exact
browser CORS origins, the private HTTPS email OTP delivery URL/token, and the
Infobip base URL, API key, and SMS sender. It generates database, Redis, and JWT secrets and
saves them to a mode-600 `.env` file that is git-ignored. Review
`CORS_ORIGINS`, `NOMINATIM_USER_AGENT`, and the OSRM
provider in that file before deployment. Use a real monitored contact in the
Nominatim User-Agent. The public OSRM and Nominatim services are development
defaults with third-party usage limits; production traffic should use
self-hosted or contracted providers.

`deploy.sh` builds the API image, applies Prisma migrations, starts the stack,
and checks `/health`. `manage.sh {status|health|logs|restart|up|down}` manages
the running stack. `configure-tls.sh` configures Nginx and obtains an
auto-renewing Let's Encrypt certificate. Open only SSH, HTTP, and HTTPS in the
Droplet firewall; do not expose PostgreSQL, Redis, or port 4000. Keep an
off-Droplet encrypted backup of PostgreSQL and test restoring it. Docker
volumes alone are not a backup strategy.

Provisioning a Droplet, DNS, OTP provider credentials, and external monitoring
requires access to those accounts; the scripts prepare and deploy the
application once run on the target host, but do not provision billable
DigitalOcean resources.

After TLS is active, set the client build variables to the permanent API
hostname, for example `EXPO_PUBLIC_API_BASE_URL=https://api.example.com`, and
`EXPO_PUBLIC_WS_BASE_URL=wss://api.example.com`, then rebuild/reinstall the
mobile app. These values are embedded at build time. Do not use ngrok, a
changing public IP, `localhost`, or a development LAN address in a standalone
Business Release build; use a DNS hostname with a TLS certificate and point its
A record at the production host. A stable hostname remains fixed even if the
host IP changes, provided DNS is updated.

## Endpoints

- Partner registration checks phone verification state before issuing a new
  challenge. Already phone-verified numbers receive
  `400 Account already exists. Please log in.` An existing unverified user is
  replaced only inside the phone-OTP verification transaction, after the
  submitted code is validated; associated order/review history blocks automatic
  deletion.
- `POST /api/auth/register`, `/login`, `/refresh`, `/logout`
- `POST /api/auth/otp/send` (alias `/otp/request`) and `/otp/verify`; phone OTP
  dispatch uses the configured Infobip SMS sender.
- `POST /v1/partner/auth/otp/email/send` and `/otp/email/verify` support
  passwordless partner sign-in through a previously verified email; both
  registered phone and email contacts must be verified before an email OTP
  session can be issued.
- Driver and merchant verification states are stored as
  `UNVERIFIED`, `PENDING_REVIEW`, `VERIFIED`, or `REJECTED`. Driver document
  uploads include government ID sides, driving license, and selfie/liveness
  evidence. Merchant applications accept business-license and health-permit
  documents at `/v1/identity/merchant-applications/:applicationId/documents`.
  Admin review uses
  `PATCH /v1/identity/applications/:applicationId/review`; approval requires
  the role-specific evidence and a passed driver liveness state.
- Driver and merchant dashboard responses include structured verification
  states and evidence badges alongside online status, active work, merchant
  order queues, and AMD earnings.
- `POST /api/auth/guest` creates a rate-limited guest session for customer
  ride requests; access tokens are stored by the client in secure storage.
- `GET /api/auth/me`
- `GET/PATCH/PUT /api/drivers/...`, including `GET/POST /api/drivers/me/documents`
- `GET /api/merchants/:merchantId/catalog` and `GET/POST/PATCH/DELETE` for
  merchant categories and products, plus `PATCH` inventory; merchant writes
  require ownership.
- `POST /api/merchants/graphql` provides an authenticated GraphQL interface for
  merchant profiles, dashboards, catalogs, orders, availability, category and
  product management, and order lifecycle actions. The same endpoint is
  available under `/api/v1/merchants/graphql` and `/v1/merchants/graphql`.
  GraphQL mutations delegate to the REST handlers so authorization, input
  validation, lifecycle checks, and Redis catalog invalidation remain shared.
  Example:

  ```graphql
  query MerchantCatalog {
    myCatalog {
      sections {
        id
        name
        items {
          id
          name
          priceAmd
          available
        }
      }
    }
  }
  ```

- `POST /api/orders`, `GET /api/orders` (customer history; `GET /api/orders/history` alias),
  `POST /api/orders/:orderId/cancel`,
  `POST /api/orders/:orderId/reviews`, `GET /api/orders/:orderId`, and
  `PATCH /api/orders/:orderId/status` for authorized lifecycle transitions.
  Completed-trip reviews may include a driver tip in AMD; reviews and tips are
  persisted atomically.
  Order creation requires `X-Idempotency-Key`; duplicate submissions are
  rejected for 24 hours. Ride requests and food checkout use their active quote
  ID as the key. There is no card-payment processing endpoint; checkout is cash
  only, so payment transaction guards must be added with a future provider
  integration.
- `GET /api/driver/dashboard`, `PATCH /api/driver/availability`,
  `POST /api/driver/requests/:requestId/accept|reject`, and
  `PUT /api/driver/location`; online status and order acceptance require a
  verified driver profile and compatible vehicle.
- `GET /api/driver/events` WebSocket: authenticate first with
  `{"type":"authenticate","accessToken":"..."}`. It streams offer, job, and
  completion events; authenticated driver coordinates use
  `{"type":"driver.location","location":{"lat":40.18,"lng":44.51}}`.
- `POST /api/routes/quote` calculates Start, Comfort, Moped, or Cargo fares
  from OSRM driving distance/duration and returns route coordinates and ETA.
  Taxi quotes accept up to six ordered intermediate stops, which are routed in
  one OSRM request and included in the route geometry and fare.
- `POST /api/places/autocomplete` proxies Photon address search and returns
  localized labels and coordinates; queries are cached and serialized to
  protect the public development provider. Configure `PHOTON_BASE_URL` to use
  a contracted or self-hosted Photon-compatible endpoint in production.
- `GET /api/places/reverse?lat=...&lng=...&languageCode=...` proxies Nominatim
  reverse geocoding, formats street/district/city names, caches results in
  process memory for 12 hours, and serializes provider requests at one per
  second. Use a contracted provider or self-hosted instance for production
  traffic; the public Nominatim service is not a high-volume production API.
- `GET /api/merchants/nearby?lat=...&lng=...` returns verified nearby food,
  grocery, pharmacy, beauty, and shop partners ordered by completed order
  count and distance. Locations are filtered with PostGIS and results are
  limited to twelve within a 5 km default radius.
- `POST /api/dispatch/options` validates an active quote. It currently returns
  no pre-priced driver offers; confirmed requests appear in the driver's
  available-order queue for standard dispatch.
- `POST /api/auth/guest` creates a rate-limited guest customer session.
- `POST /api/requests` creates a ride request from an active, server-held fare
  quote; `DELETE /api/requests/:requestId` cancels an owned request. Booking
  requests require `X-Idempotency-Key` and reject duplicate submissions for 24
  hours. Taxi stops and ride preferences are saved on the order and included in
  the assigned driver's active job.
- `POST /api/food/orders/quote` returns the AMD receipt and a dynamic delivery
  pricing breakdown. `/api/food/orders` requires `X-Idempotency-Key` to place
  the quoted order.
- `POST /api/concierge/parse-intent` accepts `{ "text": "...", "location":
  { "lat": 40.18, "lng": 44.51 } }` and returns a lowest-cost in-stock cart
  from a nearby verified merchant. Location is optional and defaults to
  central Yerevan; the deterministic parser supports comma/“and” separated
  product names and item counts. The checkout quote is still required before
  order placement.
- `POST /api/identity/applications/:applicationId/documents` accepts
  multipart fields `type` and `document` for an authenticated driver's own
  application. JPEG, PNG, and PDF files are limited to 10 MB and stored outside
  the public web root with private file permissions. Mount
  `backend/private-uploads` on persistent, encrypted storage in deployments;
  document downloads are not exposed by a public route.
- `GET /api/tracking/:orderId`
- `GET /api/tracking/ws` WebSocket: authenticate first with
  `{"type":"auth","accessToken":"..."}`, then subscribe with
  `{"type":"subscribe","orderId":"..."}`. Driver location messages use
  `{"type":"location","orderId":"...","latitude":40.18,"longitude":44.51}`.

All REST and tracking WebSocket routes are also available under `/api/v1/...`
and `/v1/...`; `/api/...` remains supported for existing clients. Refresh
cookies use the root path so they work with each auth prefix. CORS and WebSocket
handshakes reject browser origins not listed in `CORS_ORIGINS`; clients without
an `Origin` header, such as native apps, are permitted.

Fare quotes use this AMD matrix:

| Class | Base | Per km | Per minute | Minimum |
| --- | ---: | ---: | ---: | ---: |
| Start | 350 | 100 | 10 | 500 |
| Comfort | 550 | 140 | 20 | 750 |
| Moped | 250 | 80 | 8 | 400 |
| Cargo | 1,000 | 220 | 35 | 1,800 |

The total is `max(base + distance_km * per_km + duration_min * per_minute,
minimum) * surge`, rounded to the nearest AMD. Yerevan local peak periods are
07:00–10:00 and 17:00–20:00 with a maximum 1.2 multiplier; scheduled rides use
their pickup time. The quote includes a 7% platform commission and driver
earnings split. Taxi filters without a dedicated price row currently use the
Start matrix. `OSRM_ROUTING_BASE_URL` defaults to the public OSRM demo server for
development. Production startup rejects that demo endpoint and requires a
configured Yerevan-tuned OSRM-compatible provider. A custom road profile can
prefer local streets and apply vehicle restrictions, but OSRM does not provide
live traffic by itself; traffic-aware ETAs require a traffic feed or traffic-
weighted costs in the deployed routing service.

Location messages are validated and rate-limited to 60 updates per second per
driver/order. Each process buffers up to 30,000 points and batches PostGIS
inserts and Redis Stream/realtime Pub/Sub writes every 100 ms; terminal order
transitions and graceful shutdown also flush pending points. This is an
in-process buffer, not a durable queue: use Redis persistence, PostgreSQL
backups, monitoring, and appropriate process shutdown/drain timeouts.

`GET /health` returns HTTP 200 only when both PostgreSQL and Redis respond; it
returns HTTP 503 with per-service check status otherwise. Driver document
uploads store private object keys scoped to
`courier-documents/<driverProfileId>/`. Dispatch candidate lookup uses Redis
`GEOSEARCH` with `GEORADIUS` fallback, then OSRM ETA and driver-performance
scoring; driver offers are shown to the highest-ranked eligible online driver.
Offer claims use a short Redis atomic lock and a conditional PostgreSQL
assignment as a second concurrency guard.

Food delivery surge pricing counts active nearby orders in the Kentron,
Abovyan, and Tumanyan zones and compares them with the Redis driver GEO index.
Set `weather:yerevan:condition` to `clear`, `rain`, `heavy_rain`, or `snow` from
the configured weather integration; unset defaults to `clear`. Pricing reports
the base fee, weather surcharge, demand multiplier, and capped total
multiplier (1.1×–2.2×) in the checkout quote.

Do not expose the API directly to the public internet without TLS termination,
origin/network controls for WebSockets, monitoring, database backups, and a
configured OTP provider. Persistent document storage requires a mounted
private volume and backups. Provider-specific card payments, biometric
verification, weather ingestion, and OTP delivery remain external
integrations.
