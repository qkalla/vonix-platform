import { WS_BASE_URL, API_BASE_URL } from "@/config";
import { getApiAccessToken, refreshApiAccessToken } from "@/services/api";
import type { ChainRouteMetadata, Coordinate } from "@/type";

export type DriverLocationEvent = Coordinate & {
  orderId: string;
  driverId: string;
  recordedAt: string;
  headingDeg?: number;
  speedMps?: number;
  etaAt?: string;
  routeProgress?: number;
  remainingDistanceMeters?: number;
};

export type TrackingConnectionState =
  | "connecting"
  | "connected"
  | "disconnected"
  | "unauthenticated"
  | "error";

type LocationListener = (event: DriverLocationEvent) => void;
type ChainRouteListener = (event: {
  orderId: string;
  routes: ChainRouteMetadata;
}) => void;
export type OrderStatusEvent = {
  orderId: string;
  status: string;
  isOnHold?: boolean;
  driverProfileId?: string | null;
  driverName?: string;
  vehicleType?: string;
  serviceTier?: string;
  licensePlate?: string;
  fareAmd?: number;
  etaAt?: string;
  routeProgress?: number;
  remainingDistanceMeters?: number;
  type?:
    | "ORDER_STATE_CHANGED"
    | "order_updated"
    | "order.status"
    | "COURIER_AT_STORE_VERIFIED";
  message?: string;
  storeStatus?: string;
  recordedAt: string;
};
type OrderStatusListener = (event: OrderStatusEvent) => void;
type StateListener = (state: TrackingConnectionState) => void;
type Subscriber = {
  onLocation: LocationListener;
  onState?: StateListener;
  onChainRoutes?: ChainRouteListener;
  onOrderStatus?: OrderStatusListener;
};

function socketRoot(): string {
  const configured = WS_BASE_URL || API_BASE_URL || (__DEV__ ? "http://localhost:4000" : "");
  if (!configured) {
    throw new Error("Tracking requires EXPO_PUBLIC_WS_BASE_URL or EXPO_PUBLIC_API_BASE_URL.");
  }
  const root = configured.replace(/\/+$/, "").replace(/\/(?:api\/)?v1$/i, "");
  let endpoint: URL;
  try {
    endpoint = new URL(root);
  } catch {
    throw new Error("Tracking WebSocket URL must be a valid absolute URL.");
  }
  const protocol =
    endpoint.protocol === "https:"
      ? "wss:"
      : endpoint.protocol === "http:" && __DEV__
        ? "ws:"
        : endpoint.protocol;
  if (
    (protocol !== "ws:" && protocol !== "wss:") ||
    endpoint.username ||
    endpoint.password
  ) {
    throw new Error("Tracking WebSocket must use WSS outside development.");
  }
  endpoint.protocol = protocol;
  return endpoint.toString().replace(/\/+$/, "");
}

export function parseDriverLocationEvent(value: unknown): DriverLocationEvent {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Tracking service sent an invalid location event.");
  }
  const event = value as Record<string, unknown>;
  if (
    event.type !== "location" ||
    typeof event.orderId !== "string" ||
    typeof event.driverId !== "string" ||
    typeof event.latitude !== "number" ||
    typeof event.longitude !== "number" ||
    !Number.isFinite(event.latitude) ||
    !Number.isFinite(event.longitude) ||
    event.latitude < -90 ||
    event.latitude > 90 ||
    event.longitude < -180 ||
    event.longitude > 180 ||
    typeof event.recordedAt !== "string" ||
    !Number.isFinite(Date.parse(event.recordedAt))
  ) {
    throw new Error("Tracking service sent an invalid location event.");
  }
  if (
    event.headingDeg !== undefined &&
    (typeof event.headingDeg !== "number" ||
      !Number.isFinite(event.headingDeg) ||
      event.headingDeg < 0 ||
      event.headingDeg > 360)
  ) {
    throw new Error("Tracking service sent an invalid heading.");
  }
  if (
    event.speedMps !== undefined &&
    (typeof event.speedMps !== "number" ||
      !Number.isFinite(event.speedMps) ||
      event.speedMps < 0)
  ) {
    throw new Error("Tracking service sent an invalid speed.");
  }
  if (
    event.etaAt !== undefined &&
    (typeof event.etaAt !== "string" ||
      !Number.isFinite(Date.parse(event.etaAt)))
  ) {
    throw new Error("Tracking service sent an invalid delivery ETA.");
  }
  if (
    event.routeProgress !== undefined &&
    (typeof event.routeProgress !== "number" ||
      !Number.isFinite(event.routeProgress) ||
      event.routeProgress < 0 ||
      event.routeProgress > 1)
  ) {
    throw new Error("Tracking service sent invalid route progress.");
  }
  if (
    event.remainingDistanceMeters !== undefined &&
    (typeof event.remainingDistanceMeters !== "number" ||
      !Number.isFinite(event.remainingDistanceMeters) ||
      event.remainingDistanceMeters < 0)
  ) {
    throw new Error("Tracking service sent invalid remaining distance.");
  }
  return {
    orderId: event.orderId,
    driverId: event.driverId,
    lat: event.latitude,
    lng: event.longitude,
    recordedAt: event.recordedAt,
    ...(event.headingDeg === undefined ? {} : { headingDeg: event.headingDeg }),
    ...(event.speedMps === undefined ? {} : { speedMps: event.speedMps }),
    ...(event.etaAt === undefined ? {} : { etaAt: event.etaAt }),
    ...(event.routeProgress === undefined
      ? {}
      : { routeProgress: event.routeProgress }),
    ...(event.remainingDistanceMeters === undefined
      ? {}
      : { remainingDistanceMeters: event.remainingDistanceMeters }),
  };
}

export function parseChainRouteEvent(value: unknown): {
  orderId: string;
  routes: ChainRouteMetadata;
} {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Tracking service sent invalid chained route metadata.");
  }
  const event = value as Record<string, unknown>;
  const parsePath = (path: unknown): Coordinate[] => {
    if (!Array.isArray(path) || path.length < 2) {
      throw new Error("Tracking service sent an incomplete chained route.");
    }
    return path.map((point) => {
      if (
        typeof point !== "object" ||
        point === null ||
        Array.isArray(point)
      ) {
        throw new Error("Tracking service sent invalid route coordinates.");
      }
      const coordinate = point as Record<string, unknown>;
      if (
        typeof coordinate.lat !== "number" ||
        typeof coordinate.lng !== "number" ||
        !Number.isFinite(coordinate.lat) ||
        !Number.isFinite(coordinate.lng) ||
        coordinate.lat < -90 ||
        coordinate.lat > 90 ||
        coordinate.lng < -180 ||
        coordinate.lng > 180
      ) {
        throw new Error("Tracking service sent invalid route coordinates.");
      }
      return { lat: coordinate.lat, lng: coordinate.lng };
    });
  };
  if (
    event.type !== "chain.routes" ||
    typeof event.orderId !== "string" ||
    !event.orderId ||
    typeof event.routes !== "object" ||
    event.routes === null ||
    Array.isArray(event.routes)
  ) {
    throw new Error("Tracking service sent invalid chained route metadata.");
  }
  const routes = event.routes as Record<string, unknown>;
  if (
    typeof routes.dropoffToPickupMeters !== "number" ||
    !Number.isFinite(routes.dropoffToPickupMeters) ||
    routes.dropoffToPickupMeters < 0 ||
    typeof routes.approachEtaSeconds !== "number" ||
    !Number.isFinite(routes.approachEtaSeconds) ||
    routes.approachEtaSeconds < 0 ||
    typeof routes.currentTripEtaSeconds !== "number" ||
    !Number.isFinite(routes.currentTripEtaSeconds) ||
    routes.currentTripEtaSeconds < 0
  ) {
    throw new Error("Tracking service sent invalid chained route metrics.");
  }
  return {
    orderId: event.orderId,
    routes: {
      currentTrip: parsePath(routes.currentTrip),
      approach: parsePath(routes.approach),
      dropoffToPickupMeters: routes.dropoffToPickupMeters,
      approachEtaSeconds: routes.approachEtaSeconds,
      currentTripEtaSeconds: routes.currentTripEtaSeconds,
    },
  };
}

class TrackingSocketManager {
  private socket: WebSocket | null = null;
  private readonly subscribers = new Map<string, Set<Subscriber>>();
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryAttempt = 0;
  private authenticated = false;
  private manuallyClosed = false;
  private state: TrackingConnectionState = "disconnected";
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private authenticationTimer: ReturnType<typeof setTimeout> | null = null;
  private lastPongAt = 0;
  private authRecovery: Promise<void> | null = null;
  private connectionEpoch = 0;

  subscribe(orderId: string, subscriber: Subscriber): () => void {
    const listeners = this.subscribers.get(orderId) ?? new Set<Subscriber>();
    listeners.add(subscriber);
    this.subscribers.set(orderId, listeners);
    subscriber.onState?.(this.state);
    if (this.state === "disconnected" || this.state === "error") {
      this.manuallyClosed = false;
      void this.connect();
    } else if (this.authenticated) {
      this.send({ type: "subscribe", orderId });
    }
    return () => {
      const orderListeners = this.subscribers.get(orderId);
      orderListeners?.delete(subscriber);
      if (!orderListeners?.size) {
        this.subscribers.delete(orderId);
        if (this.authenticated) this.send({ type: "unsubscribe", orderId });
      }
      if (!this.subscribers.size) this.stop();
    };
  }

  private setState(next: TrackingConnectionState): void {
    this.state = next;
    for (const listeners of this.subscribers.values()) {
      for (const subscriber of listeners) subscriber.onState?.(next);
    }
  }

  private send(message: unknown): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  private async connect(): Promise<void> {
    if (this.socket || !this.subscribers.size || this.manuallyClosed) return;
    const epoch = this.connectionEpoch;
    this.setState("connecting");
    try {
      const token = await getApiAccessToken();
      if (epoch !== this.connectionEpoch || this.manuallyClosed || !this.subscribers.size) return;
      if (!token) {
        this.setState("unauthenticated");
        return;
      }
      const socketUrl = `${socketRoot()}/v1/tracking/ws`;
      const socket = new WebSocket(socketUrl);
      this.socket = socket;
      socket.onopen = () => {
        if (this.socket !== socket || epoch !== this.connectionEpoch || this.manuallyClosed) {
          socket.close();
          return;
        }
        this.authenticationTimer = setTimeout(() => {
          if (this.socket === socket && !this.authenticated) socket.close();
        }, 10_000);
        socket.send(JSON.stringify({ type: "auth", accessToken: token }));
      };
      socket.onmessage = (message) => {
        if (typeof message.data !== "string") {
          this.setState("error");
          return;
        }
        let payload: unknown;
        try {
          payload = JSON.parse(message.data) as unknown;
        } catch {
          this.setState("error");
          return;
        }
        if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
          this.setState("error");
          return;
        }
        const event = payload as Record<string, unknown>;
        if (event.type === "authenticated") {
          this.stopAuthenticationTimeout();
          this.authenticated = true;
          this.retryAttempt = 0;
          this.lastPongAt = Date.now();
          this.startHeartbeat(socket);
          this.setState("connected");
          for (const orderId of this.subscribers.keys()) {
            this.send({ type: "subscribe", orderId });
          }
          return;
        }
        if (event.type === "subscribed") return;
        if (event.type === "pong") {
          this.lastPongAt = Date.now();
          return;
        }
        if (event.type === "chain.routes") {
          try {
            const chain = parseChainRouteEvent(payload);
            for (
              const subscriber of
              this.subscribers.get(chain.orderId) ?? []
            ) {
              subscriber.onChainRoutes?.(chain);
            }
          } catch {
            this.setState("error");
          }
          return;
        }
        if (event.type === "COURIER_AT_STORE_VERIFIED") {
          if (
            typeof event.orderId !== "string" ||
            !event.orderId ||
            event.status !== "READY_FOR_DELIVERY" ||
            typeof event.message !== "string" ||
            typeof event.recordedAt !== "string" ||
            !Number.isFinite(Date.parse(event.recordedAt))
          ) {
            this.setState("error");
            return;
          }
          const statusEvent = {
            orderId: event.orderId,
            status: event.status,
            type: "COURIER_AT_STORE_VERIFIED" as const,
            message: event.message,
            recordedAt: event.recordedAt,
          };
          for (const subscriber of this.subscribers.get(statusEvent.orderId) ?? []) {
            subscriber.onOrderStatus?.(statusEvent);
          }
          return;
        }
        if (
          event.type === "ORDER_STATE_CHANGED" ||
          event.type === "order_updated" ||
          event.type === "order.status"
        ) {
          if (
            typeof event.orderId !== "string" ||
            !event.orderId ||
            typeof event.status !== "string" ||
            !event.status ||
            (event.type === "ORDER_STATE_CHANGED" &&
              event.driverProfileId !== null &&
              (typeof event.driverProfileId !== "string" ||
                !event.driverProfileId)) ||
            typeof event.recordedAt !== "string" ||
            !Number.isFinite(Date.parse(event.recordedAt))
          ) {
            this.setState("error");
            return;
          }
          const validEtaAt =
            typeof event.etaAt === "string" &&
            Number.isFinite(Date.parse(event.etaAt))
              ? event.etaAt
              : undefined;
          const validRouteProgress =
            typeof event.routeProgress === "number" &&
            Number.isFinite(event.routeProgress) &&
            event.routeProgress >= 0 &&
            event.routeProgress <= 1
              ? event.routeProgress
              : undefined;
          const validRemainingDistance =
            typeof event.remainingDistanceMeters === "number" &&
            Number.isFinite(event.remainingDistanceMeters) &&
            event.remainingDistanceMeters >= 0
              ? event.remainingDistanceMeters
              : undefined;
          const statusEvent = {
            orderId: event.orderId,
            status: event.status,
            type: event.type as
              | "ORDER_STATE_CHANGED"
              | "order_updated"
              | "order.status",
            ...(event.type === "ORDER_STATE_CHANGED" &&
            (typeof event.driverProfileId === "string" ||
              event.driverProfileId === null)
              ? { driverProfileId: event.driverProfileId }
              : {}),
            ...(typeof event.storeStatus === "string"
              ? { storeStatus: event.storeStatus }
              : {}),
            ...(typeof event.isOnHold === "boolean"
              ? { isOnHold: event.isOnHold }
              : {}),
            ...(typeof event.driverName === "string" && event.driverName.trim()
              ? { driverName: event.driverName.trim() }
              : {}),
            ...(typeof event.vehicleType === "string" && event.vehicleType.trim()
              ? { vehicleType: event.vehicleType.trim() }
              : {}),
            ...(typeof event.serviceTier === "string" && event.serviceTier.trim()
              ? { serviceTier: event.serviceTier.trim() }
              : {}),
            ...(typeof event.licensePlate === "string" && event.licensePlate.trim()
              ? { licensePlate: event.licensePlate.trim() }
              : {}),
            ...(typeof event.fareAmd === "number" &&
            Number.isSafeInteger(event.fareAmd) &&
            event.fareAmd >= 0
              ? { fareAmd: event.fareAmd }
              : {}),
            ...(validEtaAt ? { etaAt: validEtaAt } : {}),
            ...(validRouteProgress !== undefined
              ? { routeProgress: validRouteProgress }
              : {}),
            ...(validRemainingDistance !== undefined
              ? { remainingDistanceMeters: validRemainingDistance }
              : {}),
            recordedAt: event.recordedAt,
          };
          for (const subscriber of this.subscribers.get(statusEvent.orderId) ?? []) {
            subscriber.onOrderStatus?.(statusEvent);
          }
          return;
        }
        if (event.type === "error") {
          if (event.code === "INVALID_TOKEN" || event.code === "AUTH_REQUIRED") {
            void this.refreshAndReconnect();
          } else {
            this.setState("error");
          }
          return;
        }
        try {
          const location = parseDriverLocationEvent(payload);
          for (const subscriber of this.subscribers.get(location.orderId) ?? []) {
            subscriber.onLocation(location);
          }
        } catch {
          this.setState("error");
        }
      };
      socket.onerror = () => {
        if (this.socket === socket) {
          this.setState("error");
          socket.close();
        }
      };
      socket.onclose = () => {
        if (this.socket !== socket) return;
        this.socket = null;
        this.authenticated = false;
        this.stopHeartbeat();
        this.stopAuthenticationTimeout();
        if (this.manuallyClosed || !this.subscribers.size) {
          this.setState("disconnected");
          return;
        }
        this.scheduleReconnect();
      };
    } catch {
      this.setState("error");
      this.scheduleReconnect();
    }
  }

  private async refreshAndReconnect(): Promise<void> {
    if (this.authRecovery) return this.authRecovery;
    const epoch = this.connectionEpoch;
    this.authRecovery = (async () => {
      this.stopHeartbeat();
      this.stopAuthenticationTimeout();
      const socket = this.socket;
      this.socket = null;
      this.authenticated = false;
      socket?.close();
      try {
        await refreshApiAccessToken();
        if (epoch !== this.connectionEpoch || this.manuallyClosed || !this.subscribers.size) {
          this.setState("disconnected");
          return;
        }
        this.scheduleReconnect(0);
      } catch {
        if (epoch !== this.connectionEpoch || this.manuallyClosed) {
          this.setState("disconnected");
          return;
        }
        this.setState("unauthenticated");
      } finally {
        this.authRecovery = null;
      }
    })();
    return this.authRecovery;
  }

  private scheduleReconnect(delay?: number): void {
    if (this.retryTimer || this.manuallyClosed || !this.subscribers.size) return;
    const wait =
      delay ??
      Math.min(500 * 2 ** this.retryAttempt, 15_000) +
        Math.floor(Math.random() * 250);
    this.retryAttempt += 1;
    this.setState("disconnected");
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connect();
    }, wait);
  }

  private startHeartbeat(socket: WebSocket): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.socket !== socket || !this.authenticated) return;
      if (Date.now() - this.lastPongAt > 15_000) {
        socket.close();
        return;
      }
      this.send({ type: "ping" });
    }, 5_000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  private stopAuthenticationTimeout(): void {
    if (this.authenticationTimer) clearTimeout(this.authenticationTimer);
    this.authenticationTimer = null;
  }

  private stop(): void {
    this.manuallyClosed = true;
    this.authenticated = false;
    this.retryAttempt = 0;
    this.stopHeartbeat();
    this.stopAuthenticationTimeout();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.socket?.close();
    this.socket = null;
    this.setState("disconnected");
  }

  disconnectAndClear(): void {
    this.connectionEpoch += 1;
    this.authRecovery = null;
    this.stop();
    this.subscribers.clear();
  }
}

export const trackingSocket = new TrackingSocketManager();

export function disconnectTrackingSocket(): void {
  trackingSocket.disconnectAndClear();
}

export function subscribeToDriverLocation(
  orderId: string,
  onLocation: LocationListener,
  onState?: StateListener,
  onChainRoutes?: ChainRouteListener,
  onOrderStatus?: OrderStatusListener,
): () => void {
  if (!orderId.trim()) throw new Error("Tracking order ID is required.");
  return trackingSocket.subscribe(orderId, {
    onLocation,
    ...(onState ? { onState } : {}),
    ...(onChainRoutes ? { onChainRoutes } : {}),
    ...(onOrderStatus ? { onOrderStatus } : {}),
  });
}

export function subscribeToOrderStatus(
  orderId: string,
  onOrderStatus: OrderStatusListener,
  onState?: StateListener,
): () => void {
  return subscribeToDriverLocation(orderId, () => undefined, onState, undefined, onOrderStatus);
}
