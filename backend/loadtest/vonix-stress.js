import http from "k6/http";
import { check, sleep } from "k6";
import crypto from "k6/crypto";
import { SharedArray } from "k6/data";

/**
 * Vonix 100 → 500 → 1,000 concurrent user & merchant stress test.
 *
 * Targets the real hot paths:
 *   - GET  /v1/food/restaurants            (storefront list, Redis read-through)
 *   - GET  /v1/food/restaurants/:id/menu   (branch-filtered catalog)
 *   - POST /v1/food/orders/quote           (concentric-ring pricing + branch lock)
 *   - GET  /v1/merchants/me/branches       (Vonix Business branch ops queue)
 *
 * Authenticated scenarios require env vars (never hardcode tokens):
 *   VONIX_BASE_URL         default https://api.vonixride.live
 *   VONIX_CLIENT_TOKEN     Ed25519 access token for a CLIENT test account
 *   VONIX_CLIENT_INSTALL_ID install id used for HMAC request signing
 *   VONIX_MERCHANT_TOKEN   partner token for the Business queue checks
 *   VONIX_RESTAURANT_ID    merchant id to quote against (auto-discovered if unset)
 *   VONIX_SIGNING_REQUIRED "true" to attach X-Vonix-Signature-* headers
 *
 * Run:  k6 run backend/loadtest/vonix-stress.js
 *       k6 run -e VONIX_STAGES=100,500,1000 backend/loadtest/vonix-stress.js
 */

const BASE_URL = __ENV.VONIX_BASE_URL || "https://api.vonixride.live";
const CLIENT_TOKEN = __ENV.VONIX_CLIENT_TOKEN || "";
const MERCHANT_TOKEN = __ENV.VONIX_MERCHANT_TOKEN || "";
const INSTALL_ID = __ENV.VONIX_CLIENT_INSTALL_ID || "";
const SIGNING = (__ENV.VONIX_SIGNING_REQUIRED || "false") === "true";
const STAGES = (__ENV.VONIX_STAGES || "100,500,1000")
  .split(",")
  .map((n) => parseInt(n, 10))
  .filter((n) => Number.isFinite(n) && n > 0);
const PEAK = STAGES.length ? Math.max(...STAGES) : 1000;

// Yerevan delivery points spread across districts so ring pricing + branch
// selection exercise different code paths per VU.
const DELIVERY_POINTS = new SharedArray("delivery-points", () => [
  { lat: 40.1792, lng: 44.5155, address: "Kentron" }, // Kentron
  { lat: 40.164, lng: 44.545, address: "Erebuni" }, // Erebuni
  { lat: 40.138, lng: 44.435, address: "Malatia" }, // Malatia-Sebastia
  { lat: 40.208, lng: 44.468, address: "Komitas" }, // Kanaker-Zeytun
  { lat: 40.198, lng: 44.578, address: "Nor Nork" },
  { lat: 40.228, lng: 44.488, address: "Ajapnyak" },
]);

export const options = {
  scenarios: {
    storefront_and_quotes: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: STAGES.flatMap((target, i) => [
        // Ramp up over ~60s per stage.
        { duration: "60s", target },
        // Soak at peak for 90s (shortened for intermediate stages).
        { duration: i === STAGES.length - 1 ? "90s" : "30s", target },
      ]),
      gracefulRampDown: "30s",
    },
  },
  thresholds: {
    // Storefront list must stay fast even at 1,000 VUs (Redis read-through).
    "http_req_duration{endpoint:restaurants}": ["p(95)<800"],
    // Quotes hit Postgres + pricing math; allow more headroom.
    "http_req_duration{endpoint:quote}": ["p(95)<2500"],
    "http_req_failed": ["rate<0.02"],
    checks: ["rate>0.97"],
  },
};

function authHeaders(token) {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function signedHeaders(method, path, body, token) {
  const headers = {
    ...authHeaders(token),
    "Content-Type": "application/json",
  };
  if (!SIGNING || !INSTALL_ID || method === "GET") return headers;
  const ts = Math.floor(Date.now() / 1000).toString();
  const nonce = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  const bodyHash = crypto.sha256(body || "", "hex");
  const key = crypto.sha256(`vonix-req-sig:v1:${INSTALL_ID}`, "hex");
  const payload = `${ts}.${nonce}.${method}.${path}.${bodyHash}`;
  headers["X-Vonix-Install-Id"] = INSTALL_ID;
  headers["X-Vonix-Timestamp"] = ts;
  headers["X-Vonix-Nonce"] = nonce;
  headers["X-Vonix-Signature"] = crypto.hmac("sha256", key, payload, "hex");
  return headers;
}

let cachedRestaurantId = __ENV.VONIX_RESTAURANT_ID || null;
let cachedMenuItemId = null;

function pickPoint() {
  return DELIVERY_POINTS[(__VU + __ITER) % DELIVERY_POINTS.length];
}

export function setup() {
  // Discover a real merchant + menu item so quote payloads are valid.
  const res = http.get(`${BASE_URL}/v1/food/restaurants`, {
    tags: { endpoint: "restaurants" },
  });
  if (res.status !== 200) return { restaurantId: null, menuItemId: null };
  try {
    const list = JSON.parse(res.body).restaurants || [];
    const restaurant = list.find((r) => r.category === "restaurant") || list[0];
    if (!restaurant) return { restaurantId: null, menuItemId: null };
    const menu = http.get(
      `${BASE_URL}/v1/food/restaurants/${restaurant.id}/menu?languageCode=en`,
    );
    let menuItemId = null;
    if (menu.status === 200) {
      const items = JSON.parse(menu.body).items || [];
      menuItemId = items.length ? items[0].id : null;
    }
    return { restaurantId: restaurant.id, menuItemId };
  } catch {
    return { restaurantId: null, menuItemId: null };
  }
}

export default function (data) {
  const point = pickPoint();
  const lat = point.lat + (Math.random() - 0.5) * 0.01;
  const lng = point.lng + (Math.random() - 0.5) * 0.01;

  // 1. Storefront list — the hottest read path.
  const listRes = http.get(
    `${BASE_URL}/v1/food/restaurants?lat=${lat}&lng=${lng}&languageCode=en`,
    { tags: { endpoint: "restaurants" } },
  );
  check(listRes, {
    "restaurants 200": (r) => r.status === 200,
    "restaurants has payload": (r) => {
      try {
        return (JSON.parse(r.body).restaurants || []).length > 0;
      } catch {
        return false;
      }
    },
  });

  // 2. Menu for a discovered merchant (or first list entry).
  let restaurantId = cachedRestaurantId || data.restaurantId;
  if (!restaurantId) {
    try {
      const parsed = JSON.parse(listRes.body);
      restaurantId = (parsed.restaurants || [])[0]?.id || null;
    } catch {
      restaurantId = null;
    }
  }
  if (restaurantId) {
    cachedRestaurantId = restaurantId;
    const menuRes = http.get(
      `${BASE_URL}/v1/food/restaurants/${restaurantId}/menu?languageCode=en`,
      { tags: { endpoint: "menu" } },
    );
    check(menuRes, { "menu 200": (r) => r.status === 200 });
    if (!cachedMenuItemId && menuRes.status === 200) {
      try {
        const items = JSON.parse(menuRes.body).items || [];
        cachedMenuItemId = items.length ? items[0].id : null;
      } catch {
        /* ignore */
      }
    }
  }

  // 3. Authenticated quote — concentric pricing + nearest-open branch.
  if (CLIENT_TOKEN && restaurantId && cachedMenuItemId) {
    const body = JSON.stringify({
      restaurantId,
      deliveryLocation: { lat, lng },
      deliveryAddress: `${point.address} stress-test`,
      languageCode: "en",
      items: [{ menuItemId: cachedMenuItemId, quantity: 1, selectedAddons: [] }],
    });
    const path = "/v1/food/orders/quote";
    const res = http.post(`${BASE_URL}${path}`, body, {
      headers: signedHeaders("POST", path, body, CLIENT_TOKEN),
      tags: { endpoint: "quote" },
    });
    check(res, {
      "quote 200/4xx-valid": (r) => [200, 400, 409].includes(r.status),
      "quote priced": (r) => {
        if (r.status !== 200) return true;
        try {
          const q = JSON.parse(r.body);
          return typeof q.deliveryFeeAmd === "number" && q.deliveryFeeAmd >= 390;
        } catch {
          return false;
        }
      },
    });
  }

  // 4. Vonix Business branch queue read.
  if (MERCHANT_TOKEN) {
    const res = http.get(`${BASE_URL}/v1/merchants/me/branches`, {
      headers: authHeaders(MERCHANT_TOKEN),
      tags: { endpoint: "branches" },
    });
    check(res, { "branches 200": (r) => r.status === 200 });
  }

  sleep(Math.random() * 2 + 0.5);
}
