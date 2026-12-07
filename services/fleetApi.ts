import { getApiBaseUrl } from "@/config";
import { partnerAuthenticatedFetch } from "@/services/partnerOnboarding";

export type FleetDriver = {
  assignmentId: string;
  assignedAt: string;
  driverId: string;
  name: string;
  isOnline: boolean;
  isVerified: boolean;
  serviceTier: string | null;
  vehicleType: string | null;
  rating: number | null;
};

export type FleetOverview = {
  fleet: {
    id: string;
    name: string;
    sector: string;
    isActive: boolean;
    payoutSharePercent: number;
    agencySharePercent: number;
  };
  drivers: FleetDriver[];
  stats: {
    totalDrivers: number;
    onlineNow: number;
    verified: number;
    tripsCompleted: number;
    activeOrders: number;
  };
};

export type FleetVehicle = {
  id: string;
  serviceType: "CAR" | "MOPED" | "VAN" | "TRUCK" | "MOTORCYCLE" | "SPRINTER";
  vehicleClass: string | null;
  makeModel: string;
  color: string | null;
  plateNumber: string | null;
  insuranceExpiresAt: string | null;
  inspectionExpiresAt: string | null;
  verificationStatus: string;
  isActive: boolean;
  docsExpired: boolean;
  activeShifts: number;
};

export type FleetMapVehicle = {
  driverId: string;
  name: string;
  lat: number;
  lng: number;
  vehicleType: string;
  vehicle: {
    makeModel: string;
    color: string | null;
    plateNumber: string | null;
    vehicleClass: string | null;
  } | null;
  onTrip: boolean;
  activeOrderId: string | null;
};

export type FleetDriverEarnings = {
  driverProfileId: string;
  name: string;
  driverSharePercent: number;
  trips: number;
  grossAmd: number;
  driverAmd: number;
  fleetAmd: number;
};

export type FleetEarnings = {
  days: number;
  totals: Omit<FleetDriverEarnings, "driverProfileId" | "name" | "driverSharePercent">;
  drivers: FleetDriverEarnings[];
};

export type FleetDashboardData = {
  overview: FleetOverview;
  vehicles: FleetVehicle[];
  mapVehicles: FleetMapVehicle[];
  earnings: FleetEarnings;
};

export type NewFleetVehicle = {
  serviceType: FleetVehicle["serviceType"];
  makeModel: string;
  vehicleClass?: string;
  color?: string;
  plateNumber?: string;
};

type JsonRecord = Record<string, unknown>;

function record(value: unknown, name: string): JsonRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Fleet API returned an invalid ${name}.`);
  }
  return value as JsonRecord;
}

function string(value: unknown, name: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Fleet API returned an invalid ${name}.`);
  }
  return value;
}

function nullableString(value: unknown, name: string): string | null {
  if (value === null || value === undefined) return null;
  return string(value, name);
}

function number(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Fleet API returned an invalid ${name}.`);
  }
  return value;
}

function boolean(value: unknown, name: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(`Fleet API returned an invalid ${name}.`);
  }
  return value;
}

function array(value: unknown, name: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`Fleet API returned an invalid ${name}.`);
  }
  return value;
}

function parseFleetDriver(value: unknown): FleetDriver {
  const data = record(value, "driver");
  return {
    assignmentId: string(data.assignmentId, "driver assignment"),
    assignedAt: string(data.assignedAt, "driver assignment date"),
    driverId: string(data.driverId, "driver ID"),
    name: string(data.name, "driver name"),
    isOnline: boolean(data.isOnline, "driver online status"),
    isVerified: boolean(data.isVerified, "driver verification status"),
    serviceTier: nullableString(data.serviceTier, "driver service tier"),
    vehicleType: nullableString(data.vehicleType, "driver vehicle type"),
    rating: data.rating === null || data.rating === undefined
      ? null
      : number(data.rating, "driver rating"),
  };
}

function parseOverview(value: unknown): FleetOverview {
  const data = record(value, "overview");
  const fleet = record(data.fleet, "fleet profile");
  const stats = record(data.stats, "fleet statistics");
  return {
    fleet: {
      id: string(fleet.id, "fleet ID"),
      name: string(fleet.name, "fleet name"),
      sector: string(fleet.sector, "fleet sector"),
      isActive: boolean(fleet.isActive, "fleet status"),
      payoutSharePercent: number(fleet.payoutSharePercent, "fleet payout share"),
      agencySharePercent: number(fleet.agencySharePercent, "fleet agency share"),
    },
    drivers: array(data.drivers, "fleet drivers").map(parseFleetDriver),
    stats: {
      totalDrivers: number(stats.totalDrivers, "total drivers"),
      onlineNow: number(stats.onlineNow, "online drivers"),
      verified: number(stats.verified, "verified drivers"),
      tripsCompleted: number(stats.tripsCompleted, "completed trips"),
      activeOrders: number(stats.activeOrders, "active orders"),
    },
  };
}

function parseVehicle(value: unknown): FleetVehicle {
  const data = record(value, "vehicle");
  const serviceType = string(data.serviceType, "vehicle service type");
  if (
    serviceType !== "CAR" &&
    serviceType !== "MOPED" &&
    serviceType !== "VAN" &&
    serviceType !== "TRUCK" &&
    serviceType !== "MOTORCYCLE" &&
    serviceType !== "SPRINTER"
  ) {
    throw new Error("Fleet API returned an unsupported vehicle service type.");
  }
  return {
    id: string(data.id, "vehicle ID"),
    serviceType,
    vehicleClass: nullableString(data.vehicleClass, "vehicle class"),
    makeModel: string(data.makeModel, "vehicle model"),
    color: nullableString(data.color, "vehicle color"),
    plateNumber: nullableString(data.plateNumber, "vehicle plate"),
    insuranceExpiresAt: nullableString(data.insuranceExpiresAt, "insurance expiry"),
    inspectionExpiresAt: nullableString(data.inspectionExpiresAt, "inspection expiry"),
    verificationStatus: string(data.verificationStatus, "vehicle verification status"),
    isActive: boolean(data.isActive, "vehicle status"),
    docsExpired: boolean(data.docsExpired, "vehicle compliance status"),
    activeShifts: number(data.activeShifts, "vehicle active shifts"),
  };
}

function parseMapVehicle(value: unknown): FleetMapVehicle {
  const data = record(value, "map vehicle");
  const lat = number(data.lat, "driver latitude");
  const lng = number(data.lng, "driver longitude");
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new Error("Fleet API returned an invalid driver location.");
  }
  let vehicle: FleetMapVehicle["vehicle"] = null;
  if (data.vehicle !== null && data.vehicle !== undefined) {
    const vehicleData = record(data.vehicle, "map vehicle details");
    vehicle = {
      makeModel: string(vehicleData.makeModel, "map vehicle model"),
      color: nullableString(vehicleData.color, "map vehicle color"),
      plateNumber: nullableString(vehicleData.plateNumber, "map vehicle plate"),
      vehicleClass: nullableString(vehicleData.vehicleClass, "map vehicle class"),
    };
  }
  return {
    driverId: string(data.driverId, "map driver ID"),
    name: string(data.name, "map driver name"),
    lat,
    lng,
    vehicleType: string(data.vehicleType, "map vehicle type"),
    vehicle,
    onTrip: boolean(data.onTrip, "driver trip status"),
    activeOrderId: nullableString(data.activeOrderId, "active order ID"),
  };
}

function parseEarning(value: unknown): FleetDriverEarnings {
  const data = record(value, "driver earnings");
  return {
    driverProfileId: string(data.driverProfileId, "earning driver ID"),
    name: string(data.name, "earning driver name"),
    driverSharePercent: number(data.driverSharePercent, "driver revenue split"),
    trips: number(data.trips, "driver trip count"),
    grossAmd: number(data.grossAmd, "gross earnings"),
    driverAmd: number(data.driverAmd, "driver earnings"),
    fleetAmd: number(data.fleetAmd, "fleet earnings"),
  };
}

function parseEarnings(value: unknown): FleetEarnings {
  const data = record(value, "earnings");
  const totals = record(data.totals, "earnings totals");
  return {
    days: number(data.days, "earnings period"),
    totals: {
      trips: number(totals.trips, "total trips"),
      grossAmd: number(totals.grossAmd, "gross earnings"),
      driverAmd: number(totals.driverAmd, "driver earnings"),
      fleetAmd: number(totals.fleetAmd, "fleet earnings"),
    },
    drivers: array(data.drivers, "driver earnings").map(parseEarning),
  };
}

async function requestJson<T>(
  path: string,
  parse: (value: unknown) => T,
  init?: RequestInit,
): Promise<T> {
  const response = await partnerAuthenticatedFetch(
    `${getApiBaseUrl("Fleet portal")}${path}`,
    init,
  );
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = typeof payload === "object" && payload !== null
      ? payload as JsonRecord
      : {};
    const message = typeof error.message === "string"
      ? error.message
      : `Fleet portal request failed (${response.status}).`;
    throw new Error(message);
  }
  return parse(payload);
}

export async function fetchFleetDashboard(): Promise<FleetDashboardData> {
  const [overview, vehicles, mapVehicles, earnings] = await Promise.all([
    requestJson("/v1/partner/fleet/overview", parseOverview),
    requestJson("/v1/partner/fleet/vehicles", (value) => {
      const data = record(value, "vehicles");
      return array(data.vehicles, "vehicles").map(parseVehicle);
    }),
    requestJson("/v1/partner/fleet/map", (value) => {
      const data = record(value, "fleet map");
      return array(data.vehicles, "map vehicles").map(parseMapVehicle);
    }),
    requestJson("/v1/partner/fleet/earnings?days=30", parseEarnings),
  ]);
  return { overview, vehicles, mapVehicles, earnings };
}

export async function createFleetVehicle(
  vehicle: NewFleetVehicle,
): Promise<void> {
  if (vehicle.makeModel.trim().length < 2 || vehicle.makeModel.trim().length > 80) {
    throw new Error("Enter a vehicle make and model.");
  }
  await requestJson(
    "/v1/partner/fleet/vehicles",
    (value) => record(value, "created vehicle"),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...vehicle,
        makeModel: vehicle.makeModel.trim(),
      }),
    },
  );
}

export async function updateFleetDriverSplit(
  driverProfileId: string,
  driverSharePercent: number,
): Promise<void> {
  if (
    !driverProfileId.trim() ||
    !Number.isInteger(driverSharePercent) ||
    driverSharePercent < 1 ||
    driverSharePercent > 95
  ) {
    throw new Error("Driver revenue share must be a whole number from 1 to 95.");
  }
  await requestJson(
    `/v1/partner/fleet/drivers/${encodeURIComponent(driverProfileId)}/split`,
    (value) => record(value, "updated revenue split"),
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ driverSharePercent }),
    },
  );
}
