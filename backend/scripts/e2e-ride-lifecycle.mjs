import "dotenv/config";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

const baseUrl = (process.env.VONIX_E2E_API_URL ?? "http://127.0.0.1:4000")
  .replace(/\/+$/, "");
const password = process.env.VONIX_E2E_PASSWORD;
if (!password) {
  throw new Error("Set VONIX_E2E_PASSWORD to the local E2E account password.");
}

const prisma = new PrismaClient();
const events = [];
let socket;
let clientToken;
let driverToken;
let orderId;
let completed = false;

function waitForEvent(predicate, timeoutMs = 15_000) {
  const existing = events.find(predicate);
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for the driver live event."));
    }, timeoutMs);
    const listener = (event) => {
      if (!predicate(event)) return;
      cleanup();
      resolve(event);
    };
    const cleanup = () => {
      clearTimeout(timeout);
      const index = listeners.indexOf(listener);
      if (index >= 0) listeners.splice(index, 1);
    };
    listeners.push(listener);
  });
}

const listeners = [];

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

async function login(identifier) {
  const result = await request("/v1/auth/login", {
    method: "POST",
    body: { identifier, password },
  });
  assert.equal(typeof result.accessToken, "string");
  return result.accessToken;
}

function waitForSocketOpen(ws) {
  return new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", () => reject(new Error("Driver event socket failed.")), {
      once: true,
    });
  });
}

function openDriverEvents(token) {
  const wsUrl = baseUrl.replace(/^http/, "ws") + "/v1/driver/events";
  socket = new WebSocket(wsUrl);
  socket.addEventListener("message", ({ data }) => {
    let event;
    try {
      event = JSON.parse(String(data));
    } catch {
      return;
    }
    events.push(event);
    for (const listener of [...listeners]) listener(event);
  });
  return waitForSocketOpen(socket).then(() => {
    socket.send(JSON.stringify({ type: "authenticate", accessToken: token }));
  });
}

async function run() {
  clientToken = await login("client.e2e@vonix.local");
  driverToken = await login("driver.e2e@vonix.local");
  const origin = { lat: 40.1792, lng: 44.5151 };
  const destination = { lat: 40.1901, lng: 44.5214 };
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
  await openDriverEvents(driverToken);
  await waitForEvent((event) => event.type === "driver.authenticated");
  await waitForEvent((event) => event.type === "driver.ready");

  const quote = await request("/v1/routes/quote", {
    method: "POST",
    body: { service: "taxi", rideClass: "start", origin, destination },
  });
  const booking = await request("/v1/requests", {
    method: "POST",
    token: clientToken,
    idempotencyKey: crypto.randomUUID(),
    body: {
      service: "taxi",
      origin,
      destination,
      pickupLabel: "Republic Square, Yerevan",
      dropoffLabel: "Cascade, Yerevan",
      quoteId: quote.id,
      paymentMethod: "cash",
    },
  });
  orderId = booking.requestId;
  assert.equal(booking.status, "matching");
  await waitForEvent(
    (event) =>
      event.type === "offer.created" && event.offer.requestId === orderId,
  );

  const acceptedJob = await request(
    `/v1/driver/requests/${encodeURIComponent(orderId)}/accept`,
    {
      method: "POST",
      token: driverToken,
      idempotencyKey: orderId,
    },
  );
  assert.equal(acceptedJob.orderStatus, "ACCEPTED");
  await waitForEvent(
    (event) =>
      event.type === "job.updated" &&
      event.job.requestId === orderId &&
      event.job.orderStatus === "ACCEPTED",
  );

  for (const location of [
    { lat: 40.1793, lng: 44.5152 },
    { lat: 40.1801, lng: 44.5162 },
    { lat: 40.1812, lng: 44.5172 },
  ]) {
    socket.send(
      JSON.stringify({ type: "driver.location", location }),
    );
    await new Promise((resolve) => setTimeout(resolve, 125));
  }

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
    if (status !== "COMPLETED") {
      await waitForEvent(
        (event) =>
          event.type === "job.updated" &&
          event.job.requestId === orderId &&
          event.job.orderStatus === status,
      );
    }
  }
  await waitForEvent(
    (event) =>
      event.type === "job.completed" && event.requestId === orderId,
  );
  completed = true;

  const [history, dashboard, trackingPoints] = await Promise.all([
    request("/v1/orders/history", { token: clientToken }),
    request("/v1/driver/dashboard", { token: driverToken }),
    prisma.trackingLog.count({ where: { orderId } }),
  ]);
  const completedOrder = history.orders.find((order) => order.id === orderId);
  assert.equal(completedOrder?.status, "COMPLETED");
  assert.ok(dashboard.recentTrips.some((trip) => trip.requestId === orderId));
  assert.ok(dashboard.earningsTodayAmd >= quote.fareAmd);
  assert.ok(dashboard.completedTripsToday >= 1);
  assert.ok(trackingPoints >= 2, `Expected persisted route trail, got ${trackingPoints} points.`);
  console.info(
    `Ride lifecycle passed: ${quote.distanceMeters} m, ${quote.fareAmd} AMD, ${trackingPoints} tracking points.`,
  );
}

try {
  await run();
} finally {
  if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
  if (driverToken) {
    await request("/v1/driver/availability", {
      method: "PATCH",
      token: driverToken,
      body: { online: false },
    }).catch((error) => {
      console.error(
        "E2E cleanup could not return the driver offline:",
        error instanceof Error ? error.message : "Unknown error.",
      );
    });
  }
  if (orderId && !completed && clientToken) {
    await request(`/v1/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: "POST",
      token: clientToken,
    }).catch((error) => {
      console.error(
        "E2E cleanup could not cancel the incomplete test order:",
        error instanceof Error ? error.message : "Unknown error.",
      );
    });
  }
  await prisma.$disconnect();
}
