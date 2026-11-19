import "dotenv/config";
import assert from "node:assert/strict";

const baseUrl = (process.env.VONIX_E2E_API_URL ?? "http://127.0.0.1:4000").replace(/\/+$/, "");
const password = process.env.VONIX_DEMO_PASSWORD;
const databaseUrl = new URL(process.env.DATABASE_URL ?? "http://invalid");
if (
  process.env.NODE_ENV !== "development" ||
  !databaseUrl.pathname.includes("vonix_test") ||
  !["127.0.0.1", "localhost", "::1"].includes(databaseUrl.hostname)
) {
  throw new Error("Store E2E requires the isolated development vonix_test database.");
}
if (!password || password.length < 16) {
  throw new Error("Set VONIX_DEMO_PASSWORD to the seeded local demo password.");
}
if (typeof WebSocket === "undefined") {
  throw new Error("This E2E runner requires a Node.js runtime with built-in WebSocket support.");
}

async function request(path, { method = "GET", token, body, headers = {} } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    const message =
      typeof result?.error?.message === "string"
        ? result.error.message
        : `API returned HTTP ${response.status}.`;
    throw new Error(`${method} ${path}: ${message}`);
  }
  return result;
}

async function login(email) {
  const result = await request("/v1/auth/login", {
    method: "POST",
    body: { identifier: email, password },
  });
  assert.equal(typeof result.accessToken, "string");
  return result.accessToken;
}

function openEventSocket(path, authMessage, authEvent) {
  const received = [];
  const waiters = [];
  const socket = new WebSocket(`${baseUrl.replace(/^http/, "ws")}${path}`);
  socket.addEventListener("message", ({ data }) => {
    let event;
    try {
      event = JSON.parse(String(data));
    } catch {
      return;
    }
    received.push(event);
    for (const waiter of [...waiters]) {
      if (!waiter.predicate(event)) continue;
      clearTimeout(waiter.timeout);
      waiters.splice(waiters.indexOf(waiter), 1);
      waiter.resolve(event);
    }
  });
  const waitFor = (predicate, timeoutMs = 25_000) => {
    const existing = received.find(predicate);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const waiter = {
        predicate,
        resolve,
        timeout: setTimeout(() => {
          const index = waiters.indexOf(waiter);
          if (index >= 0) waiters.splice(index, 1);
          reject(new Error(`Timed out waiting for socket event at ${path}.`));
        }, timeoutMs),
      };
      waiters.push(waiter);
    });
  };
  const ready = new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", () => reject(new Error(`WebSocket failed at ${path}.`)), {
      once: true,
    });
  }).then(async () => {
    socket.send(JSON.stringify(authMessage));
    await waitFor((event) => event.type === authEvent);
  });
  return { socket, received, waitFor, ready };
}

const scenarios = [
  {
    category: "GROCERY",
    merchantEmail: "grocery.demo@vonix.local",
    courierEmail: "courier.grocery.demo@vonix.local",
    storeName: "Vonix Express Supermarket",
    productName: "Armenian Matsoni",
    dropoff: { lat: 40.1874, lng: 44.5206 },
    dropoffAddress: "Cascade Complex, Yerevan",
  },
  {
    category: "FOOD",
    merchantEmail: "restaurant.demo@vonix.local",
    courierEmail: "courier.food.demo@vonix.local",
    storeName: "Vonix Gourmet Kitchen",
    productName: "Yerevan Classic Burger",
    dropoff: { lat: 40.1874, lng: 44.5206 },
    dropoffAddress: "Cascade Complex, Yerevan",
  },
  {
    category: "PHARMACY",
    merchantEmail: "pharmacy.demo@vonix.local",
    courierEmail: "courier.pharmacy.demo@vonix.local",
    storeName: "Vonix Cascade Pharmacy",
    productName: "Adhesive Bandages",
    dropoff: { lat: 40.1874, lng: 44.5206 },
    dropoffAddress: "Cascade Complex, Yerevan",
  },
  {
    category: "BEAUTY",
    merchantEmail: "beauty.demo@vonix.local",
    courierEmail: "courier.beauty.demo@vonix.local",
    storeName: "Vonix Beauty Studio",
    productName: "Daily Hydration Cream",
    dropoff: { lat: 40.1874, lng: 44.5206 },
    dropoffAddress: "Cascade Complex, Yerevan",
  },
  {
    category: "SHOP",
    merchantEmail: "shop.demo@vonix.local",
    courierEmail: "courier.shop.demo@vonix.local",
    storeName: "Vonix Everyday Shop",
    productName: "Reusable Water Bottle",
    dropoff: { lat: 40.1874, lng: 44.5206 },
    dropoffAddress: "Cascade Complex, Yerevan",
  },
];

const customerToken = await login("customer.demo@vonix.local");

for (const scenario of scenarios) {
  const merchantToken = await login(scenario.merchantEmail);
  const courierToken = await login(scenario.courierEmail);
  const merchantProfile = await request("/v1/merchants/me", {
    token: merchantToken,
  });
  const pickup = {
    lat: Number(merchantProfile.merchant.latitude),
    lng: Number(merchantProfile.merchant.longitude),
  };
  assert.ok(Number.isFinite(pickup.lat) && Number.isFinite(pickup.lng));
  const catalogResponse = await request(`/v1/merchants/${encodeURIComponent(
    merchantProfile.merchant.id,
  )}/catalog`, { token: merchantToken });
  const product = catalogResponse.sections
    .flatMap((section) => section.items)
    .find((item) => item.name === scenario.productName && item.isInStock);
  assert.ok(product, `${scenario.productName} must be listed and in stock.`);
  assert.match(product.imageUrl, /^https:\/\//, "Demo catalog items must have HTTPS product images.");

  const driverSocket = openEventSocket(
    "/v1/driver/events",
    { type: "authenticate", accessToken: courierToken },
    "driver.authenticated",
  );
  const trackingSocket = openEventSocket(
    "/v1/tracking/ws",
    { type: "auth", accessToken: customerToken },
    "authenticated",
  );
  let orderId;
  let online = false;
  let completed = false;
  try {
    await Promise.all([driverSocket.ready, trackingSocket.ready]);
    await request("/v1/driver/location", {
      method: "PUT",
      token: courierToken,
      body: { lat: 40.1792, lng: 44.5151 },
    });
    await request("/v1/driver/availability", {
      method: "PATCH",
      token: courierToken,
      body: { online: true },
    });
    online = true;
    await driverSocket.waitFor((event) => event.type === "driver.ready");

    const cart = {
      restaurantId: catalogResponse.merchant.id,
      deliveryLocation: scenario.dropoff,
      deliveryAddress: scenario.dropoffAddress,
      languageCode: "en",
      items: [{ menuItemId: product.id, quantity: 1, selectedAddons: [] }],
    };
    const quote = await request("/v1/food/orders/quote", {
      method: "POST",
      token: customerToken,
      body: cart,
    });
    const placed = await request("/v1/food/orders", {
      method: "POST",
      token: customerToken,
      body: { ...cart, quoteId: quote.quoteId },
      headers: {
        "X-Idempotency-Key": `store-courier-${scenario.category.toLowerCase()}-${Date.now()}`,
      },
    });
    orderId = placed.id;
    trackingSocket.socket.send(JSON.stringify({ type: "subscribe", orderId }));

    const merchantDashboard = await request("/v1/merchants/me/dashboard", {
      token: merchantToken,
    });
    assert.ok(merchantDashboard.orders.some((order) => order.id === orderId));
    console.info(`[${scenario.category}] Checkout created ${orderId}; merchant dashboard received order.`);

    const merchantStages = [
      ["accept", "ACCEPTED"],
      ["preparing", "PREPARING"],
      ["ready", "READY_FOR_PICKUP"],
    ];
    let pickupVerificationPayload;
    for (const [action, storeStatus] of merchantStages) {
      const merchantUpdate = await request(`/v1/merchants/me/orders/${encodeURIComponent(orderId)}/${action}`, {
        method: "POST",
        token: merchantToken,
        ...(action === "accept" ? { body: { prepMinutes: 15 } } : {}),
      });
      if (action === "accept") {
        pickupVerificationPayload = merchantUpdate.pickupVerificationPayload;
        assert.equal(typeof pickupVerificationPayload, "string");
      }
      await trackingSocket.waitFor(
        (event) => event.type === "ORDER_STATE_CHANGED" &&
          event.orderId === orderId &&
          event.storeStatus === storeStatus,
      );
      console.info(`[${scenario.category}] Merchant stage ${storeStatus}: API and passenger tracking event verified.`);
    }

    const offerEvent = await driverSocket.waitFor(
      (event) => event.type === "offer.created" && event.offer.requestId === orderId,
    );
    assert.equal(offerEvent.offer.pickup.label, catalogResponse.merchant.address);
    assert.match(offerEvent.offer.dropoff.label, /Cascade Complex/);
    assert.ok(offerEvent.offer.itemSummary.includes(scenario.productName));
    console.info(`[${scenario.category}] Moped dispatch offer received with store, items, and drop-off details.`);

    const accepted = await request(`/v1/driver/requests/${encodeURIComponent(orderId)}/accept`, {
      method: "POST",
      token: courierToken,
      headers: {
        "X-Idempotency-Key": `store-courier-accept-${Date.now()}`,
      },
    });
    assert.equal(accepted.orderStatus, "ACCEPTED");
    assert.equal(accepted.pickup.label, catalogResponse.merchant.address);
    assert.ok(accepted.itemSummary.includes(scenario.productName));
    assert.match(accepted.dropoff.label, /Cascade Complex/);
    assert.ok(accepted.routeCoordinates.length >= 2);
    await driverSocket.waitFor(
      (event) => event.type === "job.updated" &&
        event.job.requestId === orderId &&
        event.job.orderStatus === "ACCEPTED",
    );
    console.info(`[${scenario.category}] Courier accepted ${orderId}; active job event verified.`);

    const driverStages = ["DRIVER_EN_ROUTE", "ARRIVED_AT_PICKUP"];
    for (const status of driverStages) {
      if (status === "ARRIVED_AT_PICKUP") {
        await request("/v1/driver/location", {
          method: "PUT",
          token: courierToken,
          body: pickup,
        });
      } else if (status === "IN_TRANSIT") {
        await request("/v1/driver/location", {
          method: "PUT",
          token: courierToken,
          body: scenario.dropoff,
        });
      }
      await request(`/v1/orders/${encodeURIComponent(orderId)}/status`, {
        method: "PATCH",
        token: courierToken,
        body: { status },
      });
      if (status === "DELIVERED") {
        completed = true;
        await driverSocket.waitFor(
          (event) => event.type === "job.completed" && event.requestId === orderId,
        );
      } else {
        await driverSocket.waitFor(
          (event) => event.type === "job.updated" &&
            event.job.requestId === orderId &&
            event.job.orderStatus === status,
        );
      }
      await trackingSocket.waitFor(
        (event) => event.type === "ORDER_STATE_CHANGED" &&
          event.orderId === orderId &&
          event.status === status,
      );
      console.info(`[${scenario.category}] Delivery stage ${status}: API and driver/passenger socket events verified.`);
    }

    const verified = await request(
      `/v1/orders/${encodeURIComponent(orderId)}/verify-pickup`,
      {
        method: "POST",
        token: courierToken,
        body: { payload: pickupVerificationPayload },
      },
    );
    assert.equal(verified.status, "READY_FOR_DELIVERY");
    await Promise.all([
      driverSocket.waitFor(
        (event) => event.type === "job.updated" &&
          event.job.requestId === orderId &&
          event.job.orderStatus === "READY_FOR_DELIVERY",
      ),
      trackingSocket.waitFor(
        (event) => event.type === "COURIER_AT_STORE_VERIFIED" &&
          event.orderId === orderId,
      ),
    ]);
    console.info(`[${scenario.category}] QR pickup verified; courier and customer socket events confirmed.`);

    for (const status of ["IN_TRANSIT", "DELIVERED"]) {
      if (status === "IN_TRANSIT") {
        await request("/v1/driver/location", {
          method: "PUT",
          token: courierToken,
          body: scenario.dropoff,
        });
      }
      await request(`/v1/orders/${encodeURIComponent(orderId)}/status`, {
        method: "PATCH",
        token: courierToken,
        body: { status },
      });
      if (status === "DELIVERED") {
        completed = true;
        await driverSocket.waitFor(
          (event) => event.type === "job.completed" && event.requestId === orderId,
        );
      } else {
        await driverSocket.waitFor(
          (event) => event.type === "job.updated" &&
            event.job.requestId === orderId &&
            event.job.orderStatus === status,
        );
      }
      await trackingSocket.waitFor(
        (event) => event.type === "ORDER_STATE_CHANGED" &&
          event.orderId === orderId &&
          event.status === status,
      );
      console.info(`[${scenario.category}] Delivery stage ${status}: API and driver/passenger socket events verified.`);
    }

    const finalState = await request(`/v1/food/orders/${encodeURIComponent(orderId)}`, {
      token: customerToken,
    });
    assert.equal(finalState.status, "delivered");
    completed = true;
    console.info(`[${scenario.category}] E2E PASSED: ${scenario.storeName} → moped courier → customer (${quote.totalAmd} AMD).`);
  } finally {
    driverSocket.socket.close();
    trackingSocket.socket.close();
    if (orderId && !completed) {
      await request(`/v1/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: "POST",
        token: customerToken,
      }).catch((error) => {
        console.error("E2E cleanup could not cancel the incomplete demo order:", error.message);
      });
    }
    if (online) {
      await request("/v1/driver/availability", {
        method: "PATCH",
        token: courierToken,
        body: { online: false },
      }).catch((error) => {
        console.error("Courier cleanup could not return the demo driver offline:", error.message);
      });
    }
  }
}
