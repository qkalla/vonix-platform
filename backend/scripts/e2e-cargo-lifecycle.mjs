import "dotenv/config";
import assert from "node:assert/strict";
import { PrismaClient, OrderType } from "@prisma/client";

const baseUrl = (process.env.VONIX_E2E_API_URL ?? "http://127.0.0.1:4000")
  .replace(/\/+$/, "");
const demoPassword =
  process.env.VONIX_DEMO_PASSWORD ?? process.env.VONIX_E2E_PASSWORD;
const cargoPassword =
  process.env.VONIX_CARGO_DEMO_PASSWORD ?? demoPassword;
if (!demoPassword) {
  throw new Error("Set VONIX_DEMO_PASSWORD to the local demo account password.");
}
if (!cargoPassword) {
  throw new Error("Set VONIX_CARGO_DEMO_PASSWORD to the cargo partner password.");
}

const prisma = new PrismaClient();
const origin = { lat: 40.1792, lng: 44.5151 };
const destination = { lat: 40.1874, lng: 44.5206 };
const socketEvents = [];
const socketWaiters = [];
let driverSocket;
let customerToken;
let driverToken;
let orderId;
let driverOnline = false;
let completed = false;

function waitForSocketEvent(predicate, timeoutMs = 20_000) {
  const existing = socketEvents.find(predicate);
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const waiter = {
      predicate,
      resolve,
      timeout: setTimeout(() => {
        const index = socketWaiters.indexOf(waiter);
        if (index >= 0) socketWaiters.splice(index, 1);
        reject(new Error("Timed out waiting for cargo driver dispatch event."));
      }, timeoutMs),
    };
    socketWaiters.push(waiter);
  });
}

async function request(path, { method = "GET", token, body, idempotencyKey } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(idempotencyKey ? { "X-Idempotency-Key": idempotencyKey } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    const message =
      typeof result?.error?.message === "string"
        ? result.error.message
        : `API returned HTTP ${response.status}.`;
    throw new Error(message);
  }
  return result;
}

async function login(path, identifier, password, extra = {}) {
  const result = await request(path, {
    method: "POST",
    body: { identifier, password, ...extra },
  });
  assert.equal(typeof result.accessToken, "string");
  return result.accessToken;
}

async function openDriverEvents() {
  const wsUrl = baseUrl.replace(/^http/, "ws") + "/v1/driver/events";
  driverSocket = new WebSocket(wsUrl);
  driverSocket.addEventListener("message", ({ data }) => {
    let event;
    try {
      event = JSON.parse(String(data));
    } catch {
      return;
    }
    socketEvents.push(event);
    for (const waiter of [...socketWaiters]) {
      if (!waiter.predicate(event)) continue;
      clearTimeout(waiter.timeout);
      socketWaiters.splice(socketWaiters.indexOf(waiter), 1);
      waiter.resolve(event);
    }
  });
  await new Promise((resolve, reject) => {
    driverSocket.addEventListener("open", resolve, { once: true });
    driverSocket.addEventListener(
      "error",
      () => reject(new Error("Cargo driver event socket failed.")),
      { once: true },
    );
  });
  driverSocket.send(JSON.stringify({ type: "authenticate", accessToken: driverToken }));
  await waitForSocketEvent((event) => event.type === "driver.authenticated");
}

const DRIVER_LOCATION_PERSIST_WAIT_MS = 6_000;

async function run() {
  customerToken = await login(
    "/v1/auth/login",
    "customer.demo@vonix.local",
    demoPassword,
  );
  driverToken = await login(
    "/v1/partner/auth/login",
    "cargo.demo@vonix.am",
    cargoPassword,
    { role: "cargo_driver" },
  );

  const initialDriver = await request("/v1/driver/dashboard", {
    token: driverToken,
  });
  assert.equal(initialDriver.driver.serviceTier, "CARGO");
  assert.equal(initialDriver.driver.online, false);

  await request("/v1/driver/location", {
    method: "PUT",
    token: driverToken,
    body: origin,
  });
  await request("/v1/driver/availability", {
    method: "PATCH",
    token: driverToken,
    body: { online: true },
  });
  driverOnline = true;
  await openDriverEvents();
  await waitForSocketEvent((event) => event.type === "driver.ready");

  const quote = await request("/v1/routes/quote", {
    method: "POST",
    body: { service: "cargo", origin, destination },
  });
  const booking = await request("/v1/requests", {
    method: "POST",
    token: customerToken,
    idempotencyKey: crypto.randomUUID(),
    body: {
      service: "cargo",
      origin,
      destination,
      pickupLabel: "Republic Square, Yerevan",
      dropoffLabel: "Cascade Complex, Yerevan",
      quoteId: quote.id,
      paymentMethod: "cash",
      deliveryDetails: {
        service: "cargo",
        vehicleClass: "heavy_mover",
        movers: 0,
        packingMaterials: false,
        addOnFareAmd: 0,
      },
    },
  });
  orderId = booking.requestId;
  assert.equal(booking.status, "matching");

  const offer = await waitForSocketEvent(
    (event) =>
      event.type === "offer.created" && event.offer.requestId === orderId,
  );
  assert.equal(offer.offer.service, "cargo");

  const accepted = await request(
    `/v1/driver/requests/${encodeURIComponent(orderId)}/accept`,
    {
      method: "POST",
      token: driverToken,
      idempotencyKey: orderId,
    },
  );
  assert.equal(accepted.orderStatus, "ACCEPTED");
  assert.ok(Array.isArray(accepted.routeCoordinates));
  assert.ok(accepted.routeCoordinates.length >= 2);
  await waitForSocketEvent(
    (event) =>
      event.type === "job.updated" &&
      event.job.requestId === orderId &&
      event.job.orderStatus === "ACCEPTED",
  );

  const activeDashboard = await request("/v1/driver/active-ride", {
    token: driverToken,
  });
  assert.equal(activeDashboard.activeJob?.requestId, orderId);
  assert.ok(activeDashboard.activeJob.routeCoordinates.length >= 2);

  const fix = (point) => ({
    ...point,
    accuracyM: 5,
    recordedAt: new Date().toISOString(),
  });
  driverSocket.send(
    JSON.stringify({ type: "driver.location", location: fix(origin) }),
  );
  await new Promise((resolve) => setTimeout(resolve, DRIVER_LOCATION_PERSIST_WAIT_MS));
  driverSocket.send(
    JSON.stringify({
      type: "driver.location",
      location: fix({ lat: 40.181, lng: 44.516 }),
    }),
  );
  await new Promise((resolve) => setTimeout(resolve, DRIVER_LOCATION_PERSIST_WAIT_MS));
  driverSocket.send(
    JSON.stringify({ type: "driver.location", location: fix(destination) }),
  );
  await new Promise((resolve) => setTimeout(resolve, DRIVER_LOCATION_PERSIST_WAIT_MS));
  driverSocket.send(
    JSON.stringify({ type: "driver.location", location: fix(origin) }),
  );
  await new Promise((resolve) => setTimeout(resolve, DRIVER_LOCATION_PERSIST_WAIT_MS));

  for (const status of [
    "DRIVER_EN_ROUTE",
    "ARRIVED_AT_PICKUP",
    "PICKED_UP",
    "IN_TRANSIT",
    "COMPLETED",
  ]) {
    await request(`/v1/orders/${encodeURIComponent(orderId)}/status`, {
      method: "PATCH",
      token: driverToken,
      body: { status },
    });
    if (status === "COMPLETED") {
      await waitForSocketEvent(
        (event) =>
          event.type === "job.completed" && event.requestId === orderId,
      );
    } else {
      await waitForSocketEvent(
        (event) =>
          event.type === "job.updated" &&
          event.job.requestId === orderId &&
          event.job.orderStatus === status,
      );
    }
  }
  completed = true;

  const [order, tracking, dashboard] = await Promise.all([
    prisma.order.findUnique({
      where: { id: orderId },
      select: {
        type: true,
        status: true,
        isQueued: true,
        driverProfileId: true,
      },
    }),
    request(`/v1/tracking/${encodeURIComponent(orderId)}`, {
      token: customerToken,
    }),
    request("/v1/driver/dashboard", { token: driverToken }),
  ]);
  assert.equal(order?.type, OrderType.CARGO);
  assert.equal(order?.status, "COMPLETED");
  assert.equal(order?.isQueued, false);
  assert.ok(order?.driverProfileId);
  assert.ok(tracking.points.length >= 2);
  assert.ok(dashboard.recentTrips.some((trip) => trip.requestId === orderId));
  console.info(
    `Cargo lifecycle passed: partner login, dispatch offer, active route, ${tracking.points.length} persisted tracking points.`,
  );
}

try {
  await run();
} finally {
  if (driverSocket && driverSocket.readyState < WebSocket.CLOSING) {
    driverSocket.close();
  }
  for (const waiter of socketWaiters) clearTimeout(waiter.timeout);
  if (orderId && !completed && customerToken) {
    await request(`/v1/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: "POST",
      token: customerToken,
    }).catch((error) => {
      console.error("Cargo E2E cleanup could not cancel the unfinished order:", error.message);
    });
  }
  if (driverOnline && driverToken) {
    await request("/v1/driver/availability", {
      method: "PATCH",
      token: driverToken,
      body: { online: false },
    }).catch((error) => {
      console.error("Cargo E2E cleanup could not return the driver offline:", error.message);
    });
  }
  await prisma.$disconnect();
}
