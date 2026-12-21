import { API_BASE_URL, WS_BASE_URL } from "@/config";
import { getAuthEpoch, getAuthState, noteGuestSessionToken } from "@/services/authState";
import {
  ApiError,
  api,
  clearApiAccessToken,
  getApiInstallId,
  getApiAccessToken,
  registerGuestSessionRecovery,
  setApiAccessToken,
} from "@/services/api";
import { AuthRequiredError, requireSignIn } from "@/services/authGuard";
import { requireE164Phone } from "@/services/phoneNumber";
import {
  assertServiceAvailable,
  maintenanceServiceForBooking,
} from "@/services/promotions";
import type {
  Coordinate,
  Driver,
  RequestStatus,
  RideOptions,
  RouteQuote,
  ServiceType,
  TrafficSegment,
  VehicleServiceTier,
  VonixPlace,
} from "@/type";

type BookingResponse = {
  requestId: string;
  status: "matching";
  fareAmd?: number;
  welcomeDiscountAmd?: number;
};

export type BookingRequest = {
  service: ServiceType;
  origin: VonixPlace;
  destination: VonixPlace;
  stops?: VonixPlace[];
  rideOptions?: RideOptions;
  quoteId: string;
  paymentMethod: "cash" | "card" | "business";
  vehicleOptionId?: string;
  deliveryDetails?: DeliveryBookingDetails;
  scheduledPickupAt?: string;
  /** Appended cleanly inside pickupLabel / dropoffLabel within strict backend limits. */
  pickupNote?: string;
  dropoffNote?: string;
  promoCode?: string;
};

export type DeliveryBookingDetails =
  | {
      service: "moped";
      packageType: "envelope" | "small_box" | "thermal_bag";
      packageWeightKg?: number;
      packageDimensionsCm?: {
        length: number;
        width: number;
        height: number;
      };
      recipientName: string;
      recipientPhone: string;
      apartment: string;
      doorToDoor: boolean;
      prohibitedGoodsConfirmed?: boolean;
    }
  | {
      service: "cargo";
      vehicleClass: "small_van" | "medium_truck" | "heavy_mover";
      movers: 0 | 1 | 2;
      packingMaterials: boolean;
      addOnFareAmd: number;
      contactName: string;
      contactPhone: string;
      scope: "inCity" | "intercity" | "pickupPoints";
      floor: string;
      entrance: string;
      freightElevator: boolean;
    };

export type MopedCapacityDetails = Pick<
    Extract<DeliveryBookingDetails, { service: "moped" }>,
    "packageType" | "packageWeightKg" | "packageDimensionsCm"
>;

export type CargoQuoteDetails = Pick<
  Extract<DeliveryBookingDetails, { service: "cargo" }>,
  "vehicleClass" | "movers" | "packingMaterials"
>;

export type VonixCoinWallet = {
  balanceCoins: number;
  currency: "AMD";
  expiryPolicy: string;
};

export async function getVonixCoinWallet(): Promise<VonixCoinWallet> {
  const result = await api.get<unknown>("/loyalty/coins");
  if (
    typeof result !== "object" ||
    result === null ||
    !("balanceCoins" in result) ||
    typeof result.balanceCoins !== "number" ||
    !Number.isSafeInteger(result.balanceCoins) ||
    result.balanceCoins < 0 ||
    !("currency" in result) ||
    result.currency !== "AMD" ||
    !("expiryPolicy" in result) ||
    typeof result.expiryPolicy !== "string"
  ) {
    throw new Error("Vonix API returned an invalid coin wallet.");
  }
  return {
    balanceCoins: result.balanceCoins,
    currency: result.currency,
    expiryPolicy: result.expiryPolicy,
  };
}

export type VonixPointsSummary = {
  balanceCoins: number;
  lifetimeEarnedCoins: number;
  completedOrders: number;
  earnRatePercent: number;
  signupBonusCoins: number;
  coinLifetimeDays: number;
  nextMilestone: {
    ordersRequired: number;
    completedOrders: number;
    milestoneSize: number;
  };
  nextExpiry: { coins: number; expiresAt: string | null } | null;
};

export async function getVonixPointsSummary(): Promise<VonixPointsSummary> {
  const result = await api.get<unknown>("/loyalty/summary");
  if (
    typeof result !== "object" ||
    result === null ||
    typeof (result as VonixPointsSummary).balanceCoins !== "number" ||
    typeof (result as VonixPointsSummary).completedOrders !== "number" ||
    typeof (result as VonixPointsSummary).nextMilestone !== "object"
  ) {
    throw new Error("Vonix API returned an invalid points summary.");
  }
  return result as VonixPointsSummary;
}

export type AvailableVehicleOption = {
  id: string;
  driverName: string;
  driverPhotoUrl?: string;
  vehiclePhotoUrl?: string;
  smoothRidePercent: number;
  vehicle: string;
  etaMinutes: number;
  fareAmd: number;
};

export type NearbyMerchant = {
  id: string;
  name: string;
  category: "FOOD" | "GROCERY" | "PHARMACY" | "BEAUTY" | "SHOP";
  address: string;
  location: Coordinate;
  distanceMeters: number;
  completedOrders: number;
};

export type RideFareClass =
  | "start"
  | "comfort"
  | "comfort_plus"
  | "electro"
  | "multi_place"
  | "business";

const requestStatuses: readonly RequestStatus[] = [
  "matching",
  "driver_assigned",
  "en_route",
  "in_progress",
  "completed",
  "cancelled",
  "failed",
];

function isRequestStatus(value: unknown): value is RequestStatus {
  return requestStatuses.some((status) => status === value);
}

function apiBaseUrl(): string {
  if (!API_BASE_URL) {
    throw new Error(
      "Vonix API is not configured. Set EXPO_PUBLIC_API_BASE_URL to your Vonix API URL."
    );
  }
  return API_BASE_URL.replace(/\/+$/, "");
}

function validateScheduledPickup(scheduledPickupAt?: string): void {
  if (
    scheduledPickupAt !== undefined &&
    (!Number.isFinite(Date.parse(scheduledPickupAt)) ||
      Date.parse(scheduledPickupAt) <= Date.now())
  ) {
    throw new Error("Scheduled pickup time must be a valid future date.");
  }
}

async function parseResponse<T>(
  response: Response,
  parse: (body: unknown) => T
): Promise<T> {
  if (!response.ok) {
    let message = `Vonix API returned ${response.status}.`;
    try {
      const body: unknown = await response.json();
      if (
        typeof body === "object" &&
        body !== null &&
        "message" in body &&
        typeof body.message === "string"
      ) {
        message = body.message;
      }
    } catch {
      // Keep the HTTP status message when the server has no JSON error body.
    }
    throw new Error(message);
  }
  return parse(await response.json());
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Vonix API returned an invalid ${label}.`);
  }
  return value as Record<string, unknown>;
}

function positiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function parseAvailableVehicle(value: unknown): AvailableVehicleOption {
  const option = asRecord(value, "vehicle option");
  let photoUrl: URL | null = null;
  let vehiclePhotoUrl: URL | null = null;
  if (typeof option.driverPhotoUrl === "string") {
    try {
      photoUrl = new URL(option.driverPhotoUrl);
    } catch {
      throw new Error("Vonix API returned an invalid driver photo URL.");
    }
  }
  if (option.vehiclePhotoUrl !== undefined) {
    if (typeof option.vehiclePhotoUrl !== "string") {
      throw new Error("Vonix API returned an invalid vehicle photo URL.");
    }
    try {
      vehiclePhotoUrl = new URL(option.vehiclePhotoUrl);
    } catch {
      throw new Error("Vonix API returned an invalid vehicle photo URL.");
    }
    if (vehiclePhotoUrl.protocol !== "https:") {
      throw new Error("Vonix API returned an invalid vehicle photo URL.");
    }
  }
  if (
    typeof option.id !== "string" ||
    option.id.length === 0 ||
    typeof option.driverName !== "string" ||
    option.driverName.trim().length === 0 ||
    (option.driverPhotoUrl !== undefined &&
      (!photoUrl || photoUrl.protocol !== "https:")) ||
    typeof option.smoothRidePercent !== "number" ||
    !Number.isInteger(option.smoothRidePercent) ||
    option.smoothRidePercent < 0 ||
    option.smoothRidePercent > 100 ||
    typeof option.vehicle !== "string" ||
    option.vehicle.trim().length === 0 ||
    !positiveNumber(option.etaMinutes) ||
    !Number.isInteger(option.etaMinutes) ||
    !positiveNumber(option.fareAmd)
  ) {
    throw new Error("Vonix API returned an invalid vehicle option.");
  }
  return {
    id: option.id,
    driverName: option.driverName,
    ...(photoUrl ? { driverPhotoUrl: photoUrl.toString() } : {}),
    ...(vehiclePhotoUrl
      ? { vehiclePhotoUrl: vehiclePhotoUrl.toString() }
      : {}),
    smoothRidePercent: option.smoothRidePercent,
    vehicle: option.vehicle,
    etaMinutes: option.etaMinutes,
    fareAmd: option.fareAmd,
  };
}

export function parseAvailableVehicles(body: unknown): AvailableVehicleOption[] {
  const result = asRecord(body, "vehicle search");
  if (!Array.isArray(result.options)) {
    throw new Error("Vonix API returned an invalid vehicle search.");
  }
  return result.options.map(parseAvailableVehicle);
}

function parseTrafficSegments(
  value: unknown,
): RouteQuote["trafficSegments"] {
  if (!Array.isArray(value)) return undefined;
  const segments = value.flatMap((item) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      return [];
    }
    const record = item as Record<string, unknown>;
    const coords = record.coords;
    const congestion = record.congestion;
    if (
      !Array.isArray(coords) ||
      (congestion !== "low" &&
        congestion !== "moderate" &&
        congestion !== "heavy")
    ) {
      return [];
    }
    const pairs = coords.filter(
      (pair): pair is [number, number] =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        typeof pair[0] === "number" &&
        typeof pair[1] === "number" &&
        Number.isFinite(pair[0]) &&
        Number.isFinite(pair[1]),
    );
    return pairs.length >= 2
      ? [{ coords: pairs, congestion: congestion as TrafficSegment["congestion"] }]
      : [];
  });
  return segments.length ? segments : undefined;
}

function parseQuote(body: unknown): RouteQuote {
  const quote = asRecord(body, "route quote");
  if (
    quote.welcomeDiscountAmd !== undefined &&
    (typeof quote.welcomeDiscountAmd !== "number" ||
      !Number.isSafeInteger(quote.welcomeDiscountAmd) ||
      quote.welcomeDiscountAmd < 0 ||
      quote.welcomeDiscountAmd > 1_000)
  ) {
    throw new Error("Vonix API returned an invalid welcome promotion.");
  }
  if (
    typeof quote.id !== "string" ||
    !quote.id ||
    !positiveNumber(quote.distanceMeters) ||
    !positiveNumber(quote.durationSeconds) ||
    !positiveNumber(quote.fareAmd) ||
    (quote.etaMinutes !== undefined &&
      (typeof quote.etaMinutes !== "number" ||
        !Number.isInteger(quote.etaMinutes) ||
        quote.etaMinutes < 0)) ||
    (quote.estimatedFare !== undefined &&
      typeof quote.estimatedFare !== "boolean") ||
    (quote.platformCommissionAmd !== undefined &&
      !positiveNumber(quote.platformCommissionAmd)) ||
    (quote.driverEarningsAmd !== undefined &&
      !positiveNumber(quote.driverEarningsAmd)) ||
    (quote.trafficDelaySeconds !== undefined &&
      (typeof quote.trafficDelaySeconds !== "number" ||
        !Number.isFinite(quote.trafficDelaySeconds) ||
        quote.trafficDelaySeconds < 0)) ||
    (quote.surgeMultiplier !== undefined &&
      (typeof quote.surgeMultiplier !== "number" ||
        !Number.isFinite(quote.surgeMultiplier) ||
        quote.surgeMultiplier <= 0)) ||
    (quote.dispatchCapacity !== undefined &&
      quote.dispatchCapacity !== "standard" &&
      quote.dispatchCapacity !== "car" &&
      quote.dispatchCapacity !== "moped" &&
      quote.dispatchCapacity !== "cargo") ||
    !Array.isArray(quote.routeCoordinates)
  ) {
    throw new Error("Vonix API returned an invalid route quote.");
  }

  const route = quote.routeCoordinates.map((point): Coordinate => {
    if (
      !Array.isArray(point) ||
      point.length !== 2 ||
      typeof point[0] !== "number" ||
      typeof point[1] !== "number" ||
      !Number.isFinite(point[0]) ||
      !Number.isFinite(point[1]) ||
      point[0] < -180 ||
      point[0] > 180 ||
      point[1] < -90 ||
      point[1] > 90
    ) {
      throw new Error("Vonix API returned invalid route coordinates.");
    }
    return { lng: point[0], lat: point[1] };
  });
  if (route.length < 2) {
    throw new Error("Vonix API returned a route with fewer than two points.");
  }

  const trafficSegments = parseTrafficSegments(quote.trafficSegments);
  return {
    id: quote.id,
    ...(quote.dispatchCapacity === undefined
      ? {}
      : { dispatchCapacity: quote.dispatchCapacity }),
    distanceMeters: quote.distanceMeters,
    durationSeconds: quote.durationSeconds,
    ...(quote.etaMinutes === undefined ? {} : { etaMinutes: quote.etaMinutes }),
    ...(quote.estimatedFare === undefined
      ? {}
      : { estimatedFare: quote.estimatedFare }),
    ...(quote.trafficDelaySeconds === undefined
      ? {}
      : { trafficDelaySeconds: quote.trafficDelaySeconds }),
    ...(quote.surgeMultiplier === undefined
      ? {}
      : { surgeMultiplier: quote.surgeMultiplier }),
    fareAmd: quote.fareAmd,
    ...(typeof quote.welcomeDiscountAmd === "number"
      ? { welcomeDiscountAmd: quote.welcomeDiscountAmd }
      : {}),
    ...(positiveNumber(quote.promoDiscountAmd)
      ? { promoDiscountAmd: quote.promoDiscountAmd }
      : {}),
    ...(typeof quote.promoCode === "string"
      ? { promoCode: quote.promoCode }
      : {}),
    ...(quote.platformCommissionAmd === undefined
      ? {}
      : { platformCommissionAmd: quote.platformCommissionAmd }),
    ...(quote.driverEarningsAmd === undefined
      ? {}
      : { driverEarningsAmd: quote.driverEarningsAmd }),
    ...(trafficSegments === undefined ? {} : { trafficSegments }),
    route,
  };
}

export async function requestRouteQuote(
  service: ServiceType,
  origin: VonixPlace,
  destination: VonixPlace,
  signal: AbortSignal,
  scheduledPickupAt?: string,
  rideClass: RideFareClass = "start",
  stops: VonixPlace[] = [],
  deliveryCapacity?: MopedCapacityDetails,
  promoCode?: string,
  cargoDetails?: CargoQuoteDetails,
): Promise<RouteQuote> {
  validateScheduledPickup(scheduledPickupAt);
  // The hosted API can sleep between requests; without a deadline a hung
  // socket leaves the fare card on "Calculating…" forever.
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error("Route quote request timed out.")),
    25_000,
  );
  const forwardAbort = () => controller.abort(signal.reason);
  if (signal.aborted) controller.abort(signal.reason);
  else signal.addEventListener("abort", forwardAbort, { once: true });
  let quote: unknown;
  try {
    await ensureCustomerSession();
    quote = await api.post<unknown>("/routes/quote", {
      service,
      origin: origin.location,
      ...(stops.length
        ? { stops: stops.map((stop) => stop.location) }
        : {}),
      destination: destination.location,
      ...(service === "taxi" ? { rideClass } : {}),
      ...(service === "moped" && deliveryCapacity
        ? { deliveryCapacity }
        : {}),
      ...(service === "cargo" && cargoDetails
        ? { cargoDetails }
        : {}),
      ...(promoCode?.trim()
        ? { promoCode: promoCode.trim().toUpperCase() }
        : {}),
      ...(scheduledPickupAt ? { scheduledPickupAt } : {}),
    }, {
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", forwardAbort);
  }
  return parseQuote(quote);
}

export async function createBooking(
  booking: BookingRequest
): Promise<BookingResponse> {
  assertServiceAvailable(maintenanceServiceForBooking(booking.service));
  const returnTo =
    booking.service === "taxi"
      ? "/ride-selection"
      : booking.service === "moped"
        ? "/moped"
        : "/cargo";
  if (
    !(await requireSignIn({
      type: "ride",
      returnTo,
      context: booking.origin.description,
    }))
  ) {
    throw new AuthRequiredError();
  }
  validateScheduledPickup(booking.scheduledPickupAt);
  const deliveryDetails = booking.deliveryDetails?.service === "moped"
    ? {
        ...booking.deliveryDetails,
        recipientPhone: requireE164Phone(booking.deliveryDetails.recipientPhone),
      }
    : booking.deliveryDetails;
  const rideOptions = booking.rideOptions
    ? {
        ...booking.rideOptions,
        passengerPhone: booking.rideOptions.passengerPhone
          ? requireE164Phone(booking.rideOptions.passengerPhone)
          : "",
      }
    : undefined;
  const request = {
    service: booking.service,
    origin: booking.origin.location,
    ...(booking.stops?.length
      ? {
          stops: booking.stops.map((stop) => ({
            location: stop.location,
            label: bookingLabel(stop.description, "stop"),
          })),
        }
      : {}),
    destination: booking.destination.location,
    pickupLabel: bookingLabel(
      booking.pickupNote?.trim()
        ? `${booking.origin.description} · ${booking.pickupNote.trim()}`
        : booking.origin.description,
      "pickup",
    ),
    dropoffLabel: bookingLabel(
      booking.dropoffNote?.trim()
        ? `${booking.destination.description} · ${booking.dropoffNote.trim()}`
        : booking.destination.description,
      "drop-off",
    ),
    quoteId: booking.quoteId,
    paymentMethod: booking.paymentMethod,
    ...(booking.promoCode?.trim()
      ? { promoCode: booking.promoCode.trim().toUpperCase() }
      : {}),
    ...(booking.vehicleOptionId
      ? { vehicleOptionId: booking.vehicleOptionId }
      : {}),
    ...(deliveryDetails
      ? { deliveryDetails }
      : {}),
    ...(booking.scheduledPickupAt
      ? { scheduledPickupAt: booking.scheduledPickupAt }
      : {}),
    ...(rideOptions
      ? { rideOptions }
      : {}),
  };
  await ensureCustomerSession();
  try {
    return await api.post<BookingResponse>("/requests", request, {
      headers: { "X-Idempotency-Key": booking.quoteId },
    });
  } catch (cause) {
    if (!(cause instanceof ApiError) || cause.status !== 401) throw cause;
    await clearApiAccessToken();
    await ensureCustomerSession();
    return api.post<BookingResponse>("/requests", request, {
      headers: { "X-Idempotency-Key": booking.quoteId },
    });
  }
}

export async function submitRideReview(input: {
  requestId: string;
  rating: number;
  tipAmd: number;
  tags: string[];
  comment?: string;
}): Promise<void> {
  if (
    !Number.isInteger(input.rating) ||
    input.rating < 1 ||
    input.rating > 5 ||
    !Number.isInteger(input.tipAmd) ||
    input.tipAmd < 0 ||
    input.tipAmd > 1_000_000 ||
    input.tags.length > 8
  ) {
    throw new Error("Ride rating details are invalid.");
  }
  const comment = [input.comment?.trim(), ...input.tags]
    .filter((value): value is string => Boolean(value))
    .join(" · ")
    .slice(0, 1000);
  if (
    !(await requireSignIn({ type: "review", returnTo: "/activity" }))
  ) {
    throw new AuthRequiredError();
  }
  await api.post(
    `/orders/${encodeURIComponent(input.requestId)}/reviews`,
    {
      subject: "driver",
      rating: input.rating,
      tipAmd: input.tipAmd,
      ...(comment ? { comment } : {}),
    },
  );
}

export async function submitFoodOrderFeedback(input: {
  orderId: string;
  deliveryRating: number;
  merchantRating: number;
}): Promise<void> {
  if (
    !Number.isInteger(input.deliveryRating) ||
    input.deliveryRating < 1 ||
    input.deliveryRating > 5 ||
    !Number.isInteger(input.merchantRating) ||
    input.merchantRating < 1 ||
    input.merchantRating > 5
  ) {
    throw new Error("Food order feedback ratings must be between one and five.");
  }
  if (
    !(await requireSignIn({ type: "review", returnTo: "/activity" }))
  ) {
    throw new AuthRequiredError();
  }
  await api.post(
    `/orders/${encodeURIComponent(input.orderId)}/feedback`,
    {
      deliveryRating: input.deliveryRating,
      merchantRating: input.merchantRating,
    },
  );
}

function bookingLabel(
  value: string,
  target: "pickup" | "drop-off" | "stop",
): string {
  const label = value
    .replace(/[\u0000-\u001f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200)
    .trim();
  if (!label) {
    throw new Error(`Choose a valid ${target} address before booking.`);
  }
  return label;
}

let guestSessionInFlight: Promise<void> | null = null;

async function ensureCustomerSession(): Promise<void> {
  if (await getApiAccessToken()) return;
  if (!guestSessionInFlight) {
    const startEpoch = getAuthEpoch();
    guestSessionInFlight = api
      .post<{ accessToken: string }>("/auth/guest", {}, {
        authenticated: false,
        retryOnUnauthorized: false,
      })
      .then(async (session) => {
        if (getAuthEpoch() !== startEpoch) {
          return;
        }
        if (
          typeof session.accessToken !== "string" ||
          session.accessToken.length < 16
        ) {
          throw new Error("Vonix guest session response was invalid.");
        }
        await setApiAccessToken(session.accessToken);
        await noteGuestSessionToken();
      })
      .finally(() => {
        guestSessionInFlight = null;
      });
  }
  await guestSessionInFlight;
}

// Guest JWTs are short-lived and cannot refresh. When one expires mid-session
// the API layer asks us to mint a replacement silently — guests never see a
// "Session expired" error for a session they never created.
registerGuestSessionRecovery({
  // During "loading" the state defaults to isGuest:true before /auth/me
  // proves the account type — never mint a guest token over a possible
  // signed-in session in that window.
  isGuestSession: () => {
    const auth = getAuthState();
    return auth.status !== "loading" && auth.isGuest;
  },
  recover: async () => {
    await clearApiAccessToken();
    await ensureCustomerSession();
    return Boolean(await getApiAccessToken());
  },
});

const orderStatusToRequestStatus: Record<string, RequestStatus> = {
  REQUESTED: "matching",
  MATCHING: "matching",
  SEARCHING: "matching",
  SEARCHING_DRIVER: "matching",
  FINDING: "matching",
  ACCEPTED: "driver_assigned",
  ASSIGNED: "driver_assigned",
  DRIVER_ASSIGNED: "driver_assigned",
  EN_ROUTE: "en_route",
  DRIVER_EN_ROUTE: "en_route",
  ARRIVING: "en_route",
  ON_THE_WAY: "en_route",
  HEADING_TO_PICKUP: "en_route",
  ARRIVED_AT_PICKUP: "en_route",
  ARRIVED: "en_route",
  DRIVER_ARRIVED: "en_route",
  PREPARING: "en_route",
  READY_FOR_PICKUP: "en_route",
  READY_FOR_DELIVERY: "en_route",
  PICKED_UP: "in_progress",
  STARTED: "in_progress",
  ON_TRIP: "in_progress",
  IN_PROGRESS: "in_progress",
  IN_TRANSIT: "in_progress",
  ON_THE_WAY_TO_DESTINATION: "in_progress",
  DELIVERED: "completed",
  COMPLETED: "completed",
  FINISHED: "completed",
  DONE: "completed",
  CANCELLED: "cancelled",
  CANCELED: "cancelled",
  FAILED: "failed",
};

export function requestStatusForOrderStatus(
  status: string,
): RequestStatus | null {
  const normalized = status
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
  return orderStatusToRequestStatus[normalized] ?? null;
}

type BookingStatusResult = {
  status: RequestStatus;
  driver: Driver | null;
  location: Coordinate | null;
};

const bookingStatusRequests = new Map<
  string,
  Promise<BookingStatusResult>
>();

export function getBookingStatus(
  requestId: string,
  options: { fresh?: boolean } = {},
): Promise<BookingStatusResult> {
  const pendingRequest = options.fresh
    ? undefined
    : bookingStatusRequests.get(requestId);
  if (pendingRequest) return pendingRequest;

  const request = (async (): Promise<BookingStatusResult> => {
    const result = await api.get<{
      order: {
        status: string;
        driver: null | {
          userId: string;
          vehicleType: string | null;
          serviceTier: VehicleServiceTier | null;
          vehicleMake?: string | null;
          vehicleModel?: string | null;
          vehicleYear?: number | null;
          vehicleColor?: string | null;
          vehicleRegistration: string | null;
          latitude: number | null;
          longitude: number | null;
          rating: number;
          fullName?: string | null;
          phone?: string | null;
          vehicleMakeModel?: string | null;
          plateNumber?: string | null;
          user: { firstName: string; lastName: string; phone?: string | null };
        };
      };
    }>(`/orders/${encodeURIComponent(requestId)}`);
    const status = requestStatusForOrderStatus(result.order.status);
    if (!status) {
      throw new Error("Vonix returned an unknown ride request status.");
    }
    const assignedDriver = result.order.driver;
    if (!assignedDriver) return { status, driver: null, location: null };
    const { latitude, longitude } = assignedDriver;
    const { firstName, lastName } = assignedDriver.user;
    if (
      (latitude === null) !== (longitude === null) ||
      (latitude !== null &&
        (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) ||
      (longitude !== null &&
        (!Number.isFinite(longitude) ||
          longitude < -180 ||
          longitude > 180))
    ) {
      throw new Error("Vonix returned an invalid driver location.");
    }
    if (
      typeof firstName !== "string" ||
      typeof lastName !== "string" ||
      (assignedDriver.vehicleRegistration !== null &&
        typeof assignedDriver.vehicleRegistration !== "string") ||
      (assignedDriver.vehicleMake != null && typeof assignedDriver.vehicleMake !== "string") ||
      (assignedDriver.vehicleModel != null && typeof assignedDriver.vehicleModel !== "string") ||
      (assignedDriver.vehicleYear != null &&
        (typeof assignedDriver.vehicleYear !== "number" ||
          !Number.isInteger(assignedDriver.vehicleYear))) ||
      (assignedDriver.vehicleColor != null && typeof assignedDriver.vehicleColor !== "string") ||
      (assignedDriver.plateNumber != null && typeof assignedDriver.plateNumber !== "string") ||
      (assignedDriver.vehicleMakeModel != null && typeof assignedDriver.vehicleMakeModel !== "string") ||
      (assignedDriver.phone != null && typeof assignedDriver.phone !== "string") ||
      (assignedDriver.user.phone != null && typeof assignedDriver.user.phone !== "string") ||
      !Number.isFinite(assignedDriver.rating) ||
      (assignedDriver.vehicleType !== null &&
        !assignedDriver.vehicleType.trim())
    ) {
      throw new Error("Vonix returned invalid assigned-driver details.");
    }
    const name = `${firstName} ${lastName}`.trim();
    if (!name) {
      throw new Error("Vonix returned invalid assigned-driver details.");
    }
    const vehicleParts = [
      [assignedDriver.vehicleYear, assignedDriver.vehicleMake, assignedDriver.vehicleModel]
        .filter((v) => v != null && String(v).trim() !== "")
        .join(" "),
      assignedDriver.vehicleColor,
      assignedDriver.vehicleRegistration,
    ].filter((v) => typeof v === "string" && v.trim() !== "");
    const vehicleLabel =
      vehicleParts.length > 0
        ? vehicleParts.join(" · ")
        : (assignedDriver.vehicleType ?? "Vehicle details unavailable");
    const plateNumber =
      typeof assignedDriver.plateNumber === "string" &&
      assignedDriver.plateNumber.trim() !== ""
        ? assignedDriver.plateNumber
        : assignedDriver.vehicleRegistration;
    const vehicleMakeModel =
      typeof assignedDriver.vehicleMakeModel === "string" &&
      assignedDriver.vehicleMakeModel.trim() !== ""
        ? assignedDriver.vehicleMakeModel
        : null;
    return {
      status,
      driver: {
        id: assignedDriver.userId,
        name,
        vehicle: vehicleLabel,
        vehicleRegistration: assignedDriver.vehicleRegistration,
        vehicleMakeModel,
        vehicleColor:
          typeof assignedDriver.vehicleColor === "string" &&
          assignedDriver.vehicleColor.trim() !== ""
            ? assignedDriver.vehicleColor
            : null,
        plateNumber,
        phone:
          typeof assignedDriver.phone === "string" &&
          assignedDriver.phone.trim() !== ""
            ? assignedDriver.phone
            : typeof assignedDriver.user.phone === "string" &&
                assignedDriver.user.phone.trim() !== ""
              ? assignedDriver.user.phone
              : null,
        rating: assignedDriver.rating,
        serviceTier: parseServiceTier(assignedDriver.serviceTier),
      },
      location:
        latitude === null || longitude === null
          ? null
          : { lat: latitude, lng: longitude },
    };
  })();
  bookingStatusRequests.set(requestId, request);
  void request.then(
    () => {
      if (bookingStatusRequests.get(requestId) === request) {
        bookingStatusRequests.delete(requestId);
      }
    },
    () => {
      if (bookingStatusRequests.get(requestId) === request) {
        bookingStatusRequests.delete(requestId);
      }
    },
  );
  return request;
}

const MERCHANT_ORDER_TYPES = new Set([
  "FOOD_DELIVERY",
  "GROCERY_PICKUP",
  "PHARMA_PRESCRIPTION",
]);

export async function getOrderType(orderId: string): Promise<string | null> {
  const result = await api.get<{ order?: { type?: unknown } }>(
    `/orders/${encodeURIComponent(orderId)}`,
  );
  const type = result?.order?.type;
  return typeof type === "string" ? type : null;
}

export function isMerchantOrderType(type: string | null): boolean {
  return type !== null && MERCHANT_ORDER_TYPES.has(type);
}

function parseServiceTier(value: unknown): VehicleServiceTier | null {
  if (value === null || value === undefined) return null;
  if (
    value === "START" ||
    value === "COMFORT" ||
    value === "BUSINESS" ||
    value === "MOPED_EXPRESS" ||
    value === "CARGO" ||
    value === "FOOD_DELIVERY" ||
    value === "GROCERY" ||
    value === "PHARMACY"
  ) {
    return value;
  }
  throw new Error("Vonix returned an unknown driver service tier.");
}

export async function requestAvailableVehicles(input: {
  service: ServiceType;
  origin: VonixPlace;
  destination: VonixPlace;
  quoteId: string;
  scheduledPickupAt?: string;
  signal?: AbortSignal;
}): Promise<AvailableVehicleOption[]> {
  const response = await fetch(`${apiBaseUrl()}/v1/dispatch/options`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Vonix-Install-Id": await getApiInstallId(),
    },
    body: JSON.stringify({
      service: input.service,
      origin: input.origin.location,
      destination: input.destination.location,
      quoteId: input.quoteId,
      ...(input.scheduledPickupAt
        ? { scheduledPickupAt: input.scheduledPickupAt }
        : {}),
    }),
    signal: input.signal,
  });
  return parseResponse(response, parseAvailableVehicles);
}

export async function getNearbyMerchants(
  center: Coordinate,
  signal?: AbortSignal,
): Promise<NearbyMerchant[]> {
  const params = new URLSearchParams({
    lat: String(center.lat),
    lng: String(center.lng),
  });
  const response = await api.get<{ merchants: unknown }>(
    `/merchants/nearby?${params.toString()}`,
    { authenticated: false, retryOnUnauthorized: false, signal },
  );
  if (!Array.isArray(response.merchants)) {
    throw new Error("Vonix API returned invalid nearby merchants.");
  }
  return response.merchants.map((entry) => {
    const merchant = asRecord(entry, "nearby merchant");
    if (
      typeof merchant.id !== "string" ||
      !merchant.id ||
      typeof merchant.name !== "string" ||
      !merchant.name.trim() ||
      (merchant.category !== "FOOD" &&
        merchant.category !== "GROCERY" &&
        merchant.category !== "PHARMACY" &&
        merchant.category !== "BEAUTY" &&
        merchant.category !== "SHOP") ||
      typeof merchant.address !== "string" ||
      !positiveNumber(merchant.distanceMeters) ||
      typeof merchant.completedOrders !== "number" ||
      !Number.isSafeInteger(merchant.completedOrders) ||
      merchant.completedOrders < 0
    ) {
      throw new Error("Vonix API returned an invalid nearby merchant.");
    }
    return {
      id: merchant.id,
      name: merchant.name,
      category: merchant.category,
      address: merchant.address,
      location: parseCoordinate(merchant.location),
      distanceMeters: merchant.distanceMeters,
      completedOrders: merchant.completedOrders,
    };
  });
}

export async function cancelBooking(requestId: string): Promise<void> {
  await api.delete(`/requests/${encodeURIComponent(requestId)}`);
}

const TERMINAL_ORDER_STATUSES = new Set([
  "COMPLETED",
  "DELIVERED",
  "CANCELLED",
  "FAILED",
]);

/** Fetch the live server status for an order/request. Returns null when
 *  the order is not visible to this account (e.g. already purged). */
export async function fetchOrderStatus(orderId: string): Promise<string | null> {
  const payload = await api.get<unknown>(
    `/orders/${encodeURIComponent(orderId)}`,
  );
  const record = asRecord(payload, "order status response");
  const order = asRecord(record.order, "order");
  return typeof order.status === "string" ? order.status : null;
}

export function isTerminalOrderStatus(status: string | null): boolean {
  return status !== null && TERMINAL_ORDER_STATUSES.has(status);
}

const RIDE_ORDER_TYPES = new Set(["RIDE", "EXPRESS_MOPED", "CARGO"]);

/** Cancel any customer order: rides go through the ride-request endpoint,
 *  store/merchant orders through the unified order cancellation endpoint. */
export async function cancelCustomerOrder(
  orderId: string,
  type: string,
): Promise<void> {
  if (
    !(await requireSignIn({
      type: "orders",
      returnTo: "/(tabs)/activity",
      context: orderId,
    }))
  ) {
    throw new AuthRequiredError();
  }
  if (RIDE_ORDER_TYPES.has(type)) {
    await cancelBooking(orderId);
    return;
  }
  await api.post(`/orders/${encodeURIComponent(orderId)}/cancel`, {});
}

export function bookingEventsUrl(requestId: string): string {
  const configuredBase = WS_BASE_URL || apiBaseUrl();
  const base = configuredBase.replace(/\/+$/, "");
  if (!/^wss?:\/\//i.test(base)) {
    throw new Error("WebSocket URL must use ws:// or wss://.");
  }
  return `${base}/v1/requests/${encodeURIComponent(requestId)}/events`;
}

export function parseBookingEvent(
  value: unknown
):
  | { type: "status"; status: RequestStatus }
  | { type: "driver"; driver: Driver; location: Coordinate | null }
  | { type: "location"; location: Coordinate } {
  const event = asRecord(value, "booking event");
  if (event.type === "request.status") {
    if (!isRequestStatus(event.status)) {
      throw new Error("Vonix sent an unknown booking status.");
    }
    return { type: "status", status: event.status };
  }
  if (event.type === "driver.assigned") {
    const driver = asRecord(event.driver, "driver");
    const location = event.location ? parseCoordinate(event.location) : null;
    if (
      typeof driver.id !== "string" ||
      typeof driver.name !== "string" ||
      typeof driver.vehicle !== "string" ||
      (driver.rating !== null &&
        (typeof driver.rating !== "number" ||
          !Number.isFinite(driver.rating)))
    ) {
      throw new Error("Vonix sent invalid driver details.");
    }
    return {
      type: "driver",
      driver: {
        id: driver.id,
        name: driver.name,
        vehicle: driver.vehicle,
        rating: driver.rating,
        serviceTier: parseServiceTier(driver.serviceTier),
      },
      location,
    };
  }
  if (event.type === "driver.location") {
    return { type: "location", location: parseCoordinate(event.location) };
  }
  throw new Error("Vonix sent an unsupported booking event.");
}

function parseCoordinate(value: unknown): Coordinate {
  const coordinate = asRecord(value, "coordinate");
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
    throw new Error("Vonix sent invalid coordinates.");
  }
  return { lat: coordinate.lat, lng: coordinate.lng };
}

export type CustomerOrderSummary = {
  id: string;
  orderNumber: string | null;
  type: string;
  status: string;
  pickupLabel: string;
  dropoffLabel: string;
  pickupLocation: Coordinate | null;
  dropoffLocation: Coordinate | null;
  fareAmd: number;
  createdAt: string | null;
  driverName: string | null;
  vehicleLabel: string | null;
};

const ACTIVE_ORDER_STATUSES = new Set([
  "REQUESTED",
  "PAYMENT_FAILED_PENDING_RETRY",
  "ACCEPTED",
  "DRIVER_EN_ROUTE",
  "ARRIVED_AT_PICKUP",
  "PREPARING",
  "READY_FOR_PICKUP",
  "READY_FOR_DELIVERY",
  "PICKED_UP",
  "IN_TRANSIT",
]);

export function isActiveCustomerOrder(status: string): boolean {
  return ACTIVE_ORDER_STATUSES.has(status);
}

function parseCoordinatePair(
  latitude: unknown,
  longitude: unknown,
): Coordinate | null {
  const lat = typeof latitude === "number" ? latitude : Number(latitude);
  const lng = typeof longitude === "number" ? longitude : Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

export async function getCustomerOrders(
  limit = 50,
): Promise<CustomerOrderSummary[]> {
  const result = await api.get<{ orders?: unknown }>(
    `/orders/?limit=${limit}`,
  );
  const list = Array.isArray(result.orders) ? result.orders : [];
  return list.flatMap((value) => {
    if (typeof value !== "object" || value === null) return [];
    const item = value as Record<string, unknown>;
    if (typeof item.id !== "string" || typeof item.status !== "string") {
      return [];
    }
    const driver =
      typeof item.driver === "object" && item.driver !== null
        ? (item.driver as Record<string, unknown>)
        : null;
    const driverUser =
      driver && typeof driver.user === "object" && driver.user !== null
        ? (driver.user as Record<string, unknown>)
        : null;
    const driverName =
      driverUser &&
      [driverUser.firstName, driverUser.lastName]
        .filter((part) => typeof part === "string" && part.trim())
        .join(" ")
        ? [driverUser.firstName, driverUser.lastName]
            .filter((part): part is string => typeof part === "string")
            .join(" ")
            .trim()
        : null;
    const vehicleParts = driver
      ? [driver.vehicleModel, driver.vehicleRegistration]
          .filter((part): part is string => typeof part === "string" && Boolean(part))
      : [];
    return [
      {
        id: item.id,
        orderNumber:
          typeof item.orderNumber === "string" ? item.orderNumber : null,
        type: typeof item.type === "string" ? item.type : "",
        status: item.status,
        pickupLabel:
          typeof item.pickupLabel === "string" ? item.pickupLabel : "",
        dropoffLabel:
          typeof item.dropoffLabel === "string" ? item.dropoffLabel : "",
        pickupLocation: parseCoordinatePair(
          item.pickupLatitude,
          item.pickupLongitude,
        ),
        dropoffLocation: parseCoordinatePair(
          item.dropoffLatitude,
          item.dropoffLongitude,
        ),
        fareAmd: typeof item.fareAmd === "number" ? item.fareAmd : 0,
        createdAt: typeof item.createdAt === "string" ? item.createdAt : null,
        driverName: driverName || null,
        vehicleLabel: vehicleParts.length ? vehicleParts.join(" · ") : null,
      },
    ];
  });
}
