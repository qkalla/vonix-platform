export type ServiceType = "taxi" | "moped" | "cargo";
export type CargoVehicleClass = "small_van" | "medium_truck" | "heavy_mover";
export type VehicleServiceTier =
  | "START"
  | "COMFORT"
  | "BUSINESS"
  | "MOPED_EXPRESS"
  | "CARGO"
  | "FOOD_DELIVERY"
  | "GROCERY"
  | "PHARMACY";
export type ChainRouteMetadata = {
  currentTrip: Coordinate[];
  approach: Coordinate[];
  dropoffToPickupMeters: number;
  approachEtaSeconds: number;
  currentTripEtaSeconds: number;
};

export type DynamicGeoPoint = {
  lat: number;
  lng: number;
};

export type UniversalAddress = {
  location: DynamicGeoPoint;
  description: string;
};

export type Coordinate = DynamicGeoPoint;
export type VonixPlace = UniversalAddress;

export type RideOptions = {
  childSeat: boolean;
  petTransport: boolean;
  driverInstructions: string;
  bookForSomeoneElse: boolean;
  passengerName: string;
  passengerPhone: string;
  accessibilityOptions: (
    | "wheelchair_access"
    | "extra_time"
    | "hearing_support"
  )[];
};

export type RequestStatus =
  | "matching"
  | "driver_assigned"
  | "en_route"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "failed";

export type TripHistoryItem = {
  requestId: string;
  status: "completed";
  service: ServiceType;
  origin: VonixPlace;
  destination: VonixPlace;
  fareAmd: number;
  completedAt: string;
};

export type CompletedTripSummary = {
  requestId: string;
  service: ServiceType;
  origin: VonixPlace;
  destination: VonixPlace;
  fareAmd: number | null;
  distanceMeters: number | null;
  durationSeconds: number | null;
  driver: Driver | null;
  completedAt: string;
};

export type Driver = {
  id: string;
  name: string;
  vehicle: string;
  vehicleRegistration?: string | null;
  vehicleMakeModel?: string | null;
  vehicleColor?: string | null;
  plateNumber?: string | null;
  phone?: string | null;
  rating: number | null;
  serviceTier?: VehicleServiceTier | null;
};

export type TrafficSegment = {
  coords: [number, number][];
  congestion: "low" | "moderate" | "heavy";
};

export type RouteQuote = {
  id: string;
  dispatchCapacity?: "standard" | "car" | "moped" | "cargo";
  distanceMeters: number;
  durationSeconds: number;
  etaMinutes?: number;
  estimatedFare?: boolean;
  trafficDelaySeconds?: number;
  surgeMultiplier?: number;
  fareAmd: number;
  welcomeDiscountAmd?: number;
  promoDiscountAmd?: number;
  promoCode?: string | null;
  platformCommissionAmd?: number;
  driverEarningsAmd?: number;
  route: Coordinate[];
  trafficSegments?: TrafficSegment[];
};

export type FareTier =
  | "start"
  | "comfort"
  | "comfort_plus"
  | "electro"
  | "multi_place"
  | "business";

export interface VonixState {
  origin: VonixPlace | null;
  stops: (VonixPlace | null)[];
  destination: VonixPlace | null;
  service: ServiceType;
  bookingService: ServiceType | null;
  cargoVehicleClass: CargoVehicleClass;
  driverNavigationMinimized: boolean;
  quote: RouteQuote | null;
  lockedQuoteId: string | null;
  lockedFareAmd: number | null;
  lockedFareTier: FareTier | null;
  quoteStatus: "idle" | "loading" | "ready" | "failed";
  quoteError: string | null;
  quoteEpoch: number;
  requestId: string | null;
  terminalRequestId: string | null;
  activeStartedAt: string | null;
  etaAt: string | null;
  routeDurationSeconds: number | null;
  completedRequestId: string | null;
  completedTrip: CompletedTripSummary | null;
  requestStatus: RequestStatus | null;
  driver: Driver | null;
  driverLocation: Coordinate | null;
  rematchGeneration: number;
  bookingStatus: "idle" | "submitting" | "active" | "failed";
  cancellationPending: boolean;
  bookingError: string | null;
  history: TripHistoryItem[];
}

export type RootState = {
  vonix: VonixState;
};
