import {
  sendMopedLocationOverTrackingSocket,
  stopMopedTrackingSocket,
} from "../driverApi";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";

jest.mock("@/config", () => ({
  API_BASE_URL: "https://api.vonix.test",
  WS_BASE_URL: "wss://api.vonix.test",
}));

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async (key: string) =>
    key === "vonix.partner.accessToken"
      ? "partner-session-access-token"
      : null,
  ),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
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

  send(value: string) {
    this.sent.push(value);
  }

  open() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.({} as Event);
  }

  fail() {
    this.onerror?.({} as Event);
  }

  receive(value: unknown) {
    this.onmessage?.({ data: JSON.stringify(value) } as MessageEvent);
  }

  close() {
    this.readyState = 3;
    this.onclose?.({} as CloseEvent);
  }
}

describe("moped courier tracking WebSocket", () => {
  let originalWebSocket: PropertyDescriptor | undefined;

  beforeEach(() => {
    FakeWebSocket.instances = [];
    originalWebSocket = Object.getOwnPropertyDescriptor(globalThis, "WebSocket");
    Object.defineProperty(globalThis, "WebSocket", {
      configurable: true,
      value: FakeWebSocket,
    });
  });

  afterEach(() => {
    stopMopedTrackingSocket();
    if (originalWebSocket) {
      Object.defineProperty(globalThis, "WebSocket", originalWebSocket);
    } else {
      Reflect.deleteProperty(globalThis, "WebSocket");
    }
    jest.clearAllMocks();
  });

  it("authenticates with the partner session token and streams location over tracking/ws", async () => {
    const recordedAt = new Date().toISOString();
    const sent = sendMopedLocationOverTrackingSocket(
      "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b54",
      {
        lat: 40.1792,
        lng: 44.5151,
        mocked: false,
        accuracyM: 8,
        recordedAt,
        headingDeg: 125,
        speedMps: 7.5,
      },
    );
    void sent.catch(() => undefined);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    const socket = FakeWebSocket.instances[0];
    expect(socket?.url).toBe("wss://api.vonix.test/v1/tracking/ws");
    socket?.open();
    expect(socket?.sent).toEqual([
      JSON.stringify({
        type: "auth",
        accessToken: "partner-session-access-token",
      }),
    ]);
    expect(SecureStore.getItemAsync).toHaveBeenCalledWith(
      "vonix.partner.accessToken",
    );
    socket?.receive({ type: "authenticated" });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const batch = JSON.parse(socket?.sent[1] ?? "{}") as {
      type: string;
      batchId: string;
      locations: Record<string, unknown>[];
    };
    expect(batch.type).toBe("batch");
    expect(batch.locations).toEqual([
      expect.objectContaining({
        eventId: expect.any(String),
        orderId: "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b54",
        latitude: 40.1792,
        longitude: 44.5151,
        mocked: false,
        accuracyM: 8,
        recordedAt,
        headingDeg: 125,
        speedMps: 7.5,
      }),
    ]);
    socket?.receive({
      type: "batch.accepted",
      batchId: batch.batchId,
      acceptedCount: 1,
      rejectedEventIds: [],
    });
    await sent;

    expect(socket?.sent[1]).toContain('"type":"batch"');
  });

  it("queues a location when disconnected and flushes it after backoff reconnection", async () => {
    const recordedAt = new Date().toISOString();
    const sent = sendMopedLocationOverTrackingSocket(
      "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b54",
      {
        lat: 40.1792,
        lng: 44.5151,
        mocked: false,
        accuracyM: 8,
        recordedAt,
      },
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    FakeWebSocket.instances[0]?.fail();

    await expect(sent).resolves.toBeUndefined();
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      "vonix.driver.trackingQueue",
      expect.stringContaining('"orderId":"ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b54"'),
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 850));
    const reconnectedSocket = FakeWebSocket.instances[1];
    expect(reconnectedSocket).toBeDefined();
    reconnectedSocket?.open();
    reconnectedSocket?.receive({ type: "authenticated" });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const batch = JSON.parse(reconnectedSocket?.sent[1] ?? "{}") as {
      type: string;
      batchId: string;
      locations: Record<string, unknown>[];
    };
    expect(batch.type).toBe("batch");
    expect(batch.locations).toEqual([
      expect.objectContaining({
        orderId: "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b54",
        latitude: 40.1792,
        longitude: 44.5151,
        mocked: false,
        accuracyM: 8,
        recordedAt,
      }),
    ]);
    reconnectedSocket?.receive({
      type: "batch.accepted",
      batchId: batch.batchId,
      acceptedCount: 1,
      rejectedEventIds: [],
    });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(AsyncStorage.setItem).toHaveBeenLastCalledWith(
      "vonix.driver.trackingQueue",
      "[]",
    );
    stopMopedTrackingSocket();
  });

  it("accepts UUID v7 prefixed order IDs", async () => {
    const sent = sendMopedLocationOverTrackingSocket(
      "ord_0192fc5e-2d21-7a8b-9c2d-897c305c8fbb",
      {
        lat: 40.1792,
        lng: 44.5151,
        mocked: false,
        accuracyM: 8,
        recordedAt: new Date().toISOString(),
      },
    );
    void sent.catch(() => undefined);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const socket = FakeWebSocket.instances[0];
    socket?.open();
    socket?.receive({ type: "authenticated" });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const batch = JSON.parse(socket?.sent[1] ?? "{}") as {
      batchId: string;
    };
    socket?.receive({
      type: "batch.accepted",
      batchId: batch.batchId,
      acceptedCount: 1,
      rejectedEventIds: [],
    });

    await expect(sent).resolves.toBeUndefined();
    expect(socket?.sent[1]).toContain('"type":"batch"');
    expect(socket?.sent[1]).toContain('"orderId":"ord_0192fc5e-2d21-7a8b-9c2d-897c305c8fbb"');
  });
});
