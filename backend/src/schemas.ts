import { OrderType, Role } from "@prisma/client";
import { z } from "zod";
import { merchantIdSchema, orderIdSchema } from "./entityIds.js";
import { normalizeIdentifier } from "./security.js";

const cleanText = (max: number) =>
  z.string().trim().min(1).max(max).refine((value) => !/[\u0000-\u001f<>]/.test(value));

const isValidPhoneIdentifier = (value: string) => {
  const trimmed = value.trim();
  if (trimmed.includes("+") && trimmed.replace(/^\+/, "").includes("+")) {
    return false;
  }
  const normalized = normalizeIdentifier(trimmed);
  return /^\+?[1-9]\d{6,14}$/.test(normalized);
};

export const registerSchema = z.object({
  email: z.email().optional(),
  phone: z.string().min(7).max(24).optional(),
  password: z.string().min(12).max(128),
  firstName: cleanText(80),
  middleName: cleanText(80).optional(),
  lastName: cleanText(80),
  birthDate: z.iso.date().optional(),
  role: z.enum([
    Role.CLIENT,
    Role.RIDE_DRIVER,
    Role.MOPED_COURIER,
    Role.CARGO_DRIVER,
    Role.RESTAURANT_OWNER,
    Role.GROCERY_OWNER,
    Role.PHARMA_BEAUTY_OWNER,
  ]).default(Role.CLIENT),
}).strict().refine((value) => value.email || value.phone, {
  message: "Email or phone is required.",
});

export const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(128),
  cfTurnstileResponse: z.string().max(2048).optional(),
}).strict();

export const otpRequestSchema = z.object({
  identifier: z.string().trim().min(3).max(254),
  channel: z.enum(["email", "phone"]),
  cfTurnstileResponse: z.string().max(2048).optional(),
}).strict().superRefine((value, context) => {
  if (value.channel === "email" && !z.email().safeParse(value.identifier).success) {
    context.addIssue({ code: "custom", path: ["identifier"], message: "Enter a valid email." });
  }
  if (value.channel === "phone" && !isValidPhoneIdentifier(value.identifier)) {
    context.addIssue({ code: "custom", path: ["identifier"], message: "Enter a valid phone number." });
  }
});

export const otpVerifySchema = z.object({
  identifier: z.string().trim().min(3).max(254),
  code: z.string().regex(/^\d{6}$/),
  channel: z.enum(["email", "phone"]),
  cfTurnstileResponse: z.string().max(2048).optional(),
}).strict().superRefine((value, context) => {
  if (value.channel === "email" && !z.email().safeParse(value.identifier).success) {
    context.addIssue({ code: "custom", path: ["identifier"], message: "Enter a valid email." });
  }
  if (value.channel === "phone" && !isValidPhoneIdentifier(value.identifier)) {
    context.addIssue({ code: "custom", path: ["identifier"], message: "Enter a valid phone number." });
  }
});

const orderCreateBaseSchema = z.object({
  type: z.enum(OrderType),
  pickupLabel: cleanText(200),
  pickupLatitude: z.number().min(-90).max(90),
  pickupLongitude: z.number().min(-180).max(180),
  dropoffLabel: cleanText(200),
  dropoffLatitude: z.number().min(-90).max(90),
  dropoffLongitude: z.number().min(-180).max(180),
  fareAmd: z.number().int().min(0).max(10_000_000),
  merchantId: merchantIdSchema.optional(),
  prescriptionObjectKey: z.string().max(512).optional(),
  notes: z.string().trim().max(1000).optional(),
});

const orderStopSchema = z.object({
  location: z.object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  }).strict(),
  label: cleanText(200),
}).strict();
const rideRequestStopSchema = z.union([
  orderStopSchema,
  z.object({
    location: z.object({
      lat: z.number().finite().min(-90).max(90),
      lng: z.number().finite().min(-180).max(180),
    }).strict(),
    description: cleanText(200),
  }).strict().transform(({ location, description }) => ({
    location,
    label: description,
  })),
  z.object({
    location: z.object({
      lat: z.number().finite().min(-90).max(90),
      lng: z.number().finite().min(-180).max(180),
    }).strict(),
  }).strict().transform(({ location }) => ({
    location,
    label: "Intermediate stop",
  })),
  z.object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  }).strict().transform(({ lat, lng }) => ({
    location: { lat, lng },
    label: "Intermediate stop",
  })),
  z.object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
  }).strict().transform(({ latitude, longitude }) => ({
    location: { lat: latitude, lng: longitude },
    label: "Intermediate stop",
  })),
]);
const normalizedRideStopsSchema = z.preprocess(
  (value) =>
    value === null
      ? undefined
      : Array.isArray(value)
        ? value.filter((stop) => stop !== null)
        : value,
  z.array(rideRequestStopSchema).max(6).optional(),
);

const longitudeSchema = z.number().finite().min(-180).max(180);
const latitudeSchema = z.number().finite().min(-90).max(90);
const demoStopCoordinateSchema = z.union([
  z.object({
    lat: latitudeSchema,
    lng: longitudeSchema,
  }).strict(),
  z.object({
    latitude: latitudeSchema,
    longitude: longitudeSchema,
  }).strict().transform(({ latitude, longitude }) => ({
    lat: latitude,
    lng: longitude,
  })),
  z.tuple([longitudeSchema, latitudeSchema]).transform(([lng, lat]) => ({
    lat,
    lng,
  })),
]);

const demoOrderStopSchema = z.union([
  z.object({
    location: demoStopCoordinateSchema,
    label: cleanText(200).optional(),
  }).strict().transform(({ location, label }) => ({
    location,
    label: label ?? "Intermediate stop",
  })),
  z.object({
    lat: latitudeSchema,
    lng: longitudeSchema,
    label: cleanText(200).optional(),
  }).strict().transform(({ lat, lng, label }) => ({
    location: { lat, lng },
    label: label ?? "Intermediate stop",
  })),
  z.object({
    latitude: latitudeSchema,
    longitude: longitudeSchema,
    label: cleanText(200).optional(),
  }).strict().transform(({ latitude, longitude, label }) => ({
    location: { lat: latitude, lng: longitude },
    label: label ?? "Intermediate stop",
  })),
  z.object({
    type: z.literal("Point"),
    coordinates: z.tuple([longitudeSchema, latitudeSchema]),
    label: cleanText(200).optional(),
  }).strict().transform(({ coordinates: [lng, lat], label }) => ({
    location: { lat, lng },
    label: label ?? "Intermediate stop",
  })),
  demoStopCoordinateSchema.transform((location) => ({
    location,
    label: "Intermediate stop",
  })),
]);

export const orderCreateSchema = orderCreateBaseSchema.extend({
  stops: normalizedRideStopsSchema,
}).strict();

export const orderCreateDemoSchema = orderCreateBaseSchema.extend({
  stops: z.preprocess(
    (value) =>
      value === null
        ? undefined
        : Array.isArray(value)
          ? value.filter((stop) => stop !== null)
          : value,
    z.array(demoOrderStopSchema).max(6).optional(),
  ),
}).strict();

const mopedCapacityDetailsSchema = z.object({
  packageType: z.enum(["envelope", "small_box", "thermal_bag"]),
  packageWeightKg: z.number().finite().positive().max(100).optional(),
  packageDimensionsCm: z.object({
    length: z.number().finite().positive().max(300),
    width: z.number().finite().positive().max(300),
    height: z.number().finite().positive().max(300),
  }).strict().optional(),
}).strict();

export const locationSchema = z.object({
  eventId: z.uuid().optional(),
  orderId: orderIdSchema,
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(10_000).optional(),
  headingDeg: z.number().min(0).max(360).optional(),
  speedMps: z.number().min(0).max(150).optional(),
  mocked: z.boolean().optional(),
  recordedAt: z.iso.datetime().optional(),
}).strict();

export const routeQuoteSchema = z.object({
  service: z.enum(["taxi", "moped", "cargo"]),
  rideClass: z
    .enum(["start", "comfort", "comfort_plus", "electro", "multi_place", "business"])
    .optional(),
  deliveryCapacity: mopedCapacityDetailsSchema.optional(),
  origin: z.object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  }).strict(),
  destination: z.object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  }).strict(),
  stops: z.array(z.object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  }).strict()).max(6).optional(),
  scheduledPickupAt: z.iso.datetime().optional(),
  promoCode: z.string().trim().min(2).max(64).optional(),
}).strict().superRefine((value, context) => {
  const waypoints = [value.origin, ...(value.stops ?? []), value.destination];
  const first = waypoints[0];
  const last = waypoints[waypoints.length - 1];
  if (first && last && first.lat === last.lat && first.lng === last.lng) {
    context.addIssue({
      code: "custom",
      path: ["destination"],
      message: "Pickup and drop-off must be different locations.",
    });
  }
  if (waypoints.some((point, index) => index > 0 &&
    point.lat === waypoints[index - 1]?.lat &&
    point.lng === waypoints[index - 1]?.lng)) {
    context.addIssue({
      code: "custom",
      path: ["stops"],
      message: "Consecutive route stops must be different locations.",
    });
  }
  if (value.rideClass && value.service !== "taxi") {
    context.addIssue({
      code: "custom",
      path: ["rideClass"],
      message: "Ride class can only be supplied for taxi quotes.",
    });
  }
  if (value.deliveryCapacity && value.service !== "moped") {
    context.addIssue({
      code: "custom",
      path: ["deliveryCapacity"],
      message: "Delivery capacity details are only valid for moped quotes.",
    });
  }
  if (
    value.scheduledPickupAt &&
    Date.parse(value.scheduledPickupAt) <= Date.now()
  ) {
    context.addIssue({
      code: "custom",
      path: ["scheduledPickupAt"],
      message: "Scheduled pickup must be in the future.",
    });
  }
});

const mopedDeliverySchema = z.object({
  service: z.literal("moped"),
  ...mopedCapacityDetailsSchema.shape,
  recipientName: cleanText(120),
  recipientPhone: z.string().trim().min(7).max(24),
  apartment: z.string().trim().max(80),
  doorToDoor: z.boolean(),
  prohibitedGoodsConfirmed: z.literal(true),
}).strict();

const cargoDeliverySchema = z.object({
  service: z.literal("cargo"),
  vehicleClass: z.enum(["small_van", "medium_truck", "heavy_mover"]),
  movers: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  packingMaterials: z.boolean(),
  addOnFareAmd: z.number().int().min(0).max(10_000_000),
}).strict();

const rideOptionsSchema = z.object({
  childSeat: z.boolean(),
  petTransport: z.boolean(),
  driverInstructions: z.string().trim().max(500).optional(),
  bookForSomeoneElse: z.boolean(),
  passengerName: z.string().trim().max(120).optional(),
  passengerPhone: z.string().trim().max(24).optional(),
  accessibilityOptions: z.array(z.enum([
    "wheelchair_access",
    "extra_time",
    "hearing_support",
  ])).max(3),
}).strict();

export const rideRequestSchema = z.object({
  service: z.enum(["taxi", "moped", "cargo"]),
  origin: z.object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  }).strict(),
  destination: z.object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  }).strict(),
  stops: normalizedRideStopsSchema,
  rideOptions: rideOptionsSchema.optional(),
  pickupLabel: cleanText(200),
  dropoffLabel: cleanText(200),
  quoteId: z.uuid(),
  paymentMethod: z.enum(["cash", "card", "business"]),
  vehicleOptionId: z.string().trim().min(1).max(128).optional(),
  deliveryDetails: z.union([mopedDeliverySchema, cargoDeliverySchema]).optional(),
  scheduledPickupAt: z.iso.datetime().optional(),
  promoCode: z.string().trim().min(2).max(64).optional(),
}).strict().superRefine((value, context) => {
  const waypoints = [
    value.origin,
    ...(value.stops ?? []).map((stop) => stop.location),
    value.destination,
  ];
  const first = waypoints[0];
  const last = waypoints[waypoints.length - 1];
  if (first && last && first.lat === last.lat && first.lng === last.lng) {
    context.addIssue({
      code: "custom",
      path: ["destination"],
      message: "Pickup and drop-off must be different locations.",
    });
  }
  if (waypoints.some((point, index) => index > 0 &&
    point.lat === waypoints[index - 1]?.lat &&
    point.lng === waypoints[index - 1]?.lng)) {
    context.addIssue({
      code: "custom",
      path: ["stops"],
      message: "Consecutive route stops must be different locations.",
    });
  }
  if (value.service === "taxi" && value.deliveryDetails) {
    context.addIssue({
      code: "custom",
      path: ["deliveryDetails"],
      message: "Delivery details are only valid for delivery requests.",
    });
  }
  if (value.service !== "taxi" && value.rideOptions) {
    context.addIssue({
      code: "custom",
      path: ["rideOptions"],
      message: "Ride options are only valid for taxi requests.",
    });
  }
  if (
    value.rideOptions?.bookForSomeoneElse &&
    (!value.rideOptions.passengerName?.trim() ||
      !value.rideOptions.passengerPhone?.trim())
  ) {
    context.addIssue({
      code: "custom",
      path: ["rideOptions"],
      message: "Passenger name and phone are required when booking for someone else.",
    });
  }
  if (
    value.deliveryDetails &&
    value.deliveryDetails.service !== value.service
  ) {
    context.addIssue({
      code: "custom",
      path: ["deliveryDetails"],
      message: "Delivery details do not match the selected service.",
    });
  }
  if (
    value.scheduledPickupAt &&
    Date.parse(value.scheduledPickupAt) <= Date.now()
  ) {
    context.addIssue({
      code: "custom",
      path: ["scheduledPickupAt"],
      message: "Scheduled pickup must be in the future.",
    });
  }
});

export const onlineSchema = z.object({ isOnline: z.boolean() }).strict();
