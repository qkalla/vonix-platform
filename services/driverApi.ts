import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { API_BASE_URL, WS_BASE_URL } from "@/config";
import {
  getApiInstallId,
  getMobileClientHeaders,
  getRequestSignatureHeaders,
} from "@/services/api";
import { requireE164Phone } from "@/services/phoneNumber";
import {
  clearPartnerAuthTokens,
  getStoredPartnerAccessToken,
  handleExpiredPartnerSession,
  PartnerSessionExpiredError,
  refreshPartnerAuthTokens,
} from "@/services/partnerAuth";
import type {
  Coordinate,
  ChainRouteMetadata,
  RideOptions,
  VehicleServiceTier,
} from "@/type";
import { deactivateBusinessDemo } from "@/services/businessDemo";
import {
  confirmFirebasePhoneCredential,
  sendFirebasePhoneOtp,
} from "@/services/firebasePhoneAuth";

const ACCESS_TOKEN_KEY = "vonix.driver.accessToken";
const REFRESH_TOKEN_KEY = "vonix.driver.refreshToken";
const EXPIRED_DRIVER_SESSION = "Driver session expired. Sign in again.";

export class DriverAuthorizationError extends Error {
  constructor() {
    super("This account is not authorized as a driver. Sign in with a driver account.");
    this.name = "DriverAuthorizationError";
  }
}

export type DriverService = "taxi" | "moped" | "cargo";
export type DriverServiceTier = VehicleServiceTier;
export type DriverVehicleType =
  | "CAR"
  | "MOTORCYCLE"
  | "MOPED"
  | "VAN"
  | "SPRINTER"
  | "TRUCK";

export type DriverPlace = {
  label: string;
  location: Coordinate;
};

export type DriverOffer = {
  requestId: string;
  orderNumber?: string;
  service: DriverService;
  serviceTier: DriverServiceTier;
  pickup: DriverPlace;
  dropoff: DriverPlace;
  itemSummary?: string;
  pickupVerificationRequired?: boolean;
  fareAmd: number;
  driverPayoutAmd: number;
  distanceMeters: number;
  pickupEtaSeconds: number;
  createdAt: string;
  chainDistanceMeters?: number;
  chainRoutes?: ChainRouteMetadata;
};

export type DriverJob = DriverOffer & {
  status: "accepted" | "en_route_pickup" | "in_progress";
  orderStatus?: DriverOrderStatus;
  routeCoordinates: Coordinate[];
  stops?: DriverPlace[];
  rideOptions?: RideOptions;
  pickupArrivedAt?: string;
  maneuvers?: DriverManeuver[];
  trafficDelaySeconds?: number;
};

export type DriverOrderStatus =
  | "ACCEPTED"
  | "DRIVER_EN_ROUTE"
  | "ARRIVED_AT_PICKUP"
  | "PREPARING"
  | "READY_FOR_PICKUP"
  | "READY_FOR_DELIVERY"
  | "PICKED_UP"
  | "IN_TRANSIT";

export type DriverManeuver = {
  instruction: string;
  distanceMeters: number;
};

export type RecentDriverTrip = {
  requestId: string;
  service: DriverService;
  fareAmd: number;
  completedAt: string;
  pickupLabel: string;
  dropoffLabel: string;
};

export type DriverDashboardData = {
  driver: {
    id: string;
    name: string;
    vehicle: string;
    vehicleType: DriverVehicleType | null;
    vehicleMake?: string | null;
    vehicleModel?: string | null;
    vehicleYear?: number | null;
    vehicleColor?: string | null;
    vehicleRegistration: string | null;
    serviceTier: DriverServiceTier | null;
    online: boolean;
    rating?: number | null;
    verificationStatus: "UNVERIFIED" | "PENDING_REVIEW" | "VERIFIED" | "REJECTED";
    livenessStatus: "NOT_STARTED" | "PENDING" | "PASSED" | "FAILED";
  };
  earningsTodayAmd: number;
  earningsWeekAmd?: number;
  earningsAllTimeAmd?: number;
  completedTripsToday: number;
  recentTrips: RecentDriverTrip[];
  activeJob: DriverJob | null;
  queuedJob?: DriverJob | null;
  offers: DriverOffer[];
};

export type DriverWalletData = {
  cashDebtAmd: number;
  escrowBalanceAmd: number;
  cashDebtLimitAmd: number;
  dispatchStatus:
    | "OFFLINE"
    | "AVAILABLE"
    | "BLOCKED_PENDING_CASH_SETTLEMENT"
    | "SUSPENDED";
  dispatchBlocked: boolean;
  settlementEnabled: boolean;
  dispatchBlockedUntil: string | null;
  updatedAt: string | null;
};

export type DriverEvent =
  | { type: "driver.authenticated" }
  | { type: "ping" }
  | { type: "pong" }
  | {
      type: "driver.error";
      code: string;
      message: string;
    }
  | {
      type: "driver.ready";
      offers: DriverOffer[];
      activeJob?: DriverJob;
      queuedJob?: DriverJob | null;
    }
  | { type: "offer.created"; offer: DriverOffer }
  | { type: "offer.withdrawn"; requestId: string }
  | { type: "job.updated"; job: DriverJob }
  | { type: "job.completed"; requestId: string; trip: RecentDriverTrip; earningsTodayAmd: number; completedTripsToday: number }
  | { type: "job.cancelled"; requestId: string }
  | { type: "driver.availability"; online: boolean };

export type OtpChallenge = {
  challengeId: string;
  expiresAt: string;
};

export type DriverApplication = {
  applicationId: string;
  status: "received";
};

export function parseDriverApplication(value: unknown): DriverApplication {
  const application = record(value, "driver application");
  if (
    typeof application.applicationId !== "string" ||
    application.applicationId.trim().length === 0 ||
    application.status !== "received"
  ) {
    throw new Error("Onboarding service returned an invalid application.");
  }
  return {
    applicationId: application.applicationId,
    status: "received",
  };
}

type SessionTokens = {
  accessToken: string;
  refreshToken: string;
};

let refreshInProgress: Promise<string> | null = null;

function baseUrl(): string {
  if (!API_BASE_URL) {
    throw new Error(
      "Driver API is not configured. Set EXPO_PUBLIC_API_BASE_URL to the Vonix API URL."
    );
  }
  const base = API_BASE_URL.replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(base)) {
    throw new Error("Driver API URL must use http:// or https://.");
  }
  return base;
}

function socketBaseUrl(): string {
  const configured = WS_BASE_URL || baseUrl().replace(/^http/i, "ws");
  const base = configured.replace(/\/+$/, "");
  if (!/^wss?:\/\//i.test(base)) {
    throw new Error("Driver WebSocket URL must use ws:// or wss://.");
  }
  return base;
}

function record(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Driver API returned an invalid ${name}.`);
  }
  return value as Record<string, unknown>;
}

function finiteNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function coordinate(value: unknown): Coordinate {
  const point = record(value, "coordinate");
  if (
    typeof point.lat !== "number" ||
    typeof point.lng !== "number" ||
    !Number.isFinite(point.lat) ||
    !Number.isFinite(point.lng) ||
    point.lat < -90 ||
    point.lat > 90 ||
    point.lng < -180 ||
    point.lng > 180
  ) {
    throw new Error("Driver API returned invalid coordinates.");
  }
  return { lat: point.lat, lng: point.lng };
}

function serviceType(value: unknown): DriverService {
  if (value !== "taxi" && value !== "moped" && value !== "cargo") {
    throw new Error("Driver API returned an unsupported service.");
  }
  return value;
}

function vehicleType(value: unknown): DriverVehicleType | null {
  if (value === null || value === undefined) return null;
  if (
    value === "CAR" ||
    value === "MOTORCYCLE" ||
    value === "MOPED" ||
    value === "VAN" ||
    value === "SPRINTER" ||
    value === "TRUCK"
  ) {
    return value;
  }
  throw new Error("Driver API returned an unsupported vehicle type.");
}

function serviceTier(value: unknown): DriverServiceTier {
  if (
    value !== "START" &&
    value !== "COMFORT" &&
    value !== "BUSINESS" &&
    value !== "MOPED_EXPRESS" &&
    value !== "CARGO" &&
    value !== "FOOD_DELIVERY" &&
    value !== "GROCERY" &&
    value !== "PHARMACY"
  ) {
    throw new Error("Driver API returned an unsupported service tier.");
  }
  return value;
}

function chainRoutes(value: unknown): ChainRouteMetadata {
  const routes = record(value, "chained route metadata");
  if (
    !finiteNonNegative(routes.dropoffToPickupMeters) ||
    !finiteNonNegative(routes.approachEtaSeconds) ||
    !finiteNonNegative(routes.currentTripEtaSeconds) ||
    !Array.isArray(routes.currentTrip) ||
    !Array.isArray(routes.approach)
  ) {
    throw new Error("Driver API returned invalid chained route metadata.");
  }
  const currentTrip = routes.currentTrip.map(coordinate);
  const approach = routes.approach.map(coordinate);
  if (currentTrip.length < 2 || approach.length < 2) {
    throw new Error("Driver API returned incomplete chained routes.");
  }
  return {
    currentTrip,
    approach,
    dropoffToPickupMeters: routes.dropoffToPickupMeters,
    approachEtaSeconds: routes.approachEtaSeconds,
    currentTripEtaSeconds: routes.currentTripEtaSeconds,
  };
}

function place(value: unknown): DriverPlace {
  const item = record(value, "place");
  if (typeof item.label !== "string" || item.label.trim().length === 0) {
    throw new Error("Driver API returned an invalid place label.");
  }
  return { label: item.label, location: coordinate(item.location) };
}

function parseOffer(value: unknown): DriverOffer {
  const item = record(value, "job offer");
  if (
    typeof item.requestId !== "string" ||
    item.requestId.length === 0 ||
    !finiteNonNegative(item.fareAmd) ||
    !finiteNonNegative(item.driverPayoutAmd) ||
    !finiteNonNegative(item.distanceMeters) ||
    !finiteNonNegative(item.pickupEtaSeconds) ||
    typeof item.createdAt !== "string" ||
    !Number.isFinite(Date.parse(item.createdAt))
  ) {
    throw new Error("Driver API returned an invalid job offer.");
  }
  if (
    item.chainDistanceMeters !== undefined &&
    !finiteNonNegative(item.chainDistanceMeters)
  ) {
    throw new Error("Driver API returned invalid chained pickup distance.");
  }
  return {
    requestId: item.requestId,
    ...(typeof item.orderNumber === "string" && /^\d{8}$/.test(item.orderNumber)
      ? { orderNumber: item.orderNumber }
      : {}),
    service: serviceType(item.service),
    serviceTier: serviceTier(item.serviceTier),
    pickup: place(item.pickup),
    dropoff: place(item.dropoff),
    ...(typeof item.itemSummary === "string"
      ? { itemSummary: item.itemSummary }
      : {}),
    ...(typeof item.pickupVerificationRequired === "boolean"
      ? { pickupVerificationRequired: item.pickupVerificationRequired }
      : {}),
    fareAmd: item.fareAmd,
    driverPayoutAmd: item.driverPayoutAmd,
    distanceMeters: item.distanceMeters,
    pickupEtaSeconds: item.pickupEtaSeconds,
    createdAt: item.createdAt,
    ...(item.chainDistanceMeters === undefined
      ? {}
      : { chainDistanceMeters: item.chainDistanceMeters }),
    ...(item.chainRoutes === undefined
      ? {}
      : { chainRoutes: chainRoutes(item.chainRoutes) }),
  };
}

function parseJob(value: unknown): DriverJob {
  const item = record(value, "active job");
  const offer = parseOffer(item);
  if (
    item.status !== "accepted" &&
    item.status !== "en_route_pickup" &&
    item.status !== "in_progress"
  ) {
    throw new Error("Driver API returned an invalid active job status.");
  }
  const validOrderStatuses: DriverOrderStatus[] = [
    "ACCEPTED",
    "DRIVER_EN_ROUTE",
    "ARRIVED_AT_PICKUP",
    "PREPARING",
    "READY_FOR_PICKUP",
    "READY_FOR_DELIVERY",
    "PICKED_UP",
    "IN_TRANSIT",
  ];
  const orderStatus =
    typeof item.orderStatus === "string"
      ? validOrderStatuses.find((status) => status === item.orderStatus)
      : undefined;
  if (item.orderStatus !== undefined && !orderStatus) {
    throw new Error("Driver API returned an invalid order status.");
  }
  if (
    item.pickupArrivedAt !== undefined &&
    item.pickupArrivedAt !== null &&
    (typeof item.pickupArrivedAt !== "string" ||
      !Number.isFinite(Date.parse(item.pickupArrivedAt)))
  ) {
    throw new Error("Driver API returned an invalid pickup arrival time.");
  }
  if (!Array.isArray(item.routeCoordinates)) {
    throw new Error("Driver API returned an invalid navigation route.");
  }
  const routeCoordinates = item.routeCoordinates.map(coordinate);
  if (routeCoordinates.length < 2) {
    throw new Error("Driver API returned a route with fewer than two points.");
  }
  const stops =
    item.stops === undefined
      ? []
      : Array.isArray(item.stops)
        ? item.stops.map(place)
        : (() => {
            throw new Error("Driver API returned invalid route stops.");
          })();
  let rideOptions: RideOptions | undefined;
  if (item.rideOptions !== undefined && item.rideOptions !== null) {
    const options = record(item.rideOptions, "ride options");
    const accessibilityOptions = options.accessibilityOptions;
    if (
      typeof options.childSeat !== "boolean" ||
      typeof options.petTransport !== "boolean" ||
      (options.driverInstructions !== undefined &&
        typeof options.driverInstructions !== "string") ||
      typeof options.bookForSomeoneElse !== "boolean" ||
      (options.passengerName !== undefined &&
        typeof options.passengerName !== "string") ||
      (options.passengerPhone !== undefined &&
        typeof options.passengerPhone !== "string") ||
      !Array.isArray(accessibilityOptions) ||
      !accessibilityOptions.every((choice) =>
        choice === "wheelchair_access" ||
        choice === "extra_time" ||
        choice === "hearing_support"
      )
    ) {
      throw new Error("Driver API returned invalid ride options.");
    }
    rideOptions = {
      childSeat: options.childSeat,
      petTransport: options.petTransport,
      driverInstructions:
        typeof options.driverInstructions === "string"
          ? options.driverInstructions
          : "",
      bookForSomeoneElse: options.bookForSomeoneElse,
      passengerName:
        typeof options.passengerName === "string" ? options.passengerName : "",
      passengerPhone:
        typeof options.passengerPhone === "string" ? options.passengerPhone : "",
      accessibilityOptions,
    };
  }
  let maneuvers: DriverManeuver[] | undefined;
  if (
    item.trafficDelaySeconds !== undefined &&
    !finiteNonNegative(item.trafficDelaySeconds)
  ) {
    throw new Error("Driver API returned invalid traffic delay.");
  }
  if (item.maneuvers !== undefined) {
    if (!Array.isArray(item.maneuvers)) {
      throw new Error("Driver API returned invalid navigation maneuvers.");
    }
    maneuvers = item.maneuvers.map((value) => {
      const maneuver = record(value, "navigation maneuver");
      if (
        typeof maneuver.instruction !== "string" ||
        !maneuver.instruction.trim() ||
        !finiteNonNegative(maneuver.distanceMeters)
      ) {
        throw new Error("Driver API returned invalid navigation maneuvers.");
      }
      return {
        instruction: maneuver.instruction,
        distanceMeters: maneuver.distanceMeters,
      };
    });
  }
  return {
    ...offer,
    status: item.status,
    ...(orderStatus ? { orderStatus } : {}),
    ...(typeof item.pickupArrivedAt === "string"
      ? { pickupArrivedAt: item.pickupArrivedAt }
      : {}),
    routeCoordinates,
    stops,
    ...(rideOptions ? { rideOptions } : {}),
    ...(maneuvers ? { maneuvers } : {}),
    ...(item.trafficDelaySeconds === undefined
      ? {}
      : { trafficDelaySeconds: item.trafficDelaySeconds }),
  };
}

function parseTrip(value: unknown): RecentDriverTrip {
  const trip = record(value, "recent trip");
  if (
    typeof trip.requestId !== "string" ||
    !finiteNonNegative(trip.fareAmd) ||
    typeof trip.completedAt !== "string" ||
    !Number.isFinite(Date.parse(trip.completedAt)) ||
    typeof trip.pickupLabel !== "string" ||
    typeof trip.dropoffLabel !== "string"
  ) {
    throw new Error("Driver API returned an invalid recent trip.");
  }
  return {
    requestId: trip.requestId,
    service: serviceType(trip.service),
    fareAmd: trip.fareAmd,
    completedAt: trip.completedAt,
    pickupLabel: trip.pickupLabel,
    dropoffLabel: trip.dropoffLabel,
  };
}

function parseDashboard(value: unknown): DriverDashboardData {
  const data = record(value, "dashboard");
  const driver = record(data.driver, "driver profile");
  const verificationStatuses = [
    "UNVERIFIED",
    "PENDING_REVIEW",
    "VERIFIED",
    "REJECTED",
  ] as const;
  const livenessStatuses = [
    "NOT_STARTED",
    "PENDING",
    "PASSED",
    "FAILED",
  ] as const;
  if (
    typeof driver.id !== "string" ||
    typeof driver.name !== "string" ||
    typeof driver.vehicle !== "string" ||
    typeof driver.online !== "boolean" ||
    !verificationStatuses.includes(
      driver.verificationStatus as (typeof verificationStatuses)[number],
    ) ||
    !livenessStatuses.includes(
      driver.livenessStatus as (typeof livenessStatuses)[number],
    ) ||
    (driver.rating !== undefined &&
      driver.rating !== null &&
      (typeof driver.rating !== "number" ||
        !Number.isFinite(driver.rating) ||
        driver.rating < 0 ||
        driver.rating > 5)) ||
    !finiteNonNegative(data.earningsTodayAmd) ||
    !Number.isInteger(data.completedTripsToday) ||
    (data.completedTripsToday as number) < 0 ||
    !Array.isArray(data.recentTrips) ||
    !Array.isArray(data.offers)
  ) {
    throw new Error("Driver API returned an invalid dashboard.");
  }

  return {
    driver: {
      id: driver.id,
      name: driver.name,
      vehicle: driver.vehicle,
      vehicleType: vehicleType(driver.vehicleType),
      vehicleRegistration:
        typeof driver.vehicleRegistration === "string"
          ? driver.vehicleRegistration
          : null,
      vehicleMake: typeof driver.vehicleMake === "string" ? driver.vehicleMake : null,
      vehicleModel: typeof driver.vehicleModel === "string" ? driver.vehicleModel : null,
      vehicleYear:
        typeof driver.vehicleYear === "number" && Number.isInteger(driver.vehicleYear)
          ? driver.vehicleYear
          : null,
      vehicleColor: typeof driver.vehicleColor === "string" ? driver.vehicleColor : null,
      serviceTier: driver.serviceTier == null
        ? null
        : serviceTier(driver.serviceTier),
      online: driver.online,
      verificationStatus:
        driver.verificationStatus as DriverDashboardData["driver"]["verificationStatus"],
      livenessStatus:
        driver.livenessStatus as DriverDashboardData["driver"]["livenessStatus"],
      ...(driver.rating === undefined ? {} : { rating: driver.rating as number | null }),
    },
    earningsTodayAmd: data.earningsTodayAmd,
    ...(finiteNonNegative(data.earningsWeekAmd)
      ? { earningsWeekAmd: data.earningsWeekAmd }
      : {}),
    ...(finiteNonNegative(data.earningsAllTimeAmd)
      ? { earningsAllTimeAmd: data.earningsAllTimeAmd }
      : {}),
    completedTripsToday: data.completedTripsToday as number,
    recentTrips: data.recentTrips.map(parseTrip),
    activeJob: data.activeJob === null ? null : parseJob(data.activeJob),
    offers: data.offers.map(parseOffer),
    ...(data.queuedJob === undefined
      ? {}
      : { queuedJob: data.queuedJob === null ? null : parseJob(data.queuedJob) }),
  };
}

export function parseDriverDashboardSnapshot(value: unknown): DriverDashboardData {
  return parseDashboard(value);
}

function parseTokens(value: unknown): SessionTokens {
  const session = record(value, "driver session");
  if (
    typeof session.accessToken !== "string" ||
    session.accessToken.length < 16 ||
    typeof session.refreshToken !== "string" ||
    session.refreshToken.length < 16
  ) {
    throw new Error("Authentication service returned an invalid driver session.");
  }
  return {
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
  };
}

async function parseResponse<T>(
  response: Response,
  parse: (value: unknown) => T
): Promise<T> {
  if (!response.ok) {
    let message = `Vonix API returned ${response.status}.`;
    let code: string | undefined;
    try {
      const body = record(await response.json(), "error response");
      if (typeof body.error === "object" && body.error !== null) {
        const error = record(body.error, "error details");
        if (typeof error.message === "string") message = error.message;
        if (typeof error.code === "string") code = error.code;
      } else if (typeof body.message === "string") {
        message = body.message;
      }
    } catch {
      // Retain the HTTP status when the server has no JSON error response.
    }
    throw new DriverApiError(message, response.status, code);
  }
  if (response.status === 204) return parse(undefined);
  return parse(await response.json());
}

export class DriverApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "DriverApiError";
  }
}

async function persistSession(session: SessionTokens): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(ACCESS_TOKEN_KEY, session.accessToken),
    SecureStore.setItemAsync(REFRESH_TOKEN_KEY, session.refreshToken),
  ]);
}

export async function persistDriverSessionTokens(
  session: SessionTokens,
): Promise<void> {
  await persistSession(session);
}

export async function requestDriverOtp(phoneNumber: string): Promise<OtpChallenge> {
  const normalizedPhone = requireE164Phone(phoneNumber);
  const response = await fetch(`${baseUrl()}/v1/driver/auth/otp/request`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(await getMobileClientHeaders()),
    },
    body: JSON.stringify({ phoneNumber: normalizedPhone }),
  });
  return parseResponse(response, (value) => {
    const challenge = record(value, "OTP challenge");
    if (
      typeof challenge.challengeId !== "string" ||
      typeof challenge.expiresAt !== "string" ||
      !Number.isFinite(Date.parse(challenge.expiresAt))
    ) {
      throw new Error("Authentication service returned an invalid OTP challenge.");
    }
    return {
      challengeId: challenge.challengeId,
      expiresAt: challenge.expiresAt,
    };
  });
}

export async function submitDriverApplication(input: {
  name: string;
  phoneNumber: string;
  serviceInterest: DriverService;
}): Promise<DriverApplication> {
  const normalizedInput = {
    ...input,
    phoneNumber: requireE164Phone(input.phoneNumber),
  };
  const response = await fetch(`${baseUrl()}/v1/driver/onboarding`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(normalizedInput),
  });
  return parseResponse(response, parseDriverApplication);
}

/**
 * Firebase Phone Auth ($0 Spark tier) — production driver sign-in sends
 * the SMS through Firebase and posts the ID token; the backend no
 * longer delivers driver SMS codes itself.
 */
export async function requestDriverOtpFirebase(
  phoneNumber: string,
): Promise<string> {
  return sendFirebasePhoneOtp(requireE164Phone(phoneNumber));
}

export async function verifyDriverOtpFirebase(input: {
  phoneNumber: string;
  verificationId: string;
  code: string;
}): Promise<void> {
  const firebaseIdToken = await confirmFirebasePhoneCredential(
    input.verificationId,
    input.code,
  );
  const response = await fetch(`${baseUrl()}/v1/driver/auth/otp/verify`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(await getMobileClientHeaders()),
    },
    body: JSON.stringify({
      phoneNumber: requireE164Phone(input.phoneNumber),
      firebaseIdToken,
    }),
  });
  const tokens = await parseResponse(response, parseTokens);
  await persistSession(tokens);
}

export async function verifyDriverOtp(
  challengeId: string,
  code: string
): Promise<void> {
  const response = await fetch(`${baseUrl()}/v1/driver/auth/otp/verify`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(await getMobileClientHeaders()),
    },
    body: JSON.stringify({ challengeId, code }),
  });
  const tokens = await parseResponse(response, parseTokens);
  await persistSession(tokens);
}

export async function signInDriverForDevelopment(
  identifier: string,
  password: string,
): Promise<void> {
  if (!__DEV__) {
    throw new Error("Development sign-in is unavailable in production.");
  }
  const response = await fetch(`${baseUrl()}/v1/auth/login`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(await getMobileClientHeaders()),
    },
    body: JSON.stringify({ identifier, password }),
  });
  const session = record(
    await parseResponse(response, (value) => value),
    "development session",
  );
  if (typeof session.accessToken !== "string" || session.accessToken.length < 16) {
    throw new Error("Authentication service returned an invalid driver session.");
  }
  await Promise.all([
    SecureStore.setItemAsync(ACCESS_TOKEN_KEY, session.accessToken),
    SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
  ]);
}

export async function refreshDriverAccessToken(
  rejectedAccessToken?: string,
): Promise<string> {
  if (!refreshInProgress) {
    refreshInProgress = (async () => {
      const currentAccessToken = await SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
      if (
        rejectedAccessToken &&
        currentAccessToken &&
        currentAccessToken !== rejectedAccessToken
      ) {
        return currentAccessToken;
      }
      const refreshToken = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
      if (refreshToken) {
        try {
          return (
            await refreshPartnerAuthTokens(rejectedAccessToken)
          ).accessToken;
        } catch (cause) {
          if (cause instanceof PartnerSessionExpiredError) {
            await handleExpiredPartnerSession();
            throw new Error(EXPIRED_DRIVER_SESSION, { cause });
          }
          throw cause;
        }
      }
      const response = await fetch(`${baseUrl()}/v1/auth/refresh`, {
        method: "POST",
        credentials: "include",
      });
      if (response.status === 401) {
        await handleExpiredPartnerSession();
        throw new Error(EXPIRED_DRIVER_SESSION);
      }
      const session = record(
        await parseResponse(response, (value) => value),
        "driver session",
      );
      if (typeof session.accessToken !== "string" || session.accessToken.length < 16) {
        throw new Error("Authentication service returned an invalid driver session.");
      }
      await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, session.accessToken);
      return session.accessToken;
    })().finally(() => {
      refreshInProgress = null;
    });
  }
  return refreshInProgress;
}

async function authenticatedFetch(
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  let token = await SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
  if (!token) {
    await handleExpiredPartnerSession();
    throw new Error("Driver sign-in is required to access this dashboard.");
  }
  const method = (init.method ?? "GET").toUpperCase();
  const makeRequest = async (accessToken: string) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    const headers: Record<string, string> = {
      ...Object.fromEntries(new Headers(init.headers).entries()),
      Authorization: `Bearer ${accessToken}`,
    };
    if (method !== "GET" && method !== "HEAD") {
      const installId = await getApiInstallId();
      headers["X-Vonix-Install-Id"] = installId;
      const signature = await getRequestSignatureHeaders(
        method,
        path.split("?")[0] ?? path,
        typeof init.body === "string" ? init.body : "",
      );
      Object.assign(headers, signature);
    }
    return fetch(`${baseUrl()}${path}`, {
      ...init,
      signal: controller.signal,
      credentials: "include",
      headers,
    }).finally(() => clearTimeout(timeout));
  };
  let response = await makeRequest(token);
  const shouldRefresh =
    response.status === 401 ||
    (response.status === 403 && (init.method ?? "GET").toUpperCase() === "GET");
  if (shouldRefresh) {
    token = await refreshDriverAccessToken(token);
    response = await makeRequest(token);
    if (response.status === 401) {
      await handleExpiredPartnerSession();
      throw new Error(EXPIRED_DRIVER_SESSION);
    }
  }
  return response;
}

async function clearDriverCredentials(): Promise<void> {
  await clearPartnerAuthTokens();
}

export async function signOutDriver(): Promise<void> {
  const refreshToken = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
  try {
    if (refreshToken) {
      const token = await SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
      await fetch(`${baseUrl()}/v1/partner/auth/logout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ refreshToken }),
      });
    } else {
      await fetch(`${baseUrl()}/v1/auth/logout`, {
        method: "POST",
        credentials: "include",
      });
    }
  } finally {
    await Promise.all([clearDriverCredentials(), deactivateBusinessDemo()]);
  }
}

export type DriverHistoryPage = {
  trips: RecentDriverTrip[];
  nextCursor: string | null;
};

function parseDriverHistory(value: unknown): DriverHistoryPage {
  const data = record(value, "driver history");
  if (!Array.isArray(data.trips)) {
    throw new Error("Driver API returned invalid order history.");
  }
  return {
    trips: data.trips.map(parseTrip),
    nextCursor:
      typeof data.nextCursor === "string" ? data.nextCursor : null,
  };
}

export async function fetchDriverHistory(
  cursor?: string,
): Promise<DriverHistoryPage> {
  const params = new URLSearchParams({ limit: "20" });
  if (cursor) params.set("cursor", cursor);
  const response = await authenticatedFetch(`/v1/driver/history?${params}`);
  return parseResponse(response, parseDriverHistory);
}

export async function fetchDriverDashboard(): Promise<DriverDashboardData> {
  const response = await authenticatedFetch("/v1/driver/dashboard");
  if (response.status === 403) {
    const body = await response.clone().json().catch(() => null) as
      | { error?: { code?: unknown }; code?: unknown }
      | null;
    const code = body && typeof body === "object"
      ? typeof body.code === "string"
        ? body.code
        : body.error && typeof body.error.code === "string"
          ? body.error.code
          : undefined
      : undefined;
    if (code === "DRIVER_ACCESS_REQUIRED") {
      await clearDriverCredentials();
      throw new DriverAuthorizationError();
    }
  }
  return parseResponse(response, parseDashboard);
}

function parseDriverWallet(value: unknown): DriverWalletData {
  const data = record(value, "driver wallet");
  const validStatuses: DriverWalletData["dispatchStatus"][] = [
    "OFFLINE",
    "AVAILABLE",
    "BLOCKED_PENDING_CASH_SETTLEMENT",
    "SUSPENDED",
  ];
  if (
    !finiteNonNegative(data.cashDebtAmd) ||
    !finiteNonNegative(data.escrowBalanceAmd) ||
    !Number.isSafeInteger(data.cashDebtLimitAmd) ||
    (data.cashDebtLimitAmd as number) <= 0 ||
    !validStatuses.includes(data.dispatchStatus as DriverWalletData["dispatchStatus"]) ||
    typeof data.dispatchBlocked !== "boolean" ||
    typeof data.settlementEnabled !== "boolean" ||
    (data.dispatchBlockedUntil !== null &&
      (typeof data.dispatchBlockedUntil !== "string" ||
        !Number.isFinite(Date.parse(data.dispatchBlockedUntil)))) ||
    (data.updatedAt !== null &&
      (typeof data.updatedAt !== "string" ||
        !Number.isFinite(Date.parse(data.updatedAt))))
  ) {
    throw new Error("Driver API returned an invalid wallet.");
  }
  return {
    cashDebtAmd: data.cashDebtAmd,
    escrowBalanceAmd: data.escrowBalanceAmd,
    cashDebtLimitAmd: data.cashDebtLimitAmd as number,
    dispatchStatus: data.dispatchStatus as DriverWalletData["dispatchStatus"],
    dispatchBlocked: data.dispatchBlocked,
    settlementEnabled: data.settlementEnabled,
    dispatchBlockedUntil: data.dispatchBlockedUntil as string | null,
    updatedAt: data.updatedAt as string | null,
  };
}

export type DriverZoneStatus = {
  zone: string;
  surgeMultiplier: number;
  queueDepth: number;
  unassignedOrders: number;
  onlineDrivers: number;
  estimatedWaitMinutes: number;
  tierStanding: Record<string, number>;
  priorityScore: number;
  driverOnline: boolean;
  serviceTier: string | null;
};

function parseDriverZoneStatus(value: unknown): DriverZoneStatus {
  const data = record(value, "zone status");
  if (
    typeof data.zone !== "string" ||
    !finiteNonNegative(data.surgeMultiplier) ||
    !Number.isSafeInteger(data.queueDepth) ||
    !Number.isSafeInteger(data.unassignedOrders) ||
    !Number.isSafeInteger(data.onlineDrivers) ||
    !Number.isSafeInteger(data.estimatedWaitMinutes) ||
    typeof data.tierStanding !== "object" ||
    data.tierStanding === null ||
    !Number.isSafeInteger(data.priorityScore) ||
    typeof data.driverOnline !== "boolean"
  ) {
    throw new Error("Driver API returned an invalid zone status.");
  }
  const tierStanding: Record<string, number> = {};
  for (const [key, count] of Object.entries(
    data.tierStanding as Record<string, unknown>,
  )) {
    if (Number.isSafeInteger(count) && (count as number) >= 0) {
      tierStanding[key] = count as number;
    }
  }
  return {
    zone: data.zone,
    surgeMultiplier: data.surgeMultiplier,
    queueDepth: data.queueDepth as number,
    unassignedOrders: data.unassignedOrders as number,
    onlineDrivers: data.onlineDrivers as number,
    estimatedWaitMinutes: data.estimatedWaitMinutes as number,
    tierStanding,
    priorityScore: data.priorityScore as number,
    driverOnline: data.driverOnline,
    serviceTier: typeof data.serviceTier === "string" ? data.serviceTier : null,
  };
}

export async function fetchDriverZoneStatus(): Promise<DriverZoneStatus> {
  const response = await authenticatedFetch("/v1/driver/me/zone-status");
  return parseResponse(response, parseDriverZoneStatus);
}

export async function fetchDriverWallet(): Promise<DriverWalletData> {
  const response = await authenticatedFetch("/v1/driver/wallet");
  return parseResponse(response, parseDriverWallet);
}

export async function exportDriverCashReceiptSummaries(): Promise<string> {
  const response = await authenticatedFetch(
    "/v1/driver/wallet/cash-receipts.csv",
    { headers: { Accept: "text/csv" } },
  );
  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      body || `Cash receipt export failed with status ${response.status}.`,
    );
  }
  return response.text();
}

export async function setDriverAvailability(
  online: boolean,
  location?: DriverPosition,
): Promise<boolean> {
  const response = await authenticatedFetch("/v1/driver/availability", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      online,
      ...(location ? { location } : {}),
    }),
  });
  return parseResponse(response, (value) => {
    const result = record(value, "availability");
    if (typeof result.online !== "boolean") {
      throw new Error("Vonix API returned an invalid availability status.");
    }
    return result.online;
  });
}

export async function acceptDriverOffer(requestId: string): Promise<DriverJob> {
  const attemptKey = `${requestId}:${Date.now()}:${Math.random()
    .toString(36)
    .slice(2, 10)}`;
  const response = await authenticatedFetch(
    `/v1/driver/requests/${encodeURIComponent(requestId)}/accept`,
    {
      method: "POST",
      headers: { "X-Idempotency-Key": attemptKey },
    }
  );
  return parseResponse(response, parseJob);
}

export async function rejectDriverOffer(requestId: string): Promise<void> {
  const response = await authenticatedFetch(
    `/v1/driver/requests/${encodeURIComponent(requestId)}/reject`,
    { method: "POST" }
  );
  await parseResponse(response, () => undefined);
}

export type DriverStatusTransition =
  | "DRIVER_EN_ROUTE"
  | "ARRIVED_AT_PICKUP"
  | "PICKED_UP"
  | "IN_TRANSIT"
  | "CANCELLED"
  | "DELIVERED"
  | "COMPLETED";

export async function updateDriverOrderStatus(
  requestId: string,
  status: DriverStatusTransition,
): Promise<void> {
  const response = await authenticatedFetch(
    `/v1/orders/${encodeURIComponent(requestId)}/status`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    },
  );
  await parseResponse(response, (value) => {
    const result = record(value, "order status");
    const driverCancellationWasRequeued =
      status === "CANCELLED" && result.status === "REQUESTED";
    if (result.status !== status && !driverCancellationWasRequeued) {
      throw new Error("Vonix API returned an unexpected order status.");
    }
  });
}

export async function verifyDriverStorePickup(
  requestId: string,
  payload: string,
): Promise<void> {
  if (!payload.trim() || payload.length > 4096) {
    throw new Error("Scan a valid store pickup QR code.");
  }
  const response = await authenticatedFetch(
    `/v1/orders/${encodeURIComponent(requestId)}/verify-pickup`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload }),
    },
  );
  await parseResponse(response, (value) => {
    const result = record(value, "store pickup verification");
    if (
      result.orderId !== requestId ||
      result.status !== "READY_FOR_DELIVERY"
    ) {
      throw new Error("Vonix API did not confirm the store pickup.");
    }
  });
}

export function driverEventsUrl(): string {
  return `${socketBaseUrl()}/v1/driver/events`;
}

export function parseDriverEvent(value: unknown): DriverEvent {
  const event = record(value, "driver event");
  if (
    event.type === "driver.authenticated" ||
    event.type === "ping" ||
    event.type === "pong"
  ) {
    return { type: event.type };
  }
  if (event.type === "driver.error") {
    if (
      typeof event.code !== "string" ||
      !event.code.trim() ||
      event.code.length > 120 ||
      typeof event.message !== "string" ||
      !event.message.trim() ||
      event.message.length > 500
    ) {
      throw new Error("Vonix sent an invalid driver error event.");
    }
    return {
      type: event.type,
      code: event.code,
      message: event.message,
    };
  }
  if (event.type === "driver.ready") {
    if (!Array.isArray(event.offers)) {
      throw new Error("Vonix sent an invalid driver feed snapshot.");
    }
    const activeJob =
      event.activeJob === undefined ? undefined : parseJob(event.activeJob);
    const queuedJob =
      event.queuedJob === undefined
        ? undefined
        : event.queuedJob === null
          ? null
          : parseJob(event.queuedJob);
    return {
      type: "driver.ready",
      offers: event.offers.map(parseOffer),
      ...(activeJob ? { activeJob } : {}),
      ...(queuedJob === undefined ? {} : { queuedJob }),
    };
  }
  if (event.type === "offer.created") {
    return { type: event.type, offer: parseOffer(event.offer) };
  }
  if (
    event.type === "offer.withdrawn" ||
    event.type === "job.cancelled"
  ) {
    if (typeof event.requestId !== "string" || !event.requestId) {
      throw new Error("Vonix sent an invalid request ID.");
    }
    return { type: event.type, requestId: event.requestId };
  }
  if (event.type === "job.updated") {
    return { type: event.type, job: parseJob(event.job) };
  }
  if (event.type === "job.completed") {
    if (
      typeof event.requestId !== "string" ||
      !finiteNonNegative(event.earningsTodayAmd) ||
      !Number.isInteger(event.completedTripsToday) ||
      (event.completedTripsToday as number) < 0
    ) {
      throw new Error("Vonix sent an invalid completed trip update.");
    }
    return {
      type: event.type,
      requestId: event.requestId,
      trip: parseTrip(event.trip),
      earningsTodayAmd: event.earningsTodayAmd,
      completedTripsToday: event.completedTripsToday as number,
    };
  }
  if (event.type === "driver.availability" && typeof event.online === "boolean") {
    return { type: event.type, online: event.online };
  }
  throw new Error("Vonix sent an unsupported driver event.");
}

export async function getDriverAccessToken(): Promise<string | null> {
  return SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
}

type DriverTrackingMessage =
  | { type: "authenticated" }
  | {
      type: "batch.accepted";
      batchId: string;
      acceptedCount: number;
      rejectedEventIds: string[];
    }
  | { type: "error"; code?: string };
type TrackingBatchAcknowledgement = {
  acceptedCount: number;
  rejectedEventIds: string[];
};

let driverTrackingSocket: WebSocket | null = null;
let driverTrackingAuthenticated = false;
let driverTrackingConnect: Promise<void> | null = null;
let driverTrackingSocketGeneration = 0;
let settleDriverTrackingConnection: ((error?: Error) => void) | null = null;
let driverTrackingReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let driverTrackingRetryAttempt = 0;
let driverTrackingActiveToken: string | null = null;
let driverTrackingStopped = false;
const queuedMopedLocations: {
  eventId: string;
  orderId: string;
  location: DriverPosition;
}[] = [];
const MAX_QUEUED_MOPED_LOCATIONS = 1_000;
const MAX_QUEUED_GPS_AGE_MS = 24 * 60 * 60 * 1_000;
const DRIVER_TRACKING_QUEUE_STORAGE_KEY = "vonix.driver.trackingQueue";
let queuedMopedLocationsHydrated = false;
let queuedMopedLocationsWrite: Promise<void> = Promise.resolve();
let queuedMopedLocationsFlush: Promise<void> | null = null;
const pendingTrackingBatches = new Map<
  string,
  {
    resolve: (acknowledgement: TrackingBatchAcknowledgement) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();

function createTrackingEventId(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0"));
  return [
    hex.slice(0, 4).join(""),
    hex.slice(4, 6).join(""),
    hex.slice(6, 8).join(""),
    hex.slice(8, 10).join(""),
    hex.slice(10, 16).join(""),
  ].join("-");
}

async function hydrateQueuedMopedLocations(): Promise<void> {
  if (queuedMopedLocationsHydrated) return;
  const serialized = await AsyncStorage.getItem(DRIVER_TRACKING_QUEUE_STORAGE_KEY);
  if (serialized) {
    const stored: unknown = JSON.parse(serialized);
    if (!Array.isArray(stored)) {
      throw new Error("Stored driver tracking queue has an invalid format.");
    }
    const restored = stored.map((item: unknown) => {
      const entry = record(item, "queued GPS fix");
      const location = record(entry.location, "queued GPS location");
      const orderId = entry.orderId;
      const eventId =
        typeof entry.eventId === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          entry.eventId,
        )
          ? entry.eventId
          : createTrackingEventId();
      if (
        typeof orderId !== "string" ||
        !/^ord_[0-9a-f]{8}-[0-9a-f]{4}-[47][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId) ||
        typeof location.lat !== "number" ||
        !Number.isFinite(location.lat) ||
        location.lat < -90 ||
        location.lat > 90 ||
        typeof location.lng !== "number" ||
        !Number.isFinite(location.lng) ||
        location.lng < -180 ||
        location.lng > 180 ||
        typeof location.mocked !== "boolean" ||
        !finiteNonNegative(location.accuracyM) ||
        typeof location.recordedAt !== "string" ||
        !Number.isFinite(Date.parse(location.recordedAt)) ||
        (location.headingDeg !== undefined &&
          (typeof location.headingDeg !== "number" ||
            !Number.isFinite(location.headingDeg) ||
            location.headingDeg < 0 ||
            location.headingDeg > 360)) ||
        (location.speedMps !== undefined &&
          !finiteNonNegative(location.speedMps))
      ) {
        throw new Error("Stored driver tracking queue has an invalid GPS fix.");
      }
      return {
        eventId,
        orderId,
        location: {
          lat: location.lat,
          lng: location.lng,
          mocked: location.mocked,
          accuracyM: location.accuracyM,
          recordedAt: location.recordedAt,
          ...(typeof location.headingDeg === "number"
            ? { headingDeg: location.headingDeg }
            : {}),
          ...(typeof location.speedMps === "number"
            ? { speedMps: location.speedMps }
            : {}),
        },
      };
    });
    queuedMopedLocations.push(
      ...restored.slice(-MAX_QUEUED_MOPED_LOCATIONS),
    );
  }
  queuedMopedLocationsHydrated = true;
}

function persistQueuedMopedLocations(): Promise<void> {
  const nextWrite = queuedMopedLocationsWrite
    .catch(() => undefined)
    .then(() =>
      AsyncStorage.setItem(
        DRIVER_TRACKING_QUEUE_STORAGE_KEY,
        JSON.stringify(queuedMopedLocations),
      ),
    );
  queuedMopedLocationsWrite = nextWrite;
  return nextWrite;
}

function acknowledgeTrackingBatch(
  batchId: string,
  acknowledgement: TrackingBatchAcknowledgement,
): void {
  const pending = pendingTrackingBatches.get(batchId);
  if (!pending) return;
  clearTimeout(pending.timer);
  pendingTrackingBatches.delete(batchId);
  if (
    !Number.isInteger(acknowledgement.acceptedCount) ||
    acknowledgement.acceptedCount < 0 ||
    !Array.isArray(acknowledgement.rejectedEventIds) ||
    !acknowledgement.rejectedEventIds.every(
      (eventId) => typeof eventId === "string",
    )
  ) {
    pending.reject(new Error("Tracking service sent an invalid batch acknowledgement."));
    return;
  }
  pending.resolve(acknowledgement);
}

function rejectPendingTrackingBatches(error: Error): void {
  for (const pending of pendingTrackingBatches.values()) {
    clearTimeout(pending.timer);
    pending.reject(error);
  }
  pendingTrackingBatches.clear();
}

function sendTrackingBatch(
  locations: typeof queuedMopedLocations,
): Promise<TrackingBatchAcknowledgement> {
  if (!driverTrackingSocket || !driverTrackingAuthenticated) {
    return Promise.reject(new Error("Driver tracking is disconnected."));
  }
  const batchId = createTrackingEventId();
  return new Promise<TrackingBatchAcknowledgement>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingTrackingBatches.delete(batchId);
      reject(new Error("Buffered driver location batch acknowledgement timed out."));
    }, 15_000);
    pendingTrackingBatches.set(batchId, { resolve, reject, timer });
    try {
      driverTrackingSocket?.send(
        JSON.stringify({
          type: "batch",
          batchId,
          locations: locations.map(({ eventId, orderId, location }) => ({
            ...location,
            eventId,
            orderId,
            latitude: location.lat,
            longitude: location.lng,
            lat: undefined,
            lng: undefined,
          })),
        }),
      );
    } catch (cause) {
      clearTimeout(timer);
      pendingTrackingBatches.delete(batchId);
      reject(cause instanceof Error ? cause : new Error("Could not send GPS batch."));
    }
  });
}

async function flushQueuedMopedLocations(): Promise<void> {
  if (queuedMopedLocationsFlush) return queuedMopedLocationsFlush;
  queuedMopedLocationsFlush = flushQueuedMopedLocationsSerially();
  try {
    await queuedMopedLocationsFlush;
  } finally {
    queuedMopedLocationsFlush = null;
  }
}

async function flushQueuedMopedLocationsSerially(): Promise<void> {
  await hydrateQueuedMopedLocations();
  let changed = false;
  while (
    driverTrackingSocket?.readyState === WebSocket.OPEN &&
    driverTrackingAuthenticated &&
    queuedMopedLocations.length
  ) {
    const staleCount = queuedMopedLocations.filter(
      ({ location }) =>
        Date.now() - Date.parse(location.recordedAt) > MAX_QUEUED_GPS_AGE_MS,
    ).length;
    if (staleCount) {
      for (let index = queuedMopedLocations.length - 1; index >= 0; index -= 1) {
        const queued = queuedMopedLocations[index];
        if (
          queued &&
          Date.now() - Date.parse(queued.location.recordedAt) >
            MAX_QUEUED_GPS_AGE_MS
        ) {
          queuedMopedLocations.splice(index, 1);
        }
      }
      changed = true;
      console.warn(`Discarded ${staleCount} driver GPS fixes older than 24 hours.`);
    }
    const batch = queuedMopedLocations.slice(0, 100);
    if (!batch.length) break;
    try {
      const acknowledgement = await sendTrackingBatch(batch);
      const rejectedEventIds = new Set(acknowledgement.rejectedEventIds);
      const batchEventIds = new Set(batch.map(({ eventId }) => eventId));
      if (
        acknowledgement.acceptedCount + rejectedEventIds.size !== batch.length ||
        rejectedEventIds.size !== acknowledgement.rejectedEventIds.length ||
        [...rejectedEventIds].some((eventId) => !batchEventIds.has(eventId))
      ) {
        throw new Error("Tracking service accepted an incomplete GPS batch.");
      }
      if (rejectedEventIds.size > 0) {
        console.warn(
          `Discarded ${rejectedEventIds.size} buffered GPS fixes rejected by telemetry validation.`,
        );
      }
      const processedEventIds = new Set(batchEventIds);
      for (let index = queuedMopedLocations.length - 1; index >= 0; index -= 1) {
        const queued = queuedMopedLocations[index];
        if (queued && processedEventIds.has(queued.eventId)) {
          queuedMopedLocations.splice(index, 1);
          processedEventIds.delete(queued.eventId);
        }
      }
      changed = true;
    } catch (error) {
      console.warn(
        "Could not flush buffered driver GPS telemetry.",
        error instanceof Error ? error.name : "UnknownError",
      );
      const token = driverTrackingActiveToken;
      closeDriverTrackingSocket();
      if (token) scheduleDriverTrackingReconnect(token);
      if (changed) await persistQueuedMopedLocations();
      return;
    }
    queuedMopedLocations.splice(0, batch.length);
    changed = true;
  }
  if (changed) await persistQueuedMopedLocations();
}

async function queueMopedLocation(
  orderId: string,
  location: DriverPosition,
): Promise<void> {
  await hydrateQueuedMopedLocations();
  if (queuedMopedLocations.length >= MAX_QUEUED_MOPED_LOCATIONS) {
    queuedMopedLocations.shift();
    console.warn("Driver tracking queue reached capacity; discarded the oldest GPS fix.");
  }
  queuedMopedLocations.push({
    eventId: createTrackingEventId(),
    orderId,
    location,
  });
  await persistQueuedMopedLocations();
}

function scheduleDriverTrackingReconnect(token: string): void {
  if (
    driverTrackingReconnectTimer ||
    driverTrackingStopped ||
    !queuedMopedLocations.length
  ) {
    return;
  }
  const delay =
    Math.min(500 * 2 ** driverTrackingRetryAttempt, 15_000) +
    Math.floor(Math.random() * 250);
  driverTrackingRetryAttempt += 1;
  driverTrackingReconnectTimer = setTimeout(() => {
    driverTrackingReconnectTimer = null;
    void (async () => {
      try {
        const latestToken =
          (await getStoredPartnerAccessToken()) ??
          (await refreshMopedTrackingToken(token));
        driverTrackingActiveToken = latestToken;
        await connectDriverTrackingSocket(latestToken);
        await flushQueuedMopedLocations();
        if (queuedMopedLocations.length) {
          scheduleDriverTrackingReconnect(latestToken);
        } else {
          driverTrackingRetryAttempt = 0;
        }
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === EXPIRED_DRIVER_SESSION
        ) {
          return;
        }
        scheduleDriverTrackingReconnect(
          driverTrackingActiveToken ?? token,
        );
      }
    })();
  }, delay);
}

async function refreshMopedTrackingToken(rejectedToken?: string): Promise<string> {
  try {
    return (await refreshPartnerAuthTokens(rejectedToken)).accessToken;
  } catch (cause) {
    if (cause instanceof PartnerSessionExpiredError) {
      await handleExpiredPartnerSession();
      throw new Error(EXPIRED_DRIVER_SESSION, { cause });
    }
    throw cause;
  }
}

function trackingSocketUrl(): string {
  const configured = WS_BASE_URL || baseUrl().replace(/^http/i, "ws");
  const root = configured
    .replace(/\/+$/, "")
    .replace(/\/(?:api\/)?v1$/i, "");
  if (!/^wss?:\/\//i.test(root)) {
    throw new Error("Driver tracking WebSocket URL must use ws:// or wss://.");
  }
  if (!__DEV__ && root.startsWith("ws://")) {
    throw new Error("Driver tracking WebSocket must use WSS outside development.");
  }
  return `${root}/v1/tracking/ws`;
}

function closeDriverTrackingSocket(clearQueue = false): void {
  driverTrackingSocketGeneration += 1;
  const socket = driverTrackingSocket;
  driverTrackingSocket = null;
  driverTrackingAuthenticated = false;
  settleDriverTrackingConnection?.();
  settleDriverTrackingConnection = null;
  driverTrackingConnect = null;
  rejectPendingTrackingBatches(
    new Error("Driver tracking socket disconnected before batch acknowledgement."),
  );
  if (driverTrackingReconnectTimer) {
    clearTimeout(driverTrackingReconnectTimer);
    driverTrackingReconnectTimer = null;
  }
  if (clearQueue) {
    queuedMopedLocations.length = 0;
    queuedMopedLocationsHydrated = true;
    void AsyncStorage.removeItem(DRIVER_TRACKING_QUEUE_STORAGE_KEY).catch(
      (cause: unknown) => {
        console.error("Could not clear the saved driver tracking queue.", cause);
      },
    );
    driverTrackingActiveToken = null;
    driverTrackingRetryAttempt = 0;
  }
  socket?.close();
}

export function stopMopedTrackingSocket(): void {
  driverTrackingStopped = true;
  closeDriverTrackingSocket(true);
}

async function connectDriverTrackingSocket(
  token: string,
  refreshed = false,
): Promise<void> {
  if (driverTrackingAuthenticated && driverTrackingSocket) return;
  if (driverTrackingConnect) return driverTrackingConnect;

  const generation = driverTrackingSocketGeneration;
  driverTrackingConnect = new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      settleDriverTrackingConnection = null;
      clearTimeout(authenticationTimeout);
      if (error) reject(error);
      else resolve();
    };
    settleDriverTrackingConnection = finish;
    const socket = new WebSocket(trackingSocketUrl());
    driverTrackingSocket = socket;
    const authenticationTimeout = setTimeout(() => {
      finish(new Error("Driver tracking WebSocket authentication timed out."));
      socket.close();
    }, 10_000);
    socket.onopen = () => {
      if (generation !== driverTrackingSocketGeneration) {
        socket.close();
        return;
      }
      socket.send(JSON.stringify({ type: "auth", accessToken: token }));
    };
    socket.onmessage = (message) => {
      if (typeof message.data !== "string") return;
      let payload: DriverTrackingMessage;
      try {
        payload = JSON.parse(message.data) as DriverTrackingMessage;
      } catch {
        return;
      }
      if (payload.type === "authenticated") {
        driverTrackingAuthenticated = true;
        driverTrackingRetryAttempt = 0;
        finish();
      } else if (payload.type === "batch.accepted") {
        acknowledgeTrackingBatch(payload.batchId, {
          acceptedCount: payload.acceptedCount,
          rejectedEventIds: payload.rejectedEventIds,
        });
      } else if (payload.type === "error") {
        if (
          !refreshed &&
          (payload.code === "INVALID_TOKEN" || payload.code === "AUTH_REQUIRED")
        ) {
          finish(new Error("DRIVER_TRACKING_TOKEN_EXPIRED"));
        } else {
          console.warn(
            "Driver tracking WebSocket rejected a message.",
            payload.code ?? "UNKNOWN_ERROR",
          );
        }
      }
    };
    socket.onerror = () => {
      finish(new Error("Could not connect to the driver tracking WebSocket."));
    };
    socket.onclose = () => {
      if (driverTrackingSocket === socket) {
        driverTrackingSocket = null;
        driverTrackingAuthenticated = false;
        if (driverTrackingActiveToken) {
          scheduleDriverTrackingReconnect(driverTrackingActiveToken);
        }
      }
      finish(new Error("Driver tracking WebSocket disconnected."));
    };
  }).finally(() => {
    driverTrackingConnect = null;
  });

  try {
    await driverTrackingConnect;
  } catch (error) {
    closeDriverTrackingSocket();
    if (
      !refreshed &&
      error instanceof Error &&
      error.message === "DRIVER_TRACKING_TOKEN_EXPIRED"
    ) {
      const freshToken = await refreshMopedTrackingToken(token);
      return connectDriverTrackingSocket(freshToken, true);
    }
    throw error;
  }
}

export type DriverPosition = Coordinate & {
  mocked: boolean;
  accuracyM: number;
  recordedAt: string;
  headingDeg?: number;
  speedMps?: number;
};

export async function sendMopedLocationOverTrackingSocket(
  orderId: string,
  location: DriverPosition,
): Promise<void> {
  if (!/^ord_[0-9a-f]{8}-[0-9a-f]{4}-[47][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId)) {
    throw new Error("Driver tracking requires a valid order ID.");
  }
  await hydrateQueuedMopedLocations();
  driverTrackingStopped = false;
  let token = await getStoredPartnerAccessToken();
  if (!token) {
    token = await refreshMopedTrackingToken();
  }
  driverTrackingActiveToken = token;
  try {
    await connectDriverTrackingSocket(token);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "DRIVER_TRACKING_TOKEN_EXPIRED"
    ) {
      token = await refreshMopedTrackingToken(token);
      driverTrackingActiveToken = token;
      await connectDriverTrackingSocket(token, true);
    } else {
      if (
        error instanceof Error &&
        /Could not connect|timed out|disconnected/i.test(error.message)
      ) {
        await queueMopedLocation(orderId, location);
        scheduleDriverTrackingReconnect(token);
        return;
      }
      throw error;
    }
  }
  if (!driverTrackingSocket || !driverTrackingAuthenticated) {
    await queueMopedLocation(orderId, location);
    scheduleDriverTrackingReconnect(token);
    return;
  }
  await flushQueuedMopedLocations();
  await queueMopedLocation(orderId, location);
  await flushQueuedMopedLocations();
}

export async function sendDriverLocation(
  location: DriverPosition,
  activeOrderIds: string[] = [],
): Promise<void> {
  try {
    const response = await authenticatedFetch("/v1/driver/location", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(location),
    });
    await parseResponse(response, () => undefined);
  } catch (cause) {
    if (cause instanceof DriverApiError && cause.status < 500) throw cause;
    if (!activeOrderIds.length) throw cause;
    await Promise.all(
      [...new Set(activeOrderIds)].map((orderId) =>
        sendMopedLocationOverTrackingSocket(orderId, location),
      ),
    );
  }
}

export async function updateDriverServiceTier(
  vehicle: {
    vehicleType: DriverVehicleType;
    vehicleRegistration: string;
    serviceTier: DriverServiceTier;
    vehicleMake?: string;
    vehicleModel?: string;
    vehicleYear?: number;
    vehicleColor?: string;
  },
): Promise<void> {
  const response = await authenticatedFetch("/v1/drivers/me/vehicle", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(vehicle),
  });
  await parseResponse(response, (value) => {
    const result = record(value, "vehicle update");
    if (result.updated !== true) {
      throw new Error("Vonix API did not confirm the service category update.");
    }
  });
}

export type DriverPayout = {
  id: string;
  amountAmd: number;
  method: string;
  destination: string | null;
  status: "PENDING" | "PROCESSING" | "PAID" | "REJECTED" | string;
  note: string | null;
  createdAt: string;
  processedAt: string | null;
};

export type DriverDemandZone = {
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  baseMultiplier: number;
  distanceMeters: number | null;
  isDriverInside: boolean;
};

export type DriverDispatchPreferences = {
  serviceTiers?: string[];
  homeMode?: {
    enabled: boolean;
    latitude: number;
    longitude: number;
    radiusKm: number;
  };
  zoneLock?: string[];
};

function parsePayout(value: unknown): DriverPayout {
  const data = record(value, "payout");
  if (
    typeof data.id !== "string" ||
    typeof data.amountAmd !== "number" ||
    !Number.isInteger(data.amountAmd) ||
    typeof data.method !== "string" ||
    typeof data.status !== "string" ||
    typeof data.createdAt !== "string" ||
    !Number.isFinite(Date.parse(data.createdAt))
  ) {
    throw new Error("Driver API returned an invalid payout.");
  }
  return {
    id: data.id,
    amountAmd: data.amountAmd,
    method: data.method,
    destination: typeof data.destination === "string" ? data.destination : null,
    status: data.status,
    note: typeof data.note === "string" ? data.note : null,
    createdAt: data.createdAt,
    processedAt:
      typeof data.processedAt === "string" ? data.processedAt : null,
  };
}

export async function fetchDriverPayouts(): Promise<DriverPayout[]> {
  const response = await authenticatedFetch("/v1/driver/payouts");
  return parseResponse(response, (value) => {
    const data = record(value, "payouts");
    if (!Array.isArray(data.payouts)) {
      throw new Error("Driver API returned an invalid payout list.");
    }
    return data.payouts.map(parsePayout);
  });
}

export async function requestDriverPayout(input: {
  amountAmd: number;
  method: "arca" | "visa" | "idram" | "telcell" | "bank";
  destination: string;
}): Promise<DriverPayout> {
  const response = await authenticatedFetch("/v1/driver/payouts", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-idempotency-key": `payout-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 10)}`,
    },
    body: JSON.stringify(input),
  });
  return parseResponse(response, (value) => {
    const data = record(value, "payout response");
    return parsePayout(data.payout);
  });
}

export async function fetchDriverDemandZones(): Promise<{
  zones: DriverDemandZone[];
  driverOnline: boolean;
}> {
  const response = await authenticatedFetch("/v1/driver/demand-zones");
  return parseResponse(response, (value) => {
    const data = record(value, "demand zones");
    if (!Array.isArray(data.zones)) {
      throw new Error("Driver API returned an invalid demand-zone list.");
    }
    const zones = data.zones.map((zoneValue) => {
      const zone = record(zoneValue, "demand zone");
      if (
        typeof zone.name !== "string" ||
        typeof zone.latitude !== "number" ||
        typeof zone.longitude !== "number" ||
        typeof zone.radiusMeters !== "number" ||
        typeof zone.baseMultiplier !== "number"
      ) {
        throw new Error("Driver API returned an invalid demand zone.");
      }
      return {
        name: zone.name,
        latitude: zone.latitude,
        longitude: zone.longitude,
        radiusMeters: zone.radiusMeters,
        baseMultiplier: zone.baseMultiplier,
        distanceMeters:
          typeof zone.distanceMeters === "number" ? zone.distanceMeters : null,
        isDriverInside: zone.isDriverInside === true,
      };
    });
    return { zones, driverOnline: data.driverOnline === true };
  });
}

export async function updateDriverDispatchPreferences(
  preferences: DriverDispatchPreferences,
): Promise<DriverDispatchPreferences> {
  const response = await authenticatedFetch("/v1/driver/dispatch-preferences", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(preferences),
  });
  return parseResponse(response, (value) => {
    const data = record(value, "dispatch preferences");
    return data.dispatchPreferences as DriverDispatchPreferences;
  });
}

export type DriverDocument = {
  id: string;
  type: string;
  status: string;
  submittedAt: string;
  reviewedAt: string | null;
};

export async function fetchDriverDocuments(): Promise<DriverDocument[]> {
  const response = await authenticatedFetch("/v1/drivers/me/documents");
  return parseResponse(response, (value) => {
    const data = record(value, "documents");
    if (!Array.isArray(data.documents)) {
      throw new Error("Driver API returned an invalid document list.");
    }
    return data.documents.flatMap((doc) => {
      const row = record(doc, "document");
      if (typeof row.id !== "string" || typeof row.type !== "string") return [];
      return [{
        id: row.id,
        type: row.type,
        status: typeof row.status === "string" ? row.status : "PENDING",
        submittedAt: typeof row.submittedAt === "string" ? row.submittedAt : "",
        reviewedAt: typeof row.reviewedAt === "string" ? row.reviewedAt : null,
      }];
    });
  });
}

/* ---------- Fleet vehicle shifts + proof of delivery ---------- */

export type FleetVehicleOption = {
  id: string;
  serviceType: string;
  vehicleClass: string | null;
  makeModel: string;
  color: string | null;
  plateNumber: string | null;
  verificationStatus: string;
  docsExpired: boolean;
  isMine: boolean;
};

export async function fetchFleetVehicles(): Promise<{
  vehicles: FleetVehicleOption[];
  activeShift: { id: string; vehicleId: string; startedAt: string } | null;
}> {
  const response = await authenticatedFetch("/v1/driver/fleet/vehicles");
  return parseResponse(response, (value) => {
    const data = record(value, "fleet vehicles");
    return {
      vehicles: Array.isArray(data.vehicles)
        ? (data.vehicles as FleetVehicleOption[])
        : [],
      activeShift:
        data.activeShift && typeof data.activeShift === "object"
          ? (data.activeShift as { id: string; vehicleId: string; startedAt: string })
          : null,
    };
  });
}

export async function startVehicleShift(vehicleId: string): Promise<void> {
  const response = await authenticatedFetch("/v1/driver/fleet/shift/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ vehicleId }),
  });
  await parseResponse(response, () => undefined);
}

export async function endVehicleShift(): Promise<void> {
  const response = await authenticatedFetch("/v1/driver/fleet/shift/end", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  await parseResponse(response, () => undefined);
}

export async function captureProofOfDelivery(input: {
  orderId: string;
  phase: "pickup" | "dropoff";
  imageBase64: string;
  latitude?: number;
  longitude?: number;
}): Promise<void> {
  const response = await authenticatedFetch(
    `/v1/driver/orders/${encodeURIComponent(input.orderId)}/pod`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phase: input.phase,
        imageBase64: input.imageBase64,
        ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
        ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
      }),
    },
  );
  await parseResponse(response, () => undefined);
}
