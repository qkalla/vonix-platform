import {
  parseChainRouteEvent,
  parseDriverLocationEvent,
  subscribeToDriverLocation,
  subscribeToOrderStatus,
} from "../trackingSocket";
import {
  getApiAccessToken,
  refreshApiAccessToken,
} from "@/services/api";

jest.mock("@/config", () => ({
  API_BASE_URL: "https://api.vonix.test",
  WS_BASE_URL: "",
}));

jest.mock("@/services/api", () => ({
  getApiAccessToken: jest.fn(async () => "test-access-token-123456"),
  refreshApiAccessToken: jest.fn(async () => "test-access-token-654321"),
}));

class FakeWebSocket {
  static readonly OPEN = 1;
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;

  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this);
  }

  send(message: string) {
    this.sent.push(message);
  }

  open() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.({} as Event);
  }

  receive(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) } as MessageEvent);
  }

  close() {
    this.readyState = 3;
    this.onclose?.({} as CloseEvent);
  }
}

describe("tracking location event contract", () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    jest.useFakeTimers();
    Object.defineProperty(globalThis, "WebSocket", {
      configurable: true,
      value: FakeWebSocket,
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it("normalizes backend coordinates and optional motion metadata", () => {
    expect(
      parseDriverLocationEvent({
        type: "location",
        orderId: "order-1",
        driverId: "driver-1",
        latitude: 40.1792,
        longitude: 44.5151,
        recordedAt: "2026-10-20T10:00:00.000Z",
        headingDeg: 120,
        speedMps: 8,
      }),
    ).toEqual({
      orderId: "order-1",
      driverId: "driver-1",
      lat: 40.1792,
      lng: 44.5151,
      recordedAt: "2026-10-20T10:00:00.000Z",
      headingDeg: 120,
      speedMps: 8,
    });
  });

  it("parses live delivery ETA and route progress", () => {
    expect(
      parseDriverLocationEvent({
        type: "location",
        orderId: "order-1",
        driverId: "driver-1",
        latitude: 40.1792,
        longitude: 44.5151,
        recordedAt: "2026-10-20T10:00:00.000Z",
        etaAt: "2026-10-20T10:12:00.000Z",
        routeProgress: 0.4,
      }),
    ).toMatchObject({
      etaAt: "2026-10-20T10:12:00.000Z",
      routeProgress: 0.4,
    });
  });

  it("rejects invalid coordinates and motion values", () => {
    const validEvent = {
      type: "location",
      orderId: "order-1",
      driverId: "driver-1",
      latitude: 40.1792,
      longitude: 44.5151,
      recordedAt: "2026-10-20T10:00:00.000Z",
    };

    expect(() =>
      parseDriverLocationEvent({ ...validEvent, latitude: 91 }),
    ).toThrow("Tracking service sent an invalid location event.");
    expect(() =>
      parseDriverLocationEvent({ ...validEvent, speedMps: -1 }),
    ).toThrow("Tracking service sent an invalid speed.");
    expect(() =>
      parseDriverLocationEvent({ ...validEvent, routeProgress: 2 }),
    ).toThrow("Tracking service sent invalid route progress.");
  });

  it("parses both snapped legs of a chained dispatch route", () => {
    expect(
      parseChainRouteEvent({
        type: "chain.routes",
        orderId: "order-chain",
        routes: {
          currentTrip: [
            { lat: 40.17, lng: 44.5 },
            { lat: 40.18, lng: 44.51 },
          ],
          approach: [
            { lat: 40.18, lng: 44.51 },
            { lat: 40.19, lng: 44.52 },
          ],
          dropoffToPickupMeters: 1800,
          approachEtaSeconds: 240,
          currentTripEtaSeconds: 360,
        },
      }),
    ).toMatchObject({
      orderId: "order-chain",
      routes: { dropoffToPickupMeters: 1800, approachEtaSeconds: 240 },
    });
  });

  it("authenticates, subscribes and reconnects on the configured endpoint", async () => {
    const onLocation = jest.fn();
    const unsubscribe = subscribeToDriverLocation("order-1", onLocation);
    await Promise.resolve();
    await Promise.resolve();

    const firstSocket = FakeWebSocket.instances[0]!;
    expect(firstSocket.url).toBe("wss://api.vonix.test/v1/tracking/ws");
    firstSocket.open();
    expect(JSON.parse(firstSocket.sent[0]!)).toEqual({
      type: "auth",
      accessToken: "test-access-token-123456",
    });
    firstSocket.receive({ type: "authenticated" });
    expect(JSON.parse(firstSocket.sent[1]!)).toEqual({
      type: "subscribe",
      orderId: "order-1",
    });
    await jest.advanceTimersByTimeAsync(5_000);
    expect(JSON.parse(firstSocket.sent[2]!)).toEqual({ type: "ping" });
    firstSocket.receive({ type: "pong" });
    firstSocket.receive({
      type: "location",
      orderId: "order-1",
      driverId: "driver-1",
      latitude: 40.1792,
      longitude: 44.5151,
      recordedAt: "2026-10-20T10:00:00.000Z",
    });
    expect(onLocation).toHaveBeenCalledWith(
      expect.objectContaining({ lat: 40.1792, lng: 44.5151 }),
    );

    firstSocket.close();
    await jest.advanceTimersByTimeAsync(1_000);
    const secondSocket = FakeWebSocket.instances[1]!;
    expect(secondSocket.url).toBe(firstSocket.url);
    unsubscribe();
  });

  it("reconnects when the socket never completes authentication", async () => {
    const unsubscribe = subscribeToDriverLocation("order-auth-timeout", jest.fn());
    await Promise.resolve();
    await Promise.resolve();

    const firstSocket = FakeWebSocket.instances[0]!;
    firstSocket.open();
    await jest.advanceTimersByTimeAsync(10_000);
    await jest.advanceTimersByTimeAsync(1_000);
    await Promise.resolve();
    await Promise.resolve();

    expect(firstSocket.readyState).toBe(3);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(FakeWebSocket.instances[1]?.url).toBe(firstSocket.url);
    unsubscribe();
  });

  it("delivers authenticated order lifecycle status events", async () => {
    const onStatus = jest.fn();
    const unsubscribe = subscribeToOrderStatus("order-status", onStatus);
    await Promise.resolve();
    await Promise.resolve();
    const socket = FakeWebSocket.instances[0]!;
    socket.open();
    socket.receive({ type: "authenticated" });
    socket.receive({
      type: "order_updated",
      orderId: "order-status",
      status: "READY_FOR_PICKUP",
      recordedAt: "2026-10-20T10:00:00.000Z",
    });

    expect(onStatus).toHaveBeenCalledWith({
      orderId: "order-status",
      status: "READY_FOR_PICKUP",
      type: "order_updated",
      recordedAt: "2026-10-20T10:00:00.000Z",
    });
    unsubscribe();
  });

  it("continues accepting legacy order.status events", async () => {
    const onStatus = jest.fn();
    const unsubscribe = subscribeToOrderStatus("legacy-status", onStatus);
    await Promise.resolve();
    await Promise.resolve();
    const socket = FakeWebSocket.instances[0]!;
    socket.open();
    socket.receive({ type: "authenticated" });
    socket.receive({
      type: "order.status",
      orderId: "legacy-status",
      status: "IN_TRANSIT",
      recordedAt: "2026-10-20T10:00:00.000Z",
    });

    expect(onStatus).toHaveBeenCalledWith({
      orderId: "legacy-status",
      status: "IN_TRANSIT",
      type: "order.status",
      recordedAt: "2026-10-20T10:00:00.000Z",
    });
    unsubscribe();
  });

  it("delivers canonical order state changes with the assigned driver identity", async () => {
    const onStatus = jest.fn();
    const unsubscribe = subscribeToOrderStatus("order-state", onStatus);
    await Promise.resolve();
    await Promise.resolve();
    const socket = FakeWebSocket.instances[0]!;
    socket.open();
    socket.receive({ type: "authenticated" });
    socket.receive({
      type: "ORDER_STATE_CHANGED",
      orderId: "order-state",
      status: "REQUESTED",
      driverProfileId: null,
      recordedAt: "2026-10-20T10:00:00.000Z",
    });

    expect(onStatus).toHaveBeenCalledWith({
      orderId: "order-state",
      status: "REQUESTED",
      type: "ORDER_STATE_CHANGED",
      driverProfileId: null,
      recordedAt: "2026-10-20T10:00:00.000Z",
    });
    unsubscribe();
  });

  it("refreshes an expired token and re-authenticates without switching endpoints", async () => {
    const unsubscribe = subscribeToDriverLocation("order-2", jest.fn());
    await Promise.resolve();
    await Promise.resolve();
    const firstSocket = FakeWebSocket.instances[0]!;
    firstSocket.open();
    firstSocket.receive({ type: "error", code: "INVALID_TOKEN" });
    jest.mocked(getApiAccessToken).mockResolvedValue("refreshed-access-token-123456");
    await Promise.resolve();
    await Promise.resolve();
    await jest.advanceTimersByTimeAsync(0);

    const refreshedSocket = FakeWebSocket.instances[1]!;
    expect(refreshedSocket.url).toBe(firstSocket.url);
    refreshedSocket.open();
    expect(JSON.parse(refreshedSocket.sent[0]!)).toEqual({
      type: "auth",
      accessToken: "refreshed-access-token-123456",
    });
    expect(refreshApiAccessToken).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});
