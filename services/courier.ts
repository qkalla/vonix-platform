import { File } from "expo-file-system";
import { getApiBaseUrl } from "@/config";
import {
  getPartnerAccessToken,
  partnerAuthenticatedFetch,
} from "@/services/partnerOnboarding";
import type { Coordinate } from "@/type";

export type MopedLicenseCategory = "A" | "AM" | "A1";
export type MopedDocumentKind =
  | "identity_front"
  | "identity_back"
  | "license_front"
  | "license_back"
  | "vehicle_registration"
  | "insulated_bag_photo";

export type MopedCourierDocument = {
  kind: MopedDocumentKind;
  uri: string;
};

export type CourierPlace = {
  label: string;
  location: Coordinate;
};

export type CourierDeliveryStatus =
  | "accepted"
  | "en_route_pickup"
  | "arrived"
  | "collected"
  | "in_transit"
  | "delivered";

export type CourierReviewStatus =
  | "not_started"
  | "pending"
  | "activation_in_process"
  | "on_hold"
  | "approved"
  | "rejected";

export type CourierDelivery = {
  deliveryId: string;
  orderNumber: string;
  status: CourierDeliveryStatus;
  fareAmd: number;
  driverPayoutAmd: number;
  distanceMeters: number;
  restaurant: string;
  packageCategory: string;
  packageWeightKg: number;
  pickup: CourierPlace;
  dropoff: CourierPlace;
  pickupVerificationRequired?: boolean;
  pickupVerified?: boolean;
};

export type CourierOffer = Omit<CourierDelivery, "status"> & {
  offerExpiresAt: string;
};

export type MopedCourierDashboard = {
  online: boolean;
  documentsStatus: CourierReviewStatus;
  courierLocation: Coordinate | null;
  offers: CourierOffer[];
  activeDelivery: CourierDelivery | null;
};

export type CourierApplicationResult = {
  applicationId: string;
  status: "pending" | "approved" | "rejected";
};

export class CourierApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "CourierApiError";
  }
}

const deliveryProgression: readonly CourierDeliveryStatus[] = [
  "accepted",
  "en_route_pickup",
  "arrived",
  "collected",
  "in_transit",
  "delivered",
];

function apiUrl(): string {
  return getApiBaseUrl("Moped courier");
}

function createMopedAcceptanceKey(): string {
  const randomPart = Math.random().toString(36).slice(2) || "0";
  return `moped-accept-${Date.now()}-${randomPart}`;
}

async function courierFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  try {
    return await partnerAuthenticatedFetch(input, init);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    if (/fetch failed|network request failed|could not connect|connection refused|NSURLErrorDomain/i.test(message)) {
      throw new Error(
        "Cannot reach Vonix courier services. Check that the API is running and this device is on the same network.",
        { cause },
      );
    }
    throw cause;
  }
}

function object(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Courier API returned an invalid ${name}.`);
  }
  return value as Record<string, unknown>;
}

function nonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function parseStatus(
  value: unknown,
  name: string,
): CourierReviewStatus {
  if (
    value !== "not_started" &&
    value !== "pending" &&
    value !== "activation_in_process" &&
    value !== "on_hold" &&
    value !== "approved" &&
    value !== "rejected"
  ) {
    throw new Error(`Courier API returned an invalid ${name}.`);
  }
  return value;
}

function parsePlace(value: unknown): CourierPlace {
  const place = object(value, "delivery location");
  const location = object(place.location, "delivery coordinates");
  if (
    typeof place.label !== "string" ||
    !place.label.trim() ||
    typeof location.lat !== "number" ||
    !Number.isFinite(location.lat) ||
    location.lat < -90 ||
    location.lat > 90 ||
    typeof location.lng !== "number" ||
    !Number.isFinite(location.lng) ||
    location.lng < -180 ||
    location.lng > 180
  ) {
    throw new Error("Courier API returned invalid delivery coordinates.");
  }
  return {
    label: place.label,
    location: { lat: location.lat, lng: location.lng },
  };
}

function parseDeliveryFields(
  delivery: Record<string, unknown>,
): Omit<CourierOffer, "offerExpiresAt"> {
  if (
    typeof delivery.deliveryId !== "string" ||
    !delivery.deliveryId.trim() ||
    typeof delivery.orderNumber !== "string" ||
    !/^\d{8}$/u.test(delivery.orderNumber) ||
    !nonNegative(delivery.fareAmd) ||
    !nonNegative(delivery.driverPayoutAmd) ||
    !nonNegative(delivery.distanceMeters) ||
    typeof delivery.restaurant !== "string" ||
    !delivery.restaurant.trim() ||
    typeof delivery.packageCategory !== "string" ||
    !delivery.packageCategory.trim() ||
    !nonNegative(delivery.packageWeightKg) ||
    delivery.packageWeightKg > 20 ||
    (delivery.pickupVerificationRequired !== undefined &&
      typeof delivery.pickupVerificationRequired !== "boolean") ||
    (delivery.pickupVerified !== undefined &&
      typeof delivery.pickupVerified !== "boolean")
  ) {
    throw new Error("Courier API returned an invalid moped delivery.");
  }
  return {
    deliveryId: delivery.deliveryId,
    orderNumber: delivery.orderNumber,
    fareAmd: delivery.fareAmd,
    driverPayoutAmd: delivery.driverPayoutAmd,
    distanceMeters: delivery.distanceMeters,
    restaurant: delivery.restaurant,
    packageCategory: delivery.packageCategory,
    packageWeightKg: delivery.packageWeightKg,
    pickup: parsePlace(delivery.pickup),
    dropoff: parsePlace(delivery.dropoff),
    pickupVerificationRequired:
      delivery.pickupVerificationRequired === true,
    pickupVerified: delivery.pickupVerified === true,
  };
}

function parseDelivery(value: unknown): CourierDelivery {
  const envelope = object(value, "delivery");
  const delivery =
    "delivery" in envelope
      ? object(envelope.delivery, "delivery")
      : envelope;
  if (
    typeof delivery.status !== "string" ||
    !deliveryProgression.includes(delivery.status as CourierDeliveryStatus)
  ) {
    throw new Error("Courier API returned an invalid moped delivery status.");
  }
  return {
    ...parseDeliveryFields(delivery),
    status: delivery.status as CourierDeliveryStatus,
  };
}

function parseOffer(value: unknown): CourierOffer {
  const offer = object(value, "delivery offer");
  if (
    typeof offer.offerExpiresAt !== "string" ||
    !Number.isFinite(Date.parse(offer.offerExpiresAt))
  ) {
    throw new Error("Courier API returned an invalid offer expiry.");
  }
  return {
    ...parseDeliveryFields(offer),
    offerExpiresAt: offer.offerExpiresAt,
  };
}

async function authorizedHeaders(): Promise<HeadersInit> {
  const token = await getPartnerAccessToken();
  if (!token) {
    throw new Error("Sign in to your Vonix courier account to continue.");
  }
  return { Authorization: `Bearer ${token}` };
}

async function parseResponse<T>(
  response: Response,
  parse: (value: unknown) => T,
): Promise<T> {
  if (!response.ok) {
    let message = `Courier API returned ${response.status}.`;
    let code: string | undefined;
    const errorBody: unknown = await response.json().catch(() => null);
    if (
      typeof errorBody === "object" &&
      errorBody !== null &&
      "code" in errorBody &&
      typeof errorBody.code === "string"
    ) {
      code = errorBody.code;
    }
    if (
      typeof errorBody === "object" &&
      errorBody !== null &&
      "message" in errorBody &&
      typeof errorBody.message === "string"
    ) {
      message = errorBody.message;
    } else if (
      typeof errorBody === "object" &&
      errorBody !== null &&
      "error" in errorBody &&
      typeof errorBody.error === "object" &&
      errorBody.error !== null &&
      ("message" in errorBody.error ||
        "code" in errorBody.error)
    ) {
      if (
        "message" in errorBody.error &&
        typeof errorBody.error.message === "string"
      ) {
        message = errorBody.error.message;
      }
      if (
        "code" in errorBody.error &&
        typeof errorBody.error.code === "string"
      ) {
        code = errorBody.error.code;
      }
    }
    throw new CourierApiError(message, response.status, code);
  }
  if (response.status === 204) return parse(undefined);
  return parse(await response.json());
}

export async function submitMopedCourierApplication(input: {
  applicationId: string;
  licenseCategory: MopedLicenseCategory;
  licensePlate: string;
  insulatedBagVerified: boolean;
  documents: MopedCourierDocument[];
}): Promise<CourierApplicationResult> {
  const requiredDocuments: readonly MopedDocumentKind[] = [
    "identity_front",
    "identity_back",
    "license_front",
    "license_back",
    "vehicle_registration",
    "insulated_bag_photo",
  ];
  if (
    !input.applicationId.trim() ||
    !/^[A-Z0-9-]{3,12}$/.test(input.licensePlate) ||
    !input.insulatedBagVerified ||
    requiredDocuments.some(
      (kind) => !input.documents.some((document) => document.kind === kind && document.uri),
    )
  ) {
    throw new Error("Complete all moped documents, plate, and bag verification first.");
  }

  const form = new FormData();
  form.append("applicationId", input.applicationId);
  form.append("licenseCategory", input.licenseCategory);
  form.append("licensePlate", input.licensePlate);
  form.append("insulatedBagVerified", "true");
  for (const document of input.documents) {
    form.append(document.kind, new File(document.uri));
  }

  const response = await courierFetch(`${apiUrl()}/v1/courier/moped/applications`, {
    method: "POST",
    headers: await authorizedHeaders(),
    body: form,
  });
  return parseResponse(response, (value) => {
    const result = object(value, "application result");
    if (
      result.applicationId !== input.applicationId ||
      (result.status !== "pending" &&
        result.status !== "approved" &&
        result.status !== "rejected")
    ) {
      throw new Error("Courier API returned an invalid moped application result.");
    }
    return {
      applicationId: result.applicationId,
      status: result.status,
    };
  });
}

export async function fetchMopedCourierDashboard(): Promise<MopedCourierDashboard> {
  const response = await courierFetch(`${apiUrl()}/v1/courier/moped/dashboard`, {
    headers: await authorizedHeaders(),
  });
  return parseResponse(response, (value) => {
    const dashboard = object(value, "dashboard");
    if (
      typeof dashboard.online !== "boolean" ||
      !Array.isArray(dashboard.offers)
    ) {
      throw new Error("Courier API returned an invalid moped dashboard.");
    }
    return {
      online: dashboard.online,
      documentsStatus: parseStatus(dashboard.documentsStatus, "document status"),
      courierLocation:
        dashboard.courierLocation === null ||
        dashboard.courierLocation === undefined
          ? null
          : (() => {
              const point = object(dashboard.courierLocation, "courier location");
              if (
                typeof point.lat !== "number" ||
                !Number.isFinite(point.lat) ||
                point.lat < -90 ||
                point.lat > 90 ||
                typeof point.lng !== "number" ||
                !Number.isFinite(point.lng) ||
                point.lng < -180 ||
                point.lng > 180
              ) {
                throw new Error("Courier API returned invalid courier coordinates.");
              }
              return { lat: point.lat, lng: point.lng };
            })(),
      offers: dashboard.offers.map(parseOffer),
      activeDelivery:
        dashboard.activeDelivery === null
          ? null
          : parseDelivery(dashboard.activeDelivery),
    };
  });
}

export async function setMopedCourierAvailability(
  online: boolean,
): Promise<boolean> {
  const response = await courierFetch(`${apiUrl()}/v1/courier/moped/availability`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...(await authorizedHeaders()),
    },
    body: JSON.stringify({ online }),
  });
  return parseResponse(response, (value) => {
    const result = object(value, "availability");
    if (typeof result.online !== "boolean") {
      throw new Error("Courier API returned an invalid availability status.");
    }
    return result.online;
  });
}

export async function acceptMopedDelivery(
  deliveryId: string,
): Promise<CourierDelivery> {
  const response = await courierFetch(
    `${apiUrl()}/v1/courier/moped/deliveries/${encodeURIComponent(deliveryId)}/accept`,
    {
      method: "POST",
      headers: {
        ...(await authorizedHeaders()),
        "X-Idempotency-Key": createMopedAcceptanceKey(),
      },
    },
  );
  return parseResponse(response, (value) => {
    const delivery = parseDelivery(value);
    if (
      delivery.deliveryId !== deliveryId ||
      delivery.status !== "en_route_pickup"
    ) {
      throw new Error("Courier API did not confirm delivery acceptance.");
    }
    return delivery;
  });
}

export async function advanceMopedDelivery(
  deliveryId: string,
  currentStatus: CourierDeliveryStatus,
): Promise<CourierDelivery> {
  const index = deliveryProgression.indexOf(currentStatus);
  const nextStatus = deliveryProgression[index + 1];
  if (!nextStatus || currentStatus === "delivered") {
    throw new Error("This delivery has no further courier status.");
  }
  const response = await courierFetch(
    `${apiUrl()}/v1/courier/moped/deliveries/${encodeURIComponent(deliveryId)}/status`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...(await authorizedHeaders()),
      },
      body: JSON.stringify({ status: nextStatus }),
    },
  );
  return parseResponse(response, (value) => {
    const delivery = parseDelivery(value);
    if (
      delivery.deliveryId !== deliveryId ||
      delivery.status !== nextStatus
    ) {
      throw new Error("Courier API did not confirm the delivery status update.");
    }
    return delivery;
  });
}
