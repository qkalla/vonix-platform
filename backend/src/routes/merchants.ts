import {
  CatalogCategory,
  MerchantDocumentType,
  OrderStatus,
  OrderItemAvailability,
  OrderType,
  PartnerAgreementType,
  PaymentMethod,
  Prisma,
  Role,
  StoreOrderStatus,
  VerificationStatus,
} from "@prisma/client";
import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import type { ServerResponse } from "node:http";
import { z } from "zod";
import { prisma } from "../db.js";
import { recordFullCardRefund } from "../merchantAcceptance.js";
import { ApiError } from "../errors.js";
import {
  getMerchantCatalog,
  invalidateMerchantCatalog,
} from "../catalogCache.js";
import {
  dispatchAttemptedDriversKey,
  dispatchOfferKey,
  dispatchSearchStartedAtKey,
  ORDER_STATUS_EVENTS_CHANNEL,
  publishDriverOrderCreated,
  redis,
  redisSubscriber,
  releaseDispatchOfferTarget,
  releaseMopedDispatchOffer,
} from "../redis.js";
import { publishOrderStatus } from "../websocket/tracking.js";
import {
  createPickupVerification,
  decryptPickupVerificationPin,
} from "../pickupVerification.js";
import {
  type BallerineDocument,
  createBallerineDocumentUrl,
  isBallerineConfigured,
  startBallerineWorkflow,
} from "../ballerine.js";
import {
  encryptBankIban,
  normalizeAndValidateIban,
} from "../merchantBanking.js";
import { merchantIdSchema, orderIdSchema } from "../entityIds.js";
import { wakeOrderRequestScans } from "../scanFlags.js";
import { encryptPII } from "../fieldCrypto.js";
import { branchOpenNow } from "../branchOperations.js";
import { detectYerevanDistrict } from "../yerevanDistricts.js";
import { dispatchCapacityForOrder } from "../dispatchService.js";
import { PARTNER_AGREEMENT_VERSION } from "../partnerAgreements.js";
import { geocodeAddress } from "./places.js";
import {
  calculatePricingReceipt,
  DEFAULT_PLATFORM_COMMISSION_RATE,
  isPricingReceipt,
  MERCHANT_COMMISSION_RATE,
  MOPED_PLATFORM_COMMISSION_RATE,
  publicReceiptLines,
  RIDE_PLATFORM_COMMISSION_RATE,
} from "../pricing.js";

const MAX_COURIER_DISPATCH_CALLS = 2;
const merchantOrderControlSchema = z.object({
  action: z.enum(["hold", "resume"]),
}).strict();
const merchantOrderEditSchema = z.object({
  items: z.array(z.object({
    itemId: z.string().cuid(),
    quantity: z.number().int().min(0).max(99),
  }).strict()).min(1).max(100),
  additions: z.array(z.object({
    catalogItemId: z.string().cuid(),
    quantity: z.number().int().min(1).max(99),
  }).strict()).max(100).default([]),
  notes: z.string().trim().max(1000),
}).strict();

const secureImageUrl = z
  .url()
  .max(2048)
  .refine(
    (value) => new URL(value).protocol === "https:",
    "Image URLs must use HTTPS."
  );

const merchantSchema = z
  .object({
    businessName: z.string().trim().min(2).max(160),
    category: z.enum(CatalogCategory),
    address: z.string().trim().min(2).max(300),
    shopActivity: z.string().trim().min(2).max(80).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    imageUrl: secureImageUrl.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.latitude === undefined) !== (value.longitude === undefined)) {
      context.addIssue({
        code: "custom",
        message: "Provide both coordinates or neither.",
        path: ["latitude"],
      });
    }
  });

const merchantIdParams = z.object({ merchantId: merchantIdSchema }).strict();
const sectionParams = merchantIdParams
  .extend({ sectionId: z.string().cuid() })
  .strict();
const productParams = merchantIdParams
  .extend({ productId: z.string().cuid() })
  .strict();
const optionGroupSchema = z
  .object({
    label: z.string().trim().min(1).max(100),
    required: z.boolean().default(false),
    minSelections: z.number().int().min(0).max(20).default(0),
    maxSelections: z.number().int().min(1).max(20).default(1),
    options: z
      .array(
        z
          .object({
            label: z.string().trim().min(1).max(100),
            priceAmd: z.number().int().min(0).max(10_000_000),
          })
          .strict()
      )
      .min(1)
      .max(50),
  })
  .strict()
  .superRefine((group, context) => {
    if (group.maxSelections > group.options.length) {
      context.addIssue({
        code: "custom",
        message: "Selection limit exceeds the option count.",
        path: ["maxSelections"],
      });
    }
    if (group.required && group.minSelections === 0) {
      context.addIssue({
        code: "custom",
        message: "Required groups must require at least one option.",
        path: ["minSelections"],
      });
    }
  });
const sectionI18nSchema = z
  .object({
    name: z
      .object({
        en: z.string().max(120).optional(),
        hy: z.string().max(120).optional(),
        ru: z.string().max(120).optional(),
        fr: z.string().max(120).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const sectionSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
    i18n: sectionI18nSchema.optional(),
    iconUrl: z.string().trim().max(300).optional(),
  })
  .strict();
const productSchema = z
  .object({
    sectionId: z.string().cuid(),
    name: z.string().trim().min(1).max(160),
    description: z.string().trim().max(2000).optional(),
    category: z.enum(CatalogCategory),
    priceAmd: z.number().int().min(0).max(10_000_000),
    imageUrl: secureImageUrl.optional(),
    modelGlbPath: z.string().trim().max(2048).optional(),
    sku: z.string().trim().max(100).optional(),
    barcode: z.string().trim().max(100).optional(),
    isInStock: z.boolean().optional(),
    requiresPrescription: z.boolean().default(false),
    weightGrams: z.number().int().positive().max(1_000_000).optional(),
    lengthCm: z.number().int().positive().max(300).optional(),
    widthCm: z.number().int().positive().max(300).optional(),
    heightCm: z.number().int().positive().max(300).optional(),
    optionGroups: z.array(optionGroupSchema).max(20).optional(),
  })
  .strict();
const productUpdateSchema = productSchema
  .omit({ sectionId: true })
  .partial()
  .strict();
const inventorySchema = z.object({ isInStock: z.boolean() }).strict();
const availabilitySchema = z.object({ acceptsOrders: z.boolean() }).strict();
const merchantDocumentRoot = fileURLToPath(
  new URL("../../private-uploads/merchant-documents/", import.meta.url)
);
const merchantVerificationDocumentFields = {
  businessLicense: {
    type: MerchantDocumentType.BUSINESS_LICENSE,
    category: "business_document",
  },
  taxRegistration: {
    type: MerchantDocumentType.TAX_REGISTRATION,
    category: "business_document",
  },
  healthPermit: {
    type: MerchantDocumentType.HEALTH_PERMIT,
    category: "business_document",
  },
  ownerId: {
    type: MerchantDocumentType.OWNER_ID,
    category: "identity_document",
  },
} as const;
type MerchantVerificationDocumentField =
  keyof typeof merchantVerificationDocumentFields;

function merchantDocumentExtension(
  buffer: Buffer,
  mimeType: string
): "jpg" | "png" | "pdf" {
  if (
    mimeType === "image/jpeg" &&
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  )
    return "jpg";
  if (
    mimeType === "image/png" &&
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return "png";
  if (
    mimeType === "application/pdf" &&
    buffer.subarray(0, 5).toString("ascii") === "%PDF-"
  )
    return "pdf";
  throw new ApiError(
    400,
    "DOCUMENT_FORMAT_NOT_SUPPORTED",
    "Upload valid JPEG, PNG, or PDF business documents."
  );
}

function optionGroupCreateData(groups: z.infer<typeof optionGroupSchema>[]) {
  return groups.map((group, index) => ({
    label: group.label,
    required: group.required,
    minSelections: group.minSelections,
    maxSelections: group.maxSelections,
    sortOrder: index,
    options: {
      create: group.options.map((option, optionIndex) => ({
        label: option.label,
        priceDeltaAmd: option.priceAmd,
        sortOrder: optionIndex,
      })),
    },
  }));
}

function kitchenStatus(storeStatus: StoreOrderStatus | null) {
  if (storeStatus === StoreOrderStatus.PENDING || storeStatus === null)
    return "incoming";
  if (storeStatus === StoreOrderStatus.READY_FOR_PICKUP) return "ready";
  return "preparing";
}

export function actionAlreadyApplied(
  action: "accept" | "preparing" | "ready" | "dispatch",
  storeStatus: StoreOrderStatus | null
): boolean {
  if (action === "dispatch") {
    return false;
  }
  if (action === "accept") {
    return (
      storeStatus === StoreOrderStatus.ACCEPTED ||
      storeStatus === StoreOrderStatus.PREPARING ||
      storeStatus === StoreOrderStatus.READY_FOR_PICKUP
    );
  }
  if (action === "preparing") {
    return (
      storeStatus === StoreOrderStatus.PREPARING ||
      storeStatus === StoreOrderStatus.READY_FOR_PICKUP
    );
  }
  return storeStatus === StoreOrderStatus.READY_FOR_PICKUP;
}

export function canDispatchAnotherCourier(
  courierDispatchCalls: number,
  courierAssigned: boolean,
): boolean {
  return (
    !courierAssigned &&
    Number.isInteger(courierDispatchCalls) &&
    courierDispatchCalls >= 0 &&
    courierDispatchCalls < MAX_COURIER_DISPATCH_CALLS
  );
}

export function sourceStatusesForAction(
  action: "accept" | "preparing" | "ready" | "dispatch"
): StoreOrderStatus[] {
  if (action === "accept") return [StoreOrderStatus.PENDING];
  if (action === "preparing") return [StoreOrderStatus.ACCEPTED];
  return [StoreOrderStatus.ACCEPTED, StoreOrderStatus.PREPARING];
}

export function courierDispatchTime(
  acceptedAt: Date,
  prepMinutes: number,
  fraction = 0.5
): Date {
  if (
    !Number.isInteger(prepMinutes) ||
    prepMinutes < 5 ||
    prepMinutes > 120 ||
    fraction !== 0.5
  ) {
    throw new Error(
      "Courier dispatch must be scheduled at half of a valid prep duration."
    );
  }
  return new Date(acceptedAt.getTime() + prepMinutes * 60_000 * fraction);
}

export function canMerchantCancelOrder(
  status: OrderStatus,
  pickupVerifiedAt: Date | null,
): boolean {
  const cancellableStatuses = new Set<OrderStatus>([
    OrderStatus.REQUESTED,
    OrderStatus.ACCEPTED,
    OrderStatus.DRIVER_EN_ROUTE,
    OrderStatus.ARRIVED_AT_PICKUP,
    OrderStatus.PREPARING,
    OrderStatus.READY_FOR_PICKUP,
  ]);
  return (
    pickupVerifiedAt === null &&
    cancellableStatuses.has(status)
  );
}

export function canMerchantEditOrder(
  status: OrderStatus,
  pickupVerifiedAt: Date | null,
): boolean {
  return (
    pickupVerifiedAt === null &&
    new Set<OrderStatus>([
      OrderStatus.REQUESTED,
      OrderStatus.ACCEPTED,
      OrderStatus.DRIVER_EN_ROUTE,
      OrderStatus.ARRIVED_AT_PICKUP,
      OrderStatus.PREPARING,
      OrderStatus.READY_FOR_PICKUP,
    ]).has(status)
  );
}

function restaurantOrderPayload(order: {
  id: string;
  status: OrderStatus;
  storeStatus: StoreOrderStatus | null;
  pickupVerifiedAt?: Date | null;
  isOnHold?: boolean;
  courierDispatchCalls: number;
  fareAmd: number;
  paymentMethod?: PaymentMethod | null;
  scheduledFor?: Date | null;
  acceptDeadlineAt?: Date | null;
  deliveryFeeAmd?: number;
  serviceFeeAmd?: number;
  pricingReceipt?: Prisma.JsonValue | null;
  dropoffLabel: string;
  createdAt: Date;
  updatedAt: Date;
  prepMinutes?: number | null;
  dispatchScheduledAt?: Date | null;
  deliveryDetails?: Prisma.JsonValue | null;
  merchant?: { latitude: Prisma.Decimal; longitude: Prisma.Decimal } | null;
  driver?: {
    latitude: Prisma.Decimal | null;
    longitude: Prisma.Decimal | null;
    updatedAt: Date;
    user: { firstName: string; lastName: string };
  } | null;
  itemRefunds?: { amountAmd: number }[];
  items: {
    id?: string;
    catalogItemId?: string | null;
    itemName: string;
    quantity: number;
    unitPriceAmd: number;
    availability?: OrderItemAvailability;
  }[];
  pickupVerificationPinEncrypted?: string | null;
}) {
  return {
    id: order.id,
    status: kitchenStatus(order.storeStatus),
    isOnHold: order.isOnHold ?? false,
    canEdit: canMerchantEditOrder(order.status, order.pickupVerifiedAt ?? null),
    canCancel: canMerchantCancelOrder(order.status, order.pickupVerifiedAt ?? null),
    itemSummary: order.items
      .map((item) => `${item.quantity} × ${item.itemName}`)
      .join(", "),
    totalAmd: order.fareAmd,
    paymentMethod: order.paymentMethod ?? null,
    scheduledFor: order.scheduledFor?.toISOString() ?? null,
    acceptDeadlineAt: order.acceptDeadlineAt?.toISOString() ?? null,
    deliveryFeeAmd: order.deliveryFeeAmd ?? 0,
    serviceFeeAmd: order.serviceFeeAmd ?? 0,
    receiptLines: publicReceiptLines(order.pricingReceipt),
    pendingRefundAmd: order.itemRefunds?.reduce((sum, refund) => sum + refund.amountAmd, 0) ?? 0,
    deliveryAddress: order.dropoffLabel,
    ...(typeof order.deliveryDetails === "object" &&
    order.deliveryDetails !== null &&
    !Array.isArray(order.deliveryDetails) &&
    typeof order.deliveryDetails.notes === "string"
      ? { notes: order.deliveryDetails.notes }
      : {}),
    createdAt: order.createdAt.toISOString(),
    lines: order.items.map((item) => ({
      ...(item.id ? { id: item.id } : {}),
      ...(item.catalogItemId ? { catalogItemId: item.catalogItemId } : {}),
      name: item.itemName,
      quantity: item.quantity,
      unitPriceAmd: item.unitPriceAmd,
      availability: item.availability ?? OrderItemAvailability.AVAILABLE,
      options: [],
    })),
    prepMinutes: order.prepMinutes ?? null,
    courierDispatchCalls: order.courierDispatchCalls,
    courierAssigned: Boolean(order.driver),
    courierName: order.driver
      ? `${order.driver.user.firstName} ${order.driver.user.lastName}`.trim()
      : null,
    courierEtaMinutes: null,
    courierPosition:
      order.driver?.latitude !== null &&
      order.driver?.latitude !== undefined &&
      order.driver.longitude !== null &&
      order.driver.longitude !== undefined
        ? {
            latitude: Number(order.driver.latitude),
            longitude: Number(order.driver.longitude),
            updatedAt: order.driver.updatedAt.toISOString(),
          }
        : null,
    pickupPosition: order.merchant
      ? {
          latitude: Number(order.merchant.latitude),
          longitude: Number(order.merchant.longitude),
        }
      : null,
    dispatchScheduledAt: order.dispatchScheduledAt?.toISOString() ?? null,
    handoverRequired: false,
    ...(order.pickupVerificationPinEncrypted
      ? {
          pickupVerificationPayload: JSON.stringify({
            orderId: order.id,
            orderVerificationPin: decryptPickupVerificationPin(
              order.pickupVerificationPinEncrypted
            ),
          }),
        }
      : {}),
  };
}

const merchantRoles = new Set<Role>([
  Role.RESTAURANT_OWNER,
  Role.GROCERY_OWNER,
  Role.PHARMA_BEAUTY_OWNER,
]);

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === "P2002";

async function requireMerchantOwner(
  userId: string,
  roles: Role[],
  merchantId: string
) {
  if (!roles.some((role) => merchantRoles.has(role))) {
    throw new ApiError(403, "FORBIDDEN", "Merchant access is required.");
  }
  const merchant = await prisma.merchantProfile.findUnique({
    where: { id: merchantId },
    select: { id: true, userId: true, category: true },
  });
  if (!merchant)
    throw new ApiError(404, "MERCHANT_NOT_FOUND", "Merchant not found.");
  if (merchant.userId !== userId) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "You cannot manage this merchant catalog."
    );
  }
  return merchant;
}

async function requireCurrentMerchantAgreement(
  transaction: Prisma.TransactionClient,
  userId: string,
) {
  const acceptance = await transaction.partnerAgreementAcceptance.findFirst({
    where: {
      userId,
      type: PartnerAgreementType.MERCHANT_SERVICE,
      version: PARTNER_AGREEMENT_VERSION,
    },
    select: { acceptedAt: true, version: true },
  });
  if (!acceptance) {
    throw new ApiError(
      403,
      "MERCHANT_AGREEMENT_REQUIRED",
      "Accept the current Merchant Service Agreement before creating a store profile.",
    );
  }
  return acceptance;
}

const MERCHANT_STREAM_HEARTBEAT_MS = 25_000;

type MerchantStreamClient = {
  raw: ServerResponse;
  heartbeat: NodeJS.Timeout;
};

const merchantStreamClients = new Map<string, Set<MerchantStreamClient>>();
const merchantIdByOrderId = new Map<string, string | null>();
let merchantEventsSubscription: Promise<void> | null = null;

function ensureMerchantEventsSubscription(): Promise<void> {
  if (!merchantEventsSubscription) {
    merchantEventsSubscription = (async () => {
      await redisSubscriber.subscribe(ORDER_STATUS_EVENTS_CHANNEL);
      redisSubscriber.on("message", (channel: string, raw: string) => {
        if (channel === ORDER_STATUS_EVENTS_CHANNEL) {
          void dispatchMerchantOrderEvent(raw);
        }
      });
    })();
  }
  return merchantEventsSubscription;
}

async function merchantIdForOrder(orderId: string): Promise<string | null> {
  if (merchantIdByOrderId.has(orderId)) {
    return merchantIdByOrderId.get(orderId) ?? null;
  }
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { merchantId: true },
  });
  const merchantId = order?.merchantId ?? null;
  if (merchantIdByOrderId.size > 5_000) merchantIdByOrderId.clear();
  merchantIdByOrderId.set(orderId, merchantId);
  return merchantId;
}

async function dispatchMerchantOrderEvent(raw: string): Promise<void> {
  if (!merchantStreamClients.size) return;
  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null) return;
    payload = parsed as Record<string, unknown>;
  } catch {
    return;
  }
  const orderId = typeof payload.orderId === "string" ? payload.orderId : null;
  if (!orderId) return;
  let merchantId =
    typeof payload.merchantId === "string" ? payload.merchantId : null;
  if (!merchantId) merchantId = await merchantIdForOrder(orderId);
  if (!merchantId) return;
  const clients = merchantStreamClients.get(merchantId);
  if (!clients?.size) return;
  const message = `data: ${JSON.stringify({ type: "order.status", ...payload })}\n\n`;
  for (const client of clients) {
    try {
      client.raw.write(message);
    } catch {
      clients.delete(client);
    }
  }
}

export async function merchantRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", app.authenticate);

  app.get("/events", async (request, reply) => {
    if (!request.user.roles.some((role) => merchantRoles.has(role))) {
      throw new ApiError(403, "FORBIDDEN", "Merchant access is required.");
    }
    const account = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: { merchantProfile: { select: { id: true } } },
    });
    const merchantId = account?.merchantProfile?.id;
    if (!merchantId) {
      throw new ApiError(404, "MERCHANT_NOT_FOUND", "Merchant profile not found.");
    }
    await ensureMerchantEventsSubscription();
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const client: MerchantStreamClient = {
      raw: reply.raw,
      heartbeat: setInterval(() => {
        try {
          reply.raw.write(`: ping ${Date.now()}\n\n`);
        } catch {
          /* socket closed */
        }
      }, MERCHANT_STREAM_HEARTBEAT_MS),
    };
    client.heartbeat.unref?.();
    let clients = merchantStreamClients.get(merchantId);
    if (!clients) {
      clients = new Set();
      merchantStreamClients.set(merchantId, clients);
    }
    clients.add(client);
    const cleanup = () => {
      clearInterval(client.heartbeat);
      clients?.delete(client);
      if (clients && !clients.size) {
        merchantStreamClients.delete(merchantId);
      }
    };
    request.raw.on("close", cleanup);
    reply.raw.on("close", cleanup);
    reply.raw.on("error", cleanup);
    reply.raw.write(`data: ${JSON.stringify({ type: "merchant.ready" })}\n\n`);
    return reply;
  });

  app.post("/verification/submit", async (request, reply) => {
    if (!request.user.roles.some((role) => merchantRoles.has(role))) {
      throw new ApiError(403, "FORBIDDEN", "Merchant access is required.");
    }
    const account = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: {
        id: true,
        accountId: true,
        email: true,
        firstName: true,
        lastName: true,
        merchantProfile: {
          select: {
            id: true,
            verificationStatus: true,
            businessName: true,
            category: true,
            address: true,
            latitude: true,
            longitude: true,
          },
        },
      },
    });
    if (!account) {
      throw new ApiError(
        404,
        "ACCOUNT_NOT_FOUND",
        "Merchant account not found."
      );
    }
    if (
      !account.merchantProfile ||
      !account.merchantProfile.businessName.trim() ||
      !account.merchantProfile.address.trim() ||
      !account.merchantProfile.category ||
      !Number.isFinite(Number(account.merchantProfile.latitude)) ||
      !Number.isFinite(Number(account.merchantProfile.longitude))
    ) {
      throw new ApiError(
        409,
        "ORGANIZATION_SETUP_REQUIRED",
        "Complete organization setup before submitting KYC documents.",
      );
    }
    if (
      account.merchantProfile?.verificationStatus ===
        VerificationStatus.PENDING_REVIEW ||
      account.merchantProfile?.verificationStatus ===
        VerificationStatus.VERIFIED
    ) {
      throw new ApiError(
        409,
        "VERIFICATION_ALREADY_IN_PROGRESS",
        "Business verification is already in progress or complete."
      );
    }

    const textFields: Record<string, string> = {};
    const uploads = new Map<
      MerchantVerificationDocumentField,
      { buffer: Buffer; mimeType: string; extension: "jpg" | "png" | "pdf" }
    >();
    for await (const part of request.parts()) {
      if (part.type === "file") {
        if (
          !(part.fieldname in merchantVerificationDocumentFields) ||
          uploads.has(part.fieldname as MerchantVerificationDocumentField)
        ) {
          throw new ApiError(
            400,
            "INVALID_DOCUMENT_UPLOAD",
            "Provide exactly one file for each required document."
          );
        }
        let buffer: Buffer;
        try {
          buffer = await part.toBuffer();
        } catch (cause) {
          if (
            typeof cause === "object" &&
            cause !== null &&
            "code" in cause &&
            cause.code === "FST_REQ_FILE_TOO_LARGE"
          ) {
            throw new ApiError(
              413,
              "DOCUMENT_TOO_LARGE",
              "Merchant documents must be 10 MB or smaller."
            );
          }
          throw cause;
        }
        if (buffer.length === 0) {
          throw new ApiError(
            400,
            "INVALID_DOCUMENT_UPLOAD",
            "Uploaded documents cannot be empty."
          );
        }
        const fieldName = part.fieldname as MerchantVerificationDocumentField;
        uploads.set(fieldName, {
          buffer,
          mimeType: part.mimetype.toLowerCase(),
          extension: merchantDocumentExtension(
            buffer,
            part.mimetype.toLowerCase()
          ),
        });
      } else {
        if (
          ![
            "legalName",
            "taxId",
            "bankIban",
            "address",
            "latitude",
            "longitude",
          ].includes(part.fieldname) ||
          typeof part.value !== "string" ||
          part.fieldname in textFields
        ) {
          throw new ApiError(
            400,
            "INVALID_VERIFICATION_SUBMISSION",
            "Business verification fields are invalid."
          );
        }
        textFields[part.fieldname] = part.value.trim();
      }
    }
    const hasLatitude = textFields.latitude !== undefined && textFields.latitude !== "";
    const hasLongitude = textFields.longitude !== undefined && textFields.longitude !== "";
    if (
      uploads.size !== 4 ||
      !textFields.legalName ||
      textFields.legalName.length < 2 ||
      textFields.legalName.length > 160 ||
      !/^\d{8,12}$/.test(textFields.taxId ?? "") ||
      !textFields.address ||
      textFields.address.length < 2 ||
      textFields.address.length > 300 ||
      hasLatitude !== hasLongitude ||
      (hasLatitude &&
        (!Number.isFinite(Number(textFields.latitude)) ||
          !Number.isFinite(Number(textFields.longitude)) ||
          Math.abs(Number(textFields.latitude)) > 90 ||
          Math.abs(Number(textFields.longitude)) > 180))
    ) {
      throw new ApiError(
        400,
        "INVALID_VERIFICATION_SUBMISSION",
        "Provide business details, a verified business location, valid tax ID, and all four requested documents."
      );
    }
    let iban: string;
    try {
      iban = normalizeAndValidateIban(textFields.bankIban ?? "");
    } catch {
      throw new ApiError(400, "INVALID_IBAN", "Enter a valid bank IBAN.");
    }
    const legalName = textFields.legalName;
    const taxId = textFields.taxId;
    if (!legalName || !taxId) {
      throw new ApiError(
        400,
        "INVALID_VERIFICATION_SUBMISSION",
        "Business name and tax ID are required."
      );
    }
    const coordinates = hasLatitude && hasLongitude
      ? { lat: Number(textFields.latitude), lng: Number(textFields.longitude) }
      : await geocodeAddress(textFields.address!);

    let merchantProfileId = account.merchantProfile?.id;
    if (!merchantProfileId) {
      const category = request.user.roles.includes(Role.GROCERY_OWNER)
        ? CatalogCategory.GROCERY
        : request.user.roles.includes(Role.RESTAURANT_OWNER)
        ? CatalogCategory.FOOD
        : CatalogCategory.SHOP;
      const createdProfile = await prisma.$transaction(async (tx) => {
        const agreement = await requireCurrentMerchantAgreement(tx, account.id);
        const created = await tx.merchantProfile.create({
          data: {
            userId: account.id,
            businessName: legalName,
            category,
            address: textFields.address!,
            latitude: coordinates.lat,
            longitude: coordinates.lng,
            branches: {
              create: {
                name: legalName,
                address: textFields.address!,
                latitude: coordinates.lat,
                longitude: coordinates.lng,
                resolvedAddress: textFields.address!,
              },
            },
            serviceAgreementAcceptedAt: agreement.acceptedAt,
            serviceAgreementVersion: agreement.version,
          },
          select: { id: true },
        });
        await tx.$executeRaw`
          UPDATE "MerchantProfile"
          SET "location" = ST_SetSRID(
            ST_MakePoint(${coordinates.lng}, ${coordinates.lat}),
            4326
          )
          WHERE "id" = ${created.id}
        `;
        return created;
      });
      merchantProfileId = createdProfile.id;
    }

    const documentsToWrite = [...uploads.entries()].map(([field, upload]) => {
      const { type } = merchantVerificationDocumentFields[field];
      const fileName = `${randomUUID()}.${upload.extension}`;
      const objectKey = `merchant-documents/${merchantProfileId}/${fileName}`;
      return {
        field,
        type,
        upload,
        fileName,
        objectKey,
      };
    });
    const directory = resolve(merchantDocumentRoot, merchantProfileId);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const writtenFiles: string[] = [];
    let persisted = false;
    try {
      for (const document of documentsToWrite) {
        const path = join(directory, document.fileName);
        await writeFile(path, document.upload.buffer, {
          flag: "wx",
          mode: 0o600,
        });
        writtenFiles.push(path);
      }
      const createdDocuments = await prisma.$transaction(async (tx) => {
        const saved = await Promise.all(
          documentsToWrite.map((document) =>
            tx.merchantDocument.create({
              data: {
                merchantProfileId,
                type: document.type,
                objectKey: document.objectKey,
              },
              select: { id: true, type: true },
            })
          )
        );
        const objectKeys = new Map(
          documentsToWrite.map((document) => [
            document.type,
            document.objectKey,
          ])
        );
        await tx.merchantProfile.update({
          where: { id: merchantProfileId },
          data: {
            businessName: legalName,
            businessLicenseUrl: objectKeys.get(
              MerchantDocumentType.BUSINESS_LICENSE
            )!,
            taxRegistrationUrl: objectKeys.get(
              MerchantDocumentType.TAX_REGISTRATION
            )!,
            healthPermitUrl: objectKeys.get(
              MerchantDocumentType.HEALTH_PERMIT
            )!,
            ownerIdUrl: objectKeys.get(MerchantDocumentType.OWNER_ID)!,
            taxRegistrationNumber: encryptPII(taxId),
            bankIban: encryptBankIban(iban),
            isVerified: false,
            acceptsOrders: false,
            verificationStatus: VerificationStatus.UNVERIFIED,
            verificationReason: null,
            ballerineWorkflowRuntimeId: null,
          },
        });
        await tx.user.update({
          where: { id: account.id },
          data: {
            verificationStatus: VerificationStatus.UNVERIFIED,
            verificationReason: null,
          },
        });
        return saved;
      });
      persisted = true;
      let workflowRuntimeId: string | undefined;
      if (isBallerineConfigured()) {
        const expiresAt = Math.floor(Date.now() / 1000) + 15 * 60;
        const ballerineDocuments: BallerineDocument[] = createdDocuments.map(
          (document) => {
            const details = documentsToWrite.find(
              (item) => item.type === document.type
            );
            if (!details) {
              throw new ApiError(
                500,
                "DOCUMENT_MAPPING_FAILED",
                "Could not map verification documents."
              );
            }
            return {
              id: document.id,
              category:
                merchantVerificationDocumentFields[details.field].category,
              type:
                document.type === MerchantDocumentType.BUSINESS_LICENSE
                  ? "certificate_of_incorporation"
                  : document.type === MerchantDocumentType.TAX_REGISTRATION
                  ? "tax_registration_certificate"
                  : document.type === MerchantDocumentType.HEALTH_PERMIT
                  ? "health_permit"
                  : "national_identity_card",
              issuer: { country: "AM" },
              issuingVersion: 1,
              version: 1,
              pages: [
                {
                  provider: "http" as const,
                  uri: createBallerineDocumentUrl(
                    account.accountId,
                    document.id,
                    expiresAt
                  ),
                  type: details.fileName.toLowerCase().endsWith(".png")
                    ? ("png" as const)
                    : details.fileName.toLowerCase().endsWith(".pdf")
                    ? ("pdf" as const)
                    : ("jpg" as const),
                  data: "",
                  metadata: { side: "front", pageNumber: "1" },
                },
              ],
              properties: {},
            };
          }
        );
        try {
          workflowRuntimeId = await startBallerineWorkflow({
            accountId: account.accountId,
            workflow: "business",
            entityData: {
              country: "AM",
              companyName: legalName,
              registrationNumber: taxId,
              bankAccount: { iban },
              additionalInfo: {
                mainRepresentative: {
                  email: account.email,
                  firstName: account.firstName,
                  lastName: account.lastName,
                },
              },
            },
            documents: ballerineDocuments,
          });
        } catch (cause) {
          request.log.error(
            {
              accountId: account.accountId,
              errorCode: cause instanceof ApiError ? cause.code : "UNKNOWN",
            },
            "Could not start merchant Ballerine KYB workflow."
          );
          throw cause;
        }
      } else {
        request.log.warn(
          { accountId: account.accountId },
          "Ballerine is not configured; merchant verification requires in-office review."
        );
      }
      await prisma.$transaction([
        prisma.merchantProfile.update({
          where: { id: merchantProfileId },
          data: {
            verificationStatus: VerificationStatus.PENDING_REVIEW,
            ...(workflowRuntimeId
              ? { ballerineWorkflowRuntimeId: workflowRuntimeId }
              : {}),
          },
        }),
        prisma.user.update({
          where: { id: account.id },
          data: { verificationStatus: VerificationStatus.PENDING_REVIEW },
        }),
      ]);
      return reply.code(202).send({
        accountId: account.accountId,
        verificationStatus: VerificationStatus.PENDING_REVIEW,
        ...(workflowRuntimeId
          ? { workflowRuntimeId, verificationMode: "AUTOMATED" }
          : { verificationMode: "IN_OFFICE" }),
        documents: createdDocuments.map(({ type }) => ({
          type,
          status: "PENDING",
        })),
      });
    } finally {
      if (!persisted) {
        await Promise.all(writtenFiles.map((path) => unlink(path)));
      }
    }
  });

  app.get("/verification/status", async (request) => {
    if (!request.user.roles.some((role) => merchantRoles.has(role))) {
      throw new ApiError(403, "FORBIDDEN", "Merchant access is required.");
    }
    const account = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: {
        accountId: true,
        merchantProfile: {
          select: {
            id: true,
            verificationStatus: true,
            verificationReason: true,
            businessName: true,
            category: true,
            address: true,
            latitude: true,
            longitude: true,
            storeSettings: true,
            documents: { select: { type: true } },
          },
        },
      },
    });
    if (!account)
      throw new ApiError(
        404,
        "ACCOUNT_NOT_FOUND",
        "Merchant account not found."
      );
    const submittedTypes = new Set(
      account.merchantProfile?.documents.map((document) => document.type) ?? []
    );
    const requiredTypes = [
      MerchantDocumentType.BUSINESS_LICENSE,
      MerchantDocumentType.TAX_REGISTRATION,
      MerchantDocumentType.HEALTH_PERMIT,
      MerchantDocumentType.OWNER_ID,
    ];
    const isSubmissionComplete = requiredTypes.every((type) =>
      submittedTypes.has(type)
    );
    const verificationStatus =
      account.merchantProfile?.verificationStatus ===
        VerificationStatus.PENDING_REVIEW && !isSubmissionComplete
        ? VerificationStatus.UNVERIFIED
        : account.merchantProfile?.verificationStatus ??
          VerificationStatus.UNVERIFIED;
    return {
      accountId: account.accountId,
      verificationStatus,
      verificationReason: account.merchantProfile?.verificationReason ?? null,
      organization: account.merchantProfile
        ? {
            id: account.merchantProfile.id,
            businessName: account.merchantProfile.businessName,
            category: account.merchantProfile.category,
            address: account.merchantProfile.address,
            latitude: Number(account.merchantProfile.latitude),
            longitude: Number(account.merchantProfile.longitude),
            storeSettings: (() => {
              const settings = account.merchantProfile?.storeSettings;
              if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
                return {};
              }
              const activity = (settings as Record<string, unknown>).shopActivity;
              return typeof activity === "string" ? { shopActivity: activity } : {};
            })(),
          }
        : null,
    };
  });

  app.post("/profile", async (request, reply) => {
    if (
      !request.user.roles.some(
        (role) =>
          role === Role.RESTAURANT_OWNER ||
          role === Role.GROCERY_OWNER ||
          role === Role.PHARMA_BEAUTY_OWNER
      )
    ) {
      throw new ApiError(403, "FORBIDDEN", "Merchant access is required.");
    }
    const input = merchantSchema.parse(request.body);
    const coordinates =
      input.latitude !== undefined && input.longitude !== undefined
        ? { lat: input.latitude, lng: input.longitude }
        : await geocodeAddress(input.address);
    const profile = await prisma.$transaction(async (tx) => {
      const agreement = await requireCurrentMerchantAgreement(tx, request.user.sub);
      const created = await tx.merchantProfile.create({
        data: {
          userId: request.user.sub,
          businessName: input.businessName,
          category: input.category,
          address: input.address,
          latitude: coordinates.lat,
          longitude: coordinates.lng,
          branches: {
            create: {
              name: input.businessName,
              address: input.address,
              latitude: coordinates.lat,
              longitude: coordinates.lng,
              resolvedAddress: input.address,
            },
          },
          serviceAgreementAcceptedAt: agreement.acceptedAt,
          serviceAgreementVersion: agreement.version,
          ...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
          ...(input.shopActivity
            ? {
                storeSettings: {
                  shopActivity: input.shopActivity,
                } satisfies Prisma.InputJsonValue,
              }
            : {}),
        },
        select: {
          id: true,
          businessName: true,
          category: true,
          address: true,
          latitude: true,
          longitude: true,
          imageUrl: true,
          isVerified: true,
          storeSettings: true,
        },
      });
      await tx.$executeRaw`
        UPDATE "MerchantProfile"
        SET "location" = ST_SetSRID(ST_MakePoint(${coordinates.lng}, ${coordinates.lat}), 4326)
        WHERE "id" = ${created.id}
      `;
      return created;
    });
    return reply.code(201).send({
      merchant: {
        ...profile,
        latitude: Number(profile.latitude),
        longitude: Number(profile.longitude),
      },
    });
  });

  app.patch("/me/organization", async (request) => {
    if (!request.user.roles.some((role) => merchantRoles.has(role))) {
      throw new ApiError(403, "FORBIDDEN", "Merchant access is required.");
    }
    const input = z
      .object({
        businessName: z.string().trim().min(2).max(160).optional(),
        category: z.enum(CatalogCategory).optional(),
        address: z.string().trim().min(2).max(300).optional(),
        shopActivity: z.string().trim().min(2).max(80).nullable().optional(),
        latitude: z.number().finite().min(-90).max(90).optional(),
        longitude: z.number().finite().min(-180).max(180).optional(),
      })
      .strict()
      .superRefine((value, context) => {
        if (!Object.keys(value).length) {
          context.addIssue({ code: "custom", message: "Provide at least one organization field." });
        }
        if ((value.latitude === undefined) !== (value.longitude === undefined)) {
          context.addIssue({
            code: "custom",
            message: "Provide both coordinates or neither.",
            path: ["latitude"],
          });
        }
      })
      .parse(request.body);
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true, businessName: true, address: true, latitude: true, longitude: true, storeSettings: true },
    });
    if (!merchant) {
      throw new ApiError(404, "MERCHANT_PROFILE_NOT_FOUND", "Merchant profile not found.");
    }
    const address = input.address ?? merchant.address;
    const coordinates =
      input.latitude !== undefined && input.longitude !== undefined
        ? { lat: input.latitude, lng: input.longitude }
        : input.address !== undefined
          ? await geocodeAddress(address)
          : null;
    const settings =
      merchant.storeSettings &&
      typeof merchant.storeSettings === "object" &&
      !Array.isArray(merchant.storeSettings)
        ? { ...(merchant.storeSettings as Record<string, unknown>) }
        : {};
    if (input.shopActivity !== undefined) {
      settings.shopActivity = input.shopActivity;
    }
    const updated = await prisma.$transaction(async (tx) => {
      const profile = await tx.merchantProfile.update({
        where: { id: merchant.id },
        data: {
          ...(input.businessName === undefined ? {} : { businessName: input.businessName }),
          ...(input.category === undefined ? {} : { category: input.category }),
          ...(input.address === undefined ? {} : { address }),
          ...(coordinates
            ? { latitude: coordinates.lat, longitude: coordinates.lng }
            : {}),
          ...(input.shopActivity === undefined
            ? {}
            : { storeSettings: settings as Prisma.InputJsonValue }),
        },
        select: {
          id: true,
          businessName: true,
          category: true,
          address: true,
          latitude: true,
          longitude: true,
          storeSettings: true,
        },
      });
      if (coordinates || input.businessName !== undefined || input.address !== undefined) {
        const primaryBranch = await tx.merchantBranch.findFirst({
          where: { merchantId: merchant.id },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true },
        });
        const branchData = {
          ...(input.businessName === undefined ? {} : { name: input.businessName }),
          ...(input.address === undefined ? {} : { address }),
          ...(coordinates
            ? {
                latitude: coordinates.lat,
                longitude: coordinates.lng,
                resolvedAddress: address,
              }
            : {}),
        };
        if (primaryBranch) {
          await tx.merchantBranch.update({
            where: { id: primaryBranch.id },
            data: branchData,
          });
        } else {
          await tx.merchantBranch.create({
            data: {
              merchantId: merchant.id,
              name: input.businessName ?? merchant.businessName,
              address,
              latitude: coordinates?.lat ?? Number(merchant.latitude),
              longitude: coordinates?.lng ?? Number(merchant.longitude),
              resolvedAddress: address,
            },
          });
        }
      }
      if (coordinates) {
        await tx.$executeRaw`
          UPDATE "MerchantProfile"
          SET "location" = ST_SetSRID(ST_MakePoint(${coordinates.lng}, ${coordinates.lat}), 4326)
          WHERE "id" = ${merchant.id}
        `;
      }
      return profile;
    });
    await invalidateMerchantCatalog(merchant.id);
    return {
      merchant: {
        ...updated,
        latitude: Number(updated.latitude),
        longitude: Number(updated.longitude),
      },
    };
  });

  app.get("/me", async (request) => {
    const profile = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: {
        id: true,
        user: { select: { accountId: true } },
        businessName: true,
        category: true,
        address: true,
        latitude: true,
        longitude: true,
        imageUrl: true,
        isVerified: true,
        verificationStatus: true,
        verificationReason: true,
        documents: {
          select: { type: true, status: true },
          orderBy: { submittedAt: "desc" },
        },
      },
    });
    if (!profile)
      throw new ApiError(
        404,
        "MERCHANT_PROFILE_NOT_FOUND",
        "Merchant profile not found."
      );
    const { user, documents, ...merchant } = profile;
    return {
      merchant: {
        ...merchant,
        accountId: user.accountId,
        verificationDocuments: {
          businessLicense:
            documents.find(
              (document) =>
                document.type === MerchantDocumentType.BUSINESS_LICENSE
            )?.status ?? "NOT_SUBMITTED",
          taxRegistration:
            documents.find(
              (document) =>
                document.type === MerchantDocumentType.TAX_REGISTRATION
            )?.status ?? "NOT_SUBMITTED",
          healthPermit:
            documents.find(
              (document) => document.type === MerchantDocumentType.HEALTH_PERMIT
            )?.status ?? "NOT_SUBMITTED",
          ownerId:
            documents.find(
              (document) => document.type === MerchantDocumentType.OWNER_ID
            )?.status ?? "NOT_SUBMITTED",
        },
      },
    };
  });

  app.patch("/me/availability", async (request) => {
    const { acceptsOrders } = availabilitySchema.parse(request.body);
    const profile = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true, isVerified: true },
    });
    if (!profile?.isVerified) {
      throw new ApiError(
        403,
        "MERCHANT_NOT_VERIFIED",
        "A verified merchant profile is required to receive orders."
      );
    }
    await prisma.merchantProfile.update({
      where: { id: profile.id },
      data: { acceptsOrders },
    });
    await invalidateMerchantCatalog(profile.id);
    return { acceptsOrders };
  });

  app.get("/me/dashboard", async (request) => {
    const merchant = await prisma.merchantProfile.findUnique({
      where: {
        userId: request.user.sub,
      },
      select: {
        id: true,
        businessName: true,
        acceptsOrders: true,
        isVerified: true,
        verificationStatus: true,
        documents: {
          select: { type: true, status: true },
          orderBy: { submittedAt: "desc" },
        },
      },
    });
    if (!merchant) {
      throw new ApiError(
        404,
        "MERCHANT_PROFILE_NOT_FOUND",
        "Merchant profile not found."
      );
    }
    if (!merchant.isVerified) {
      throw new ApiError(
        403,
        "MERCHANT_NOT_VERIFIED",
        "Business verification is required before viewing operational data."
      );
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const weekStart = new Date(today);
    weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
    const [orders, completed, merchantPayouts, merchantPayoutsWeek, merchantPayoutsAllTime] = await Promise.all([
      prisma.order.findMany({
        where: {
          merchantId: merchant.id,
          status: {
            notIn: ["COMPLETED", "DELIVERED", "CANCELLED"],
          },
        },
        select: {
          id: true,
          status: true,
          storeStatus: true,
          isOnHold: true,
          pickupVerifiedAt: true,
          fareAmd: true,
          paymentMethod: true,
          scheduledFor: true,
          acceptDeadlineAt: true,
          deliveryFeeAmd: true,
          serviceFeeAmd: true,
          pricingReceipt: true,
          dropoffLabel: true,
          createdAt: true,
          updatedAt: true,
          prepMinutes: true,
          dispatchScheduledAt: true,
          deliveryDetails: true,
          courierDispatchCalls: true,
          merchant: { select: { latitude: true, longitude: true } },
          driver: {
            select: {
              latitude: true,
              longitude: true,
              updatedAt: true,
              user: { select: { firstName: true, lastName: true } },
            },
          },
          pickupVerificationPinEncrypted: true,
          itemRefunds: {
            where: { status: "PENDING_PROVIDER" },
            select: { amountAmd: true },
          },
          items: {
            select: {
              id: true,
              catalogItemId: true,
              itemName: true,
              quantity: true,
              unitPriceAmd: true,
              availability: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.order.aggregate({
        where: {
          merchantId: merchant.id,
          status: { in: ["COMPLETED", "DELIVERED"] },
          completedAt: { gte: today },
        },
        _count: { id: true },
      }),
      prisma.orderLedgerEntry.aggregate({
        where: {
          merchantId: merchant.id,
          party: "MERCHANT",
          order: {
            is: {
              status: { in: ["COMPLETED", "DELIVERED"] },
              completedAt: { gte: today },
            },
          },
        },
        _sum: { payoutAmd: true },
      }),
      prisma.orderLedgerEntry.aggregate({
        where: {
          merchantId: merchant.id,
          party: "MERCHANT",
          order: {
            is: {
              status: { in: ["COMPLETED", "DELIVERED"] },
              completedAt: { gte: weekStart },
            },
          },
        },
        _sum: { payoutAmd: true },
      }),
      prisma.orderLedgerEntry.aggregate({
        where: {
          merchantId: merchant.id,
          party: "MERCHANT",
          order: {
            is: { status: { in: ["COMPLETED", "DELIVERED"] } },
          },
        },
        _sum: { payoutAmd: true },
      }),
    ]);
    return {
      restaurantName: merchant.businessName,
      online: merchant.acceptsOrders,
      verificationStatus: merchant.verificationStatus,
      verificationBadges: {
        businessLicense:
          merchant.documents.find(
            (document) =>
              document.type === MerchantDocumentType.BUSINESS_LICENSE
          )?.status ?? "NOT_SUBMITTED",
        taxRegistration:
          merchant.documents.find(
            (document) =>
              document.type === MerchantDocumentType.TAX_REGISTRATION
          )?.status ?? "NOT_SUBMITTED",
        healthPermit:
          merchant.documents.find(
            (document) => document.type === MerchantDocumentType.HEALTH_PERMIT
          )?.status ?? "NOT_SUBMITTED",
        ownerId:
          merchant.documents.find(
            (document) => document.type === MerchantDocumentType.OWNER_ID
          )?.status ?? "NOT_SUBMITTED",
      },
      earningsTodayAmd: merchantPayouts._sum.payoutAmd ?? 0,
      earningsWeekAmd: merchantPayoutsWeek._sum.payoutAmd ?? 0,
      earningsAllTimeAmd: merchantPayoutsAllTime._sum.payoutAmd ?? 0,
      ordersToday: completed._count.id,
      orders: orders.map(restaurantOrderPayload),
    };
  });

  app.post("/me/orders/:orderId/control", async (request) => {
    const { orderId } = z.object({ orderId: orderIdSchema }).strict().parse(request.params);
    const { action } = merchantOrderControlSchema.parse(request.body);
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true, isVerified: true },
    });
    if (!merchant) throw new ApiError(404, "MERCHANT_PROFILE_NOT_FOUND", "Merchant profile not found.");
    if (!merchant.isVerified) {
      throw new ApiError(403, "MERCHANT_NOT_VERIFIED", "Merchant verification is required to manage orders.");
    }

    const order = await prisma.order.findFirst({
      where: { id: orderId, merchantId: merchant.id },
      select: {
        id: true,
        status: true,
        storeStatus: true,
        isOnHold: true,
        pickupVerifiedAt: true,
        driverProfileId: true,
      },
    });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    if (
      order.status !== OrderStatus.REQUESTED ||
      order.storeStatus !== StoreOrderStatus.PENDING ||
      order.pickupVerifiedAt
    ) {
      throw new ApiError(409, "ORDER_CONTROL_LOCKED", "Orders can only be paused before merchant preparation and courier pickup.");
    }
    if ((action === "hold") === order.isOnHold) {
      return { isOnHold: order.isOnHold };
    }
    const changed = await prisma.order.updateMany({
      where: {
        id: order.id,
        merchantId: merchant.id,
        status: OrderStatus.REQUESTED,
        storeStatus: StoreOrderStatus.PENDING,
        isOnHold: order.isOnHold,
        pickupVerifiedAt: null,
      },
      data: { isOnHold: action === "hold" },
    });
    if (changed.count !== 1) {
      throw new ApiError(409, "ORDER_CHANGED", "The order changed while you were updating it.");
    }
    if (action === "hold") {
      if (order.driverProfileId) {
        await releaseDispatchOfferTarget(order.id, order.driverProfileId);
      }
      await redis.del(dispatchSearchStartedAtKey(order.id));
    } else {
      await publishDriverOrderCreated(order.id);
      wakeOrderRequestScans();
    }
    await publishOrderStatus(order.id, order.status);
    return { isOnHold: action === "hold" };
  });

  app.patch("/me/orders/:orderId/edit", async (request) => {
    const { orderId } = z.object({ orderId: orderIdSchema }).strict().parse(request.params);
    const input = merchantOrderEditSchema.parse(request.body);
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true, isVerified: true },
    });
    if (!merchant) throw new ApiError(404, "MERCHANT_PROFILE_NOT_FOUND", "Merchant profile not found.");
    if (!merchant.isVerified) {
      throw new ApiError(403, "MERCHANT_NOT_VERIFIED", "Merchant verification is required to manage orders.");
    }

    await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw(
        Prisma.sql`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`,
      );
      const current = await transaction.order.findFirst({
        where: { id: orderId, merchantId: merchant.id },
        select: {
          id: true,
          type: true,
          status: true,
          storeStatus: true,
          pickupVerifiedAt: true,
          fareAmd: true,
          deliveryFeeAmd: true,
          serviceFeeAmd: true,
          waitingChargeAmd: true,
          driverTipAmd: true,
          paymentMethod: true,
          pricingReceipt: true,
          deliveryDetails: true,
          items: {
            select: {
              id: true,
              quantity: true,
              unitPriceAmd: true,
              catalogItem: {
                select: {
                  weightGrams: true,
                  lengthCm: true,
                  widthCm: true,
                  heightCm: true,
                },
              },
            },
          },
        },
      });
      if (!current) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
      const storeOrder =
        current.type === OrderType.FOOD_DELIVERY ||
        current.type === OrderType.GROCERY_PICKUP ||
        current.type === OrderType.PHARMA_PRESCRIPTION;
      if (!storeOrder || !canMerchantEditOrder(current.status, current.pickupVerifiedAt)) {
        throw new ApiError(409, "ORDER_EDIT_LOCKED", "Orders can only be edited before the courier verifies pickup.");
      }
      if (!isPricingReceipt(current.pricingReceipt)) {
        throw new ApiError(409, "ORDER_RECEIPT_UNAVAILABLE", "The order receipt cannot be recalculated.");
      }
      const requestedItems = new Map(input.items.map((item) => [item.itemId, item.quantity]));
      if (
        requestedItems.size !== current.items.length ||
        current.items.some((item) => !requestedItems.has(item.id))
      ) {
        throw new ApiError(400, "INVALID_ORDER_ITEMS", "Include every current order item and its final quantity.");
      }
      const additionIds = input.additions.map((addition) => addition.catalogItemId);
      if (new Set(additionIds).size !== additionIds.length) {
        throw new ApiError(400, "DUPLICATE_CATALOG_ITEMS", "Add each new catalog product once and adjust its quantity.");
      }
      const additions = additionIds.length
        ? await transaction.catalogItem.findMany({
            where: {
              id: { in: additionIds },
              section: { merchantId: merchant.id },
              isInStock: true,
            },
            select: {
              id: true,
              name: true,
              priceAmd: true,
              weightGrams: true,
              lengthCm: true,
              widthCm: true,
              heightCm: true,
              optionGroups: {
                where: { required: true },
                select: { id: true },
              },
            },
          })
        : [];
      if (additions.length !== additionIds.length) {
        throw new ApiError(409, "CATALOG_ITEM_UNAVAILABLE", "One or more added products are no longer available from this organization.");
      }
      if (additions.some((item) => item.optionGroups.length > 0)) {
        throw new ApiError(409, "CATALOG_OPTIONS_REQUIRED", "Added products with required options must be configured in the catalog before they can be added to an active order.");
      }
      const details =
        typeof current.deliveryDetails === "object" &&
        current.deliveryDetails !== null &&
        !Array.isArray(current.deliveryDetails)
          ? current.deliveryDetails as Record<string, Prisma.JsonValue>
          : {};
      const selectedCapacity =
        details.dispatchCapacity === "moped" ||
        details.dispatchCapacity === "car" ||
        details.dispatchCapacity === "cargo"
          ? details.dispatchCapacity
          : dispatchCapacityForOrder({
              type: current.type,
              items: current.items,
              deliveryDetails: details,
            });
      const capacityDetails = { ...details, dispatchCapacity: undefined };
      const editedCapacity = dispatchCapacityForOrder({
        type: current.type,
        items: [
          ...current.items.map((item) => ({
            quantity: requestedItems.get(item.id) ?? 0,
            catalogItem: item.catalogItem,
          })),
          ...additions.map((item) => ({
            quantity: input.additions.find((addition) => addition.catalogItemId === item.id)?.quantity ?? 0,
            catalogItem: item,
          })),
        ],
        deliveryDetails: capacityDetails,
      });
      if (editedCapacity !== selectedCapacity) {
        throw new ApiError(
          409,
          "ORDER_CAPACITY_CHANGE_REQUIRES_REQUOTE",
          "This change requires a different delivery vehicle and cannot be applied to the active order.",
        );
      }
      const itemSubtotalAmd =
        current.items.reduce(
          (sum, item) => sum + item.unitPriceAmd * (requestedItems.get(item.id) ?? 0),
          0,
        ) +
        additions.reduce((sum, item) => {
          const addition = input.additions.find((candidate) => candidate.catalogItemId === item.id);
          return sum + item.priceAmd * (addition?.quantity ?? 0);
        }, 0);
      if (itemSubtotalAmd <= 0) {
        throw new ApiError(400, "ORDER_REQUIRES_ITEMS", "An order must contain at least one item.");
      }
      const oldSubtotal = current.items.reduce(
        (sum, item) => sum + item.unitPriceAmd * item.quantity,
        0,
      );
      const serviceFeeRate = oldSubtotal > 0
        ? current.serviceFeeAmd / oldSubtotal
        : 0.05;
      const serviceFeeAmd = Math.max(100, Math.round(itemSubtotalAmd * serviceFeeRate));
      const driverSettlement = current.pricingReceipt.settlements.find((share) => share.party === "driver");
      const merchantSettlement = current.pricingReceipt.settlements.find((share) => share.party === "merchant");
      const driverCommissionRate = driverSettlement && driverSettlement.grossAmd > 0
        ? driverSettlement.commissionAmd / driverSettlement.grossAmd
        : 0.14;
      const merchantCommissionRate = merchantSettlement && merchantSettlement.grossAmd > 0
        ? merchantSettlement.commissionAmd / merchantSettlement.grossAmd
        : MERCHANT_COMMISSION_RATE;
      const pricingReceipt = calculatePricingReceipt({
        service: "food",
        baseFareAmd: itemSubtotalAmd + current.deliveryFeeAmd + serviceFeeAmd +
          current.waitingChargeAmd + current.driverTipAmd,
        itemSubtotalAmd,
        deliveryFeeAmd: current.deliveryFeeAmd,
        serviceFeeAmd,
        waitingChargeAmd: current.waitingChargeAmd,
        driverTipAmd: current.driverTipAmd,
        driverCommissionRate,
        merchantCommissionRate,
      });
      if (pricingReceipt.totalAmd > current.fareAmd) {
        throw new ApiError(
          409,
          "ORDER_PRICE_INCREASE_REQUIRES_CUSTOMER_APPROVAL",
          "This edit increases the order total. Ask the customer to approve the additional amount before applying it.",
        );
      }
      for (const item of current.items) {
        const quantity = requestedItems.get(item.id) ?? 0;
        if (quantity === 0) {
          await transaction.orderItem.delete({ where: { id: item.id } });
        } else {
          await transaction.orderItem.update({
            where: { id: item.id },
            data: { quantity },
          });
        }
      }
      for (const item of additions) {
        const addition = input.additions.find((candidate) => candidate.catalogItemId === item.id);
        if (!addition) continue;
        await transaction.orderItem.create({
          data: {
            orderId: current.id,
            catalogItemId: item.id,
            itemName: item.name,
            quantity: addition.quantity,
            unitPriceAmd: item.priceAmd,
          },
        });
      }
      const pendingRefundAmd = current.fareAmd - pricingReceipt.totalAmd;
      if (pendingRefundAmd > 0 && current.paymentMethod !== "CASH") {
        await transaction.orderItemRefund.upsert({
          where: {
            orderId_orderItemId: {
              orderId: current.id,
              orderItemId: "merchant-edit-total",
            },
          },
          create: {
            orderId: current.id,
            orderItemId: "merchant-edit-total",
            amountAmd: pendingRefundAmd,
          },
          update: {
            amountAmd: { increment: pendingRefundAmd },
            status: "PENDING_PROVIDER",
            providerRef: null,
            processedAt: null,
          },
        });
      }
      const changed = await transaction.order.updateMany({
        where: {
          id: current.id,
          merchantId: merchant.id,
          status: current.status,
          storeStatus: current.storeStatus,
          pickupVerifiedAt: null,
        },
        data: {
          fareAmd: pricingReceipt.totalAmd,
          serviceFeeAmd,
          pricingReceipt: pricingReceipt as Prisma.InputJsonValue,
          deliveryDetails: {
            ...details,
            notes: input.notes,
          } as Prisma.InputJsonValue,
        },
      });
      if (changed.count !== 1) {
        throw new ApiError(409, "ORDER_CHANGED", "The order changed while you were editing it.");
      }
    });

    const updated = await prisma.order.findFirst({
      where: { id: orderId, merchantId: merchant.id },
      select: {
        id: true,
        status: true,
        storeStatus: true,
        isOnHold: true,
        pickupVerifiedAt: true,
        fareAmd: true,
        deliveryFeeAmd: true,
        serviceFeeAmd: true,
        pricingReceipt: true,
        dropoffLabel: true,
        createdAt: true,
        updatedAt: true,
        prepMinutes: true,
        dispatchScheduledAt: true,
        deliveryDetails: true,
        courierDispatchCalls: true,
        merchant: { select: { latitude: true, longitude: true } },
        driver: {
          select: {
            latitude: true,
            longitude: true,
            updatedAt: true,
            user: { select: { firstName: true, lastName: true } },
          },
        },
        pickupVerificationPinEncrypted: true,
        itemRefunds: {
          where: { status: "PENDING_PROVIDER" },
          select: { amountAmd: true },
        },
        items: {
          select: {
            id: true,
            catalogItemId: true,
            itemName: true,
            quantity: true,
            unitPriceAmd: true,
            availability: true,
          },
        },
      },
    });
    if (!updated) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    await publishOrderStatus(orderId, updated.status);
    return restaurantOrderPayload(updated);
  });

  app.post("/me/orders/:orderId/:action", async (request) => {
    const { orderId, action } = z
      .object({
        orderId: orderIdSchema,
        action: z.enum(["accept", "preparing", "ready", "dispatch", "cancel"]),
      })
      .strict()
      .parse(request.params);
    const actionBody = z
      .object({
        prepMinutes: z.number().int().min(5).max(120).optional(),
        courierDispatchAtFraction: z.number().min(0.5).max(0.5).optional(),
      })
      .strict()
      .parse(request.body ?? {});
    if (action === "accept" && actionBody.prepMinutes === undefined) {
      throw new ApiError(
        400,
        "PREP_TIME_REQUIRED",
        "Choose the estimated preparation time."
      );
    }
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true, isVerified: true },
    });
    if (!merchant) {
      throw new ApiError(
        404,
        "MERCHANT_PROFILE_NOT_FOUND",
        "Merchant profile not found."
      );
    }
    if (!merchant.isVerified) {
      throw new ApiError(
        403,
        "MERCHANT_NOT_VERIFIED",
        "Merchant verification is required to manage orders."
      );
    }
    if (action === "cancel") {
      const cancelled = await prisma.$transaction(async (tx) => {
        const order = await tx.order.findFirst({
          where: { id: orderId, merchantId: merchant.id },
          select: {
            id: true,
            status: true,
            pickupVerifiedAt: true,
            driverProfileId: true,
            paymentMethod: true,
            fareAmd: true,
            driver: { select: { userId: true } },
          },
        });
        if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
        if (!canMerchantCancelOrder(order.status, order.pickupVerifiedAt)) {
          throw new ApiError(
            409,
            "ORDER_NOT_CANCELLABLE",
            "An order can only be cancelled before the courier verifies pickup.",
          );
        }
        const updated = await tx.order.updateMany({
          where: {
            id: order.id,
            merchantId: merchant.id,
            status: order.status,
            pickupVerifiedAt: null,
          },
          data: { status: OrderStatus.CANCELLED, isOnHold: false },
        });
        if (updated.count !== 1) {
          throw new ApiError(
            409,
            "ORDER_CHANGED",
            "Order was updated by another request.",
          );
        }
        if (order.paymentMethod === PaymentMethod.CARD) {
          await recordFullCardRefund(tx, order.id, order.fareAmd);
        }
        if (order.driverProfileId) {
          await tx.order.updateMany({
            where: {
              driverProfileId: order.driverProfileId,
              isQueued: true,
              status: OrderStatus.ACCEPTED,
            },
            data: { isQueued: false },
          });
        }
        return order;
      });
      await Promise.all([
        redis.del(
          dispatchOfferKey(orderId),
          dispatchAttemptedDriversKey(orderId),
          dispatchSearchStartedAtKey(orderId),
        ),
        releaseMopedDispatchOffer(orderId),
        ...(cancelled.driver?.userId
          ? [redis.del(`tracking:assignment:${cancelled.driver.userId}:${orderId}`)]
          : []),
      ]);
      await publishOrderStatus(orderId, OrderStatus.CANCELLED);
      return { status: OrderStatus.CANCELLED };
    }
    const scheduledAt =
      action === "accept"
        ? courierDispatchTime(
            new Date(),
            actionBody.prepMinutes ?? 15,
            actionBody.courierDispatchAtFraction ?? 0.5
          )
        : action === "dispatch"
        ? new Date()
        : null;
    const pickupVerification =
      action === "accept" ? createPickupVerification(orderId) : null;
    const updateWhere = {
      id: orderId,
      merchantId: merchant.id,
      isOnHold: false,
      storeStatus: { in: sourceStatusesForAction(action) },
      status: {
        notIn: [
          OrderStatus.CANCELLED,
          OrderStatus.COMPLETED,
          OrderStatus.DELIVERED,
        ],
      },
    };
    const result =
      action === "dispatch"
        ? await prisma.order.updateMany({
            where: {
              ...updateWhere,
              driverProfileId: null,
              courierDispatchCalls: { lt: MAX_COURIER_DISPATCH_CALLS },
            },
            data: {
              dispatchScheduledAt: new Date(),
              courierDispatchCalls: { increment: 1 },
            },
          })
        : action === "ready"
        ? await prisma.order.updateMany({
            where: {
              ...updateWhere,
            },
            data: { storeStatus: StoreOrderStatus.READY_FOR_PICKUP },
          })
        : await prisma.order.updateMany({
            where: {
              ...updateWhere,
            },
            data:
              action === "accept"
                ? {
                    storeStatus: StoreOrderStatus.ACCEPTED,
                    prepMinutes: actionBody.prepMinutes ?? 15,
                    dispatchScheduledAt: scheduledAt,
                    ...(pickupVerification
                      ? {
                          pickupVerificationPinHash: pickupVerification.pinHash,
                          pickupVerificationPinEncrypted:
                            pickupVerification.pinEncrypted,
                        }
                      : {}),
                  }
                : { storeStatus: StoreOrderStatus.PREPARING },
          });
    const order = await prisma.order.findFirst({
      where: { id: orderId, merchantId: merchant.id },
      select: {
        id: true,
        status: true,
        storeStatus: true,
        pickupVerifiedAt: true,
        fareAmd: true,
        deliveryFeeAmd: true,
        serviceFeeAmd: true,
        pricingReceipt: true,
        dropoffLabel: true,
        createdAt: true,
        updatedAt: true,
        prepMinutes: true,
        dispatchScheduledAt: true,
        courierDispatchCalls: true,
        merchant: { select: { latitude: true, longitude: true } },
        driver: {
          select: {
            latitude: true,
            longitude: true,
            updatedAt: true,
            user: { select: { firstName: true, lastName: true } },
          },
        },
        pickupVerificationPinEncrypted: true,
        itemRefunds: {
          where: { status: "PENDING_PROVIDER" },
          select: { amountAmd: true },
        },
        items: {
          select: {
            id: true,
            catalogItemId: true,
            itemName: true,
            quantity: true,
            unitPriceAmd: true,
            availability: true,
          },
        },
      },
    });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    if (action === "dispatch" && !result.count) {
      if (order.driver) {
        throw new ApiError(
          409,
          "COURIER_ALREADY_ASSIGNED",
          "A courier has already accepted this order.",
        );
      }
      if (!canDispatchAnotherCourier(order.courierDispatchCalls, false)) {
        throw new ApiError(
          409,
          "COURIER_DISPATCH_LIMIT_REACHED",
          "This order has already been offered to couriers twice.",
        );
      }
    }
    const alreadyApplied =
      !result.count && actionAlreadyApplied(action, order.storeStatus);
    if (!result.count && !alreadyApplied) {
      throw new ApiError(
        409,
        "ORDER_CHANGED",
        "Order is not in a state for this action."
      );
    }
    await publishOrderStatus(
      order.id,
      order.status,
      order.updatedAt,
      order.storeStatus ?? undefined
    );
    wakeOrderRequestScans();
    if ((action === "ready" || action === "dispatch") && result.count) {
      try {
        await publishDriverOrderCreated(order.id);
      } catch (error) {
        request.log.error(
          {
            orderId: order.id,
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
          "Could not publish the courier-dispatch wake-up; connected drivers will recover via polling."
        );
      }
    }
    return restaurantOrderPayload(order);
  });

  app.post("/me/orders/:orderId/items/:itemId/out-of-stock", async (request) => {
    const { orderId, itemId } = z.object({
      orderId: orderIdSchema,
      itemId: z.string().cuid(),
    }).strict().parse(request.params);
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true, isVerified: true },
    });
    if (!merchant) {
      throw new ApiError(404, "MERCHANT_PROFILE_NOT_FOUND", "Merchant profile not found.");
    }
    if (!merchant.isVerified) {
      throw new ApiError(403, "MERCHANT_NOT_VERIFIED", "Merchant verification is required to manage orders.");
    }
    const result = await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`
        SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE
      `;
      const order = await transaction.order.findFirst({
        where: { id: orderId, merchantId: merchant.id },
        select: {
          id: true,
          status: true,
          storeStatus: true,
          pickupVerifiedAt: true,
          paymentMethod: true,
          deliveryDetails: true,
          fareAmd: true,
          deliveryFeeAmd: true,
          driverTipAmd: true,
          items: {
            select: {
              id: true,
              unitPriceAmd: true,
              quantity: true,
              availability: true,
            },
          },
        },
      });
      if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
      if (
        order.pickupVerifiedAt ||
        !new Set<OrderStatus>([
          OrderStatus.REQUESTED,
          OrderStatus.ACCEPTED,
          OrderStatus.DRIVER_EN_ROUTE,
          OrderStatus.ARRIVED_AT_PICKUP,
          OrderStatus.PREPARING,
          OrderStatus.READY_FOR_PICKUP,
        ]).has(order.status)
      ) {
        throw new ApiError(409, "ORDER_ITEM_LOCKED", "Items can only be marked out of stock before courier pickup.");
      }
      const item = order.items.find((candidate) => candidate.id === itemId);
      if (!item) throw new ApiError(404, "ORDER_ITEM_NOT_FOUND", "Order item not found.");
      if (item.availability === OrderItemAvailability.OUT_OF_STOCK) {
        const refund = await transaction.orderItemRefund.findUnique({
          where: { orderId_orderItemId: { orderId, orderItemId: itemId } },
          select: { status: true, amountAmd: true },
        });
        return {
          orderId,
          status: order.status,
          alreadyMarked: true,
          refundAmd: refund?.amountAmd ?? 0,
          refundStatus: refund?.status ?? "NOT_REQUIRED",
        };
      }
      const itemSubtotalAmd = order.items
        .filter((candidate) => candidate.id !== itemId)
        .reduce(
          (sum, candidate) =>
            sum +
            (candidate.availability === OrderItemAvailability.OUT_OF_STOCK
              ? 0
              : candidate.unitPriceAmd * candidate.quantity),
          0,
        );
      if (itemSubtotalAmd <= 0) {
        throw new ApiError(
          409,
          "ORDER_HAS_NO_AVAILABLE_ITEMS",
          "All remaining items are unavailable; cancel the order instead.",
        );
      }
      const deliveryDetails =
        typeof order.deliveryDetails === "object" &&
        order.deliveryDetails !== null &&
        !Array.isArray(order.deliveryDetails)
          ? order.deliveryDetails
          : null;
      const dispatchCapacity =
        deliveryDetails && "dispatchCapacity" in deliveryDetails
          ? deliveryDetails.dispatchCapacity
          : null;
      const driverCommissionRate =
        dispatchCapacity === "car"
          ? RIDE_PLATFORM_COMMISSION_RATE
          : dispatchCapacity === "cargo"
            ? DEFAULT_PLATFORM_COMMISSION_RATE
            : MOPED_PLATFORM_COMMISSION_RATE;
      const serviceFeeAmd = Math.max(100, Math.round(itemSubtotalAmd * 0.05));
      const pricingReceipt = calculatePricingReceipt({
        service: "food",
        baseFareAmd: itemSubtotalAmd + order.deliveryFeeAmd + serviceFeeAmd,
        itemSubtotalAmd,
        deliveryFeeAmd: order.deliveryFeeAmd,
        serviceFeeAmd,
        driverTipAmd: order.driverTipAmd,
        driverCommissionRate,
        merchantCommissionRate: MERCHANT_COMMISSION_RATE,
      });
      await transaction.orderItem.update({
        where: { id: itemId },
        data: { availability: OrderItemAvailability.OUT_OF_STOCK },
      });
      await transaction.order.update({
        where: { id: order.id },
        data: {
          fareAmd: pricingReceipt.totalAmd,
          serviceFeeAmd,
          pricingReceipt: pricingReceipt as Prisma.InputJsonValue,
        },
      });
      const refundAmd = item.unitPriceAmd * item.quantity;
      const refundStatus =
        order.paymentMethod === "CASH" ? "NOT_REQUIRED" : "PENDING_PROVIDER";
      await transaction.orderItemRefund.create({
        data: {
          orderId,
          orderItemId: itemId,
          amountAmd: refundAmd,
          status: refundStatus,
          ...(refundStatus === "NOT_REQUIRED" ? { processedAt: new Date() } : {}),
        },
      });
      return {
        orderId,
        status: order.status,
        alreadyMarked: false,
        refundAmd,
        refundStatus,
        updatedTotalAmd: pricingReceipt.totalAmd,
      };
    });
    await publishOrderStatus(result.orderId, result.status);
    return {
      ...result,
      ...(result.refundStatus === "PENDING_PROVIDER"
        ? { refundNote: "The partial refund is queued and requires a configured payment provider." }
        : {}),
    };
  });

  app.get("/me/catalog", async (request) => {
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true },
    });
    if (!merchant) {
      throw new ApiError(
        404,
        "MERCHANT_PROFILE_NOT_FOUND",
        "Merchant profile not found."
      );
    }
    const catalog = await getMerchantCatalog(merchant.id);
    if (!catalog) {
      throw new ApiError(
        404,
        "MERCHANT_PROFILE_NOT_FOUND",
        "Merchant profile not found."
      );
    }
    return {
      sections: catalog.menuSections.map((section) => ({
        id: section.id,
        name: section.name,
        sortOrder: section.sortOrder,
        items: section.items.map((item) => ({
          id: item.id,
          sectionId: item.sectionId,
          name: item.name,
          description: item.description ?? "",
          priceAmd: item.priceAmd,
          available: item.isInStock,
          requiresPrescription: item.requiresPrescription,
          sku: item.sku,
          barcode: item.barcode,
          weightGrams: item.weightGrams,
          photoUrl: item.imageUrl,
          optionGroups: item.optionGroups.map((group) => ({
            id: group.id,
            label: group.label,
            required: group.required,
            minSelections: group.minSelections,
            maxSelections: group.maxSelections,
            options: group.options.map((option) => ({
              id: option.id,
              label: option.label,
              priceAmd: option.priceDeltaAmd,
            })),
          })),
          spiceLevel: 0,
          updatedAt: item.updatedAt.toISOString(),
        })),
      })),
    };
  });

  app.get("/me/branches", async (request) => {
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: {
        id: true,
        acceptsOrders: true,
        storeSettings: true,
        branches: {
          orderBy: [{ name: "asc" }, { id: "asc" }],
          select: {
            id: true,
            name: true,
            address: true,
            latitude: true,
            longitude: true,
            isActive: true,
            district: true,
            resolvedAddress: true,
            operatingHours: true,
            openStatus: true,
            itemAvailability: true,
          },
        },
      },
    });
    if (!merchant) {
      throw new ApiError(404, "MERCHANT_PROFILE_NOT_FOUND", "Merchant profile not found.");
    }
    return {
      branches: merchant.branches.map((branch) => ({
        ...branch,
        latitude: Number(branch.latitude),
        longitude: Number(branch.longitude),
        openNow: branchOpenNow(branch, merchant).openNow,
      })),
    };
  });

  app.post("/me/branches", async (request, reply) => {
    const input = z.object({
      name: z.string().trim().min(1).max(120),
      address: z.string().trim().min(1).max(300),
      latitude: z.number().finite().min(-90).max(90).optional(),
      longitude: z.number().finite().min(-180).max(180).optional(),
      operatingHours: z.record(z.string(), z.object({
        open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        close: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      })).optional(),
      openStatus: z.enum(["open", "busy", "paused", "closed"]).optional(),
    }).strict().superRefine((value, context) => {
      if ((value.latitude === undefined) !== (value.longitude === undefined)) {
        context.addIssue({
          code: "custom",
          message: "Provide both coordinates or neither.",
          path: ["latitude"],
        });
      }
    }).parse(request.body);
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true, isVerified: true, acceptsOrders: true },
    });
    if (!merchant) {
      throw new ApiError(404, "MERCHANT_PROFILE_NOT_FOUND", "Merchant profile not found.");
    }
    const coordinates =
      input.latitude !== undefined && input.longitude !== undefined
        ? { lat: input.latitude, lng: input.longitude }
        : await geocodeAddress(input.address);
    const branch = await prisma.$transaction(async (tx) => {
      const created = await tx.merchantBranch.create({
        data: {
          merchantId: merchant.id,
          name: input.name,
          address: input.address,
          latitude: coordinates.lat,
          longitude: coordinates.lng,
          district: detectYerevanDistrict(coordinates.lat, coordinates.lng),
          resolvedAddress: input.address,
          ...(input.operatingHours ? { operatingHours: input.operatingHours } : {}),
          ...(input.openStatus ? { openStatus: input.openStatus } : {}),
        },
        select: {
          id: true,
          name: true,
          address: true,
          latitude: true,
          longitude: true,
          isActive: true,
          district: true,
        },
      });
      await tx.merchantProfile.update({
        where: { id: merchant.id },
        data: {
          address: input.address,
          latitude: coordinates.lat,
          longitude: coordinates.lng,
        },
      });
      await tx.$executeRaw`
        UPDATE "MerchantProfile"
        SET "location" = ST_SetSRID(ST_MakePoint(${coordinates.lng}, ${coordinates.lat}), 4326)
        WHERE "id" = ${merchant.id}
      `;
      return created;
    });
    await invalidateMerchantCatalog(merchant.id);
    return reply.code(201).send({
      ...branch,
      latitude: Number(branch.latitude),
      longitude: Number(branch.longitude),
    });
  });

  app.patch("/me/branches/:branchId", async (request) => {
    const { branchId } = z.object({ branchId: z.string().cuid() }).strict().parse(request.params);
    const input = z.object({
      name: z.string().trim().min(1).max(120).optional(),
      address: z.string().trim().min(1).max(300).optional(),
      latitude: z.number().finite().min(-90).max(90).optional(),
      longitude: z.number().finite().min(-180).max(180).optional(),
      isActive: z.boolean().optional(),
      district: z.string().trim().max(80).nullable().optional(),
      resolvedAddress: z.string().trim().max(300).nullable().optional(),
      operatingHours: z.record(z.string(), z.object({
        open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        close: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      })).nullable().optional(),
      openStatus: z.enum(["open", "busy", "paused", "closed"]).optional(),
      itemAvailability: z.record(z.string(), z.object({
        available: z.boolean().optional(),
        stock: z.number().int().min(0).max(100000).nullable().optional(),
      })).nullable().optional(),
    }).strict().superRefine((value, context) => {
      if ((value.latitude === undefined) !== (value.longitude === undefined)) {
        context.addIssue({
          code: "custom",
          message: "Provide both coordinates or neither.",
          path: ["latitude"],
        });
      }
      if (Object.keys(value).length === 0) {
        context.addIssue({ code: "custom", message: "Provide at least one field." });
      }
    }).parse(request.body);
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true },
    });
    if (!merchant) {
      throw new ApiError(404, "MERCHANT_PROFILE_NOT_FOUND", "Merchant profile not found.");
    }
    const existing = await prisma.merchantBranch.findFirst({
      where: { id: branchId, merchantId: merchant.id },
      select: { latitude: true, longitude: true },
    });
    if (!existing) {
      throw new ApiError(404, "BRANCH_NOT_FOUND", "Merchant branch not found.");
    }
    const coordinates =
      input.latitude !== undefined && input.longitude !== undefined
        ? { lat: input.latitude, lng: input.longitude }
        : input.address !== undefined
          ? await geocodeAddress(input.address)
          : null;
    const updated = await prisma.$transaction(async (tx) => {
      const changed = await tx.merchantBranch.updateMany({
        where: { id: branchId, merchantId: merchant.id },
        data: {
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.address === undefined ? {} : { address: input.address }),
        ...(coordinates ? { latitude: coordinates.lat, longitude: coordinates.lng } : {}),
        ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
        ...(input.district !== undefined
          ? { district: input.district }
          : coordinates
            ? {
                district: detectYerevanDistrict(coordinates.lat, coordinates.lng),
              }
            : {}),
        ...(input.resolvedAddress === undefined
          ? {}
          : { resolvedAddress: input.resolvedAddress ?? input.address ?? null }),
        ...(input.operatingHours === undefined
          ? {}
          : { operatingHours: input.operatingHours ?? Prisma.DbNull }),
        ...(input.openStatus === undefined ? {} : { openStatus: input.openStatus }),
        ...(input.itemAvailability === undefined
          ? {}
          : { itemAvailability: input.itemAvailability ?? Prisma.DbNull }),
        },
      });
      if (coordinates) {
        await tx.merchantProfile.update({
          where: { id: merchant.id },
          data: {
            ...(input.address === undefined ? {} : { address: input.address }),
            latitude: coordinates.lat,
            longitude: coordinates.lng,
          },
        });
        await tx.$executeRaw`
          UPDATE "MerchantProfile"
          SET "location" = ST_SetSRID(ST_MakePoint(${coordinates.lng}, ${coordinates.lat}), 4326)
          WHERE "id" = ${merchant.id}
        `;
      }
      return changed;
    });
    if (updated.count !== 1) {
      throw new ApiError(404, "BRANCH_NOT_FOUND", "Merchant branch not found.");
    }
    const branch = await prisma.merchantBranch.findUniqueOrThrow({
      where: { id: branchId },
      select: {
        id: true,
        name: true,
        address: true,
        latitude: true,
        longitude: true,
        isActive: true,
        district: true,
        resolvedAddress: true,
        operatingHours: true,
        openStatus: true,
        itemAvailability: true,
      },
    });
    await invalidateMerchantCatalog(merchant.id);
    return {
      ...branch,
      latitude: Number(branch.latitude),
      longitude: Number(branch.longitude),
    };
  });

  app.delete("/me/branches/:branchId", async (request, reply) => {
    const { branchId } = z.object({ branchId: z.string().cuid() }).strict().parse(request.params);
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true },
    });
    if (!merchant) {
      throw new ApiError(404, "MERCHANT_PROFILE_NOT_FOUND", "Merchant profile not found.");
    }
    await prisma.$transaction(async (tx) => {
      const branch = await tx.merchantBranch.findFirst({
        where: { id: branchId, merchantId: merchant.id },
        select: { id: true },
      });
      if (!branch) {
        throw new ApiError(404, "BRANCH_NOT_FOUND", "Merchant branch not found.");
      }
      const activeOrders = await tx.order.count({
        where: {
          merchantBranchId: branchId,
          status: { notIn: [OrderStatus.DELIVERED, OrderStatus.COMPLETED, OrderStatus.CANCELLED] },
        },
      });
      if (activeOrders > 0) {
        throw new ApiError(
          409,
          "BRANCH_HAS_ACTIVE_ORDERS",
          "A branch with active orders cannot be deleted.",
        );
      }
      await tx.merchantBranch.delete({ where: { id: branchId } });
    });
    await invalidateMerchantCatalog(merchant.id);
    return reply.code(204).send();
  });

  app.patch("/me/categories/:sectionId", async (request) => {
    const { sectionId } = z.object({ sectionId: z.string().cuid() }).strict().parse(request.params);
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true },
    });
      if (!merchant) {
        throw new ApiError(404, "MERCHANT_PROFILE_NOT_FOUND", "Merchant profile not found.");
      }
      const input = sectionSchema.partial().strict().parse(request.body);
      if (!Object.keys(input).length) {
        throw new ApiError(400, "EMPTY_UPDATE", "Provide at least one category field to update.");
      }
      const section = await prisma.menuSection.findFirst({
        where: { id: sectionId, merchantId: merchant.id },
        select: { id: true },
      });
      if (!section) {
        throw new ApiError(404, "CATEGORY_NOT_FOUND", "Catalog category not found.");
      }
      const category = await prisma.menuSection.update({
        where: { id: section.id },
        data: {
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.sortOrder === undefined ? {} : { sortOrder: input.sortOrder }),
          ...(input.i18n === undefined ? {} : { i18n: input.i18n }),
          ...(input.iconUrl === undefined ? {} : { iconUrl: input.iconUrl }),
        },
        select: { id: true, name: true, sortOrder: true },
      });
      await invalidateMerchantCatalog(merchant.id);
      return { ...category, items: [] };
    });

    app.delete("/me/categories/:sectionId", async (request, reply) => {
      const { sectionId } = z.object({ sectionId: z.string().cuid() }).strict().parse(request.params);
      const merchant = await prisma.merchantProfile.findUnique({
        where: { userId: request.user.sub },
        select: { id: true },
      });
      if (!merchant) {
        throw new ApiError(404, "MERCHANT_PROFILE_NOT_FOUND", "Merchant profile not found.");
      }
      const section = await prisma.menuSection.findFirst({
        where: { id: sectionId, merchantId: merchant.id },
        select: { id: true, _count: { select: { items: true } } },
      });
      if (!section) {
        throw new ApiError(404, "CATEGORY_NOT_FOUND", "Catalog category not found.");
      }
      if (section._count.items > 0) {
        throw new ApiError(409, "CATEGORY_NOT_EMPTY", "Move or delete the products before deleting this category.");
      }
      await prisma.menuSection.delete({ where: { id: section.id } });
      await invalidateMerchantCatalog(merchant.id);
      return reply.code(204).send();
    });

  app.post("/me/categories", async (request, reply) => {
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true },
    });
    if (!merchant) {
      throw new ApiError(
        404,
        "MERCHANT_PROFILE_NOT_FOUND",
        "Merchant profile not found."
      );
    }
    const input = sectionSchema.parse(request.body);
    const category = await prisma.menuSection.create({
      data: {
        merchantId: merchant.id,
        name: input.name,
        ...(input.sortOrder === undefined
          ? {}
          : { sortOrder: input.sortOrder }),
        ...(input.i18n ? { i18n: input.i18n } : {}),
        ...(input.iconUrl ? { iconUrl: input.iconUrl } : {}),
      },
      select: { id: true, name: true, sortOrder: true },
    });
    await invalidateMerchantCatalog(merchant.id);
    return reply.code(201).send({
      id: category.id,
      name: category.name,
      sortOrder: category.sortOrder,
      items: [],
    });
  });

  app.post("/me/products", async (request, reply) => {
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true, category: true },
    });
    if (!merchant) {
      throw new ApiError(
        404,
        "MERCHANT_PROFILE_NOT_FOUND",
        "Merchant profile not found."
      );
    }
    const input = productSchema.parse(request.body);
    if (input.category !== merchant.category) {
      throw new ApiError(
        400,
        "INVALID_PRODUCT_CATEGORY",
        "Product category must match the merchant category."
      );
    }
    if (input.requiresPrescription && merchant.category !== CatalogCategory.PHARMACY) {
      throw new ApiError(
        400,
        "PRESCRIPTION_FLAG_PHARMACY_ONLY",
        "Prescription requirements can only be set for pharmacy products.",
      );
    }
    const section = await prisma.menuSection.findFirst({
      where: { id: input.sectionId, merchantId: merchant.id },
      select: { id: true },
    });
    if (!section)
      throw new ApiError(
        404,
        "CATEGORY_NOT_FOUND",
        "Catalog category not found."
      );
    const { optionGroups = [], ...productData } = input;
    const product = await prisma.catalogItem.create({
      data: {
        sectionId: productData.sectionId,
        name: productData.name,
        category: productData.category,
        priceAmd: productData.priceAmd,
        description: productData.description ?? "",
        ...(productData.imageUrl === undefined
          ? {}
          : { imageUrl: productData.imageUrl }),
        ...(productData.modelGlbPath === undefined
          ? {}
          : { modelGlbPath: productData.modelGlbPath }),
        ...(productData.sku === undefined ? {} : { sku: productData.sku }),
        ...(productData.barcode === undefined
          ? {}
          : { barcode: productData.barcode }),
        ...(productData.isInStock === undefined
          ? {}
          : { isInStock: productData.isInStock }),
        requiresPrescription: productData.requiresPrescription,
        ...(productData.weightGrams === undefined
          ? {}
          : { weightGrams: productData.weightGrams }),
        ...(productData.lengthCm === undefined ? {} : { lengthCm: productData.lengthCm }),
        ...(productData.widthCm === undefined ? {} : { widthCm: productData.widthCm }),
        ...(productData.heightCm === undefined ? {} : { heightCm: productData.heightCm }),
        ...(optionGroups.length
          ? { optionGroups: { create: optionGroupCreateData(optionGroups) } }
          : {}),
      },
      select: {
        id: true,
        sectionId: true,
        name: true,
        description: true,
        priceAmd: true,
        imageUrl: true,
        isInStock: true,
        sku: true,
        barcode: true,
        weightGrams: true,
        requiresPrescription: true,
        updatedAt: true,
        optionGroups: {
          orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
          select: {
            id: true,
            label: true,
            required: true,
            minSelections: true,
            maxSelections: true,
            options: {
              where: { isAvailable: true },
              orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
              select: { id: true, label: true, priceDeltaAmd: true },
            },
          },
        },
      },
    });
    await invalidateMerchantCatalog(merchant.id);
    return reply.code(201).send({
      id: product.id,
      sectionId: product.sectionId,
      name: product.name,
      description: product.description ?? "",
      priceAmd: product.priceAmd,
      photoUrl: product.imageUrl,
      available: product.isInStock,
      requiresPrescription: product.requiresPrescription,
      sku: product.sku,
      barcode: product.barcode,
      weightGrams: product.weightGrams,
      optionGroups: product.optionGroups.map((group) => ({
        ...group,
        options: group.options.map((option) => ({
          ...option,
          priceAmd: option.priceDeltaAmd,
        })),
      })),
      spiceLevel: 0,
      updatedAt: product.updatedAt.toISOString(),
    });
  });

  app.patch("/me/products/:productId", async (request) => {
    const { productId } = z
      .object({ productId: z.string().cuid() })
      .strict()
      .parse(request.params);
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true, category: true },
    });
    if (!merchant) {
      throw new ApiError(
        404,
        "MERCHANT_PROFILE_NOT_FOUND",
        "Merchant profile not found."
      );
    }
    const input = productUpdateSchema.parse(request.body);
    if (
      input.requiresPrescription &&
      merchant.category !== CatalogCategory.PHARMACY
    ) {
      throw new ApiError(
        400,
        "PRESCRIPTION_FLAG_PHARMACY_ONLY",
        "Prescription requirements can only be set for pharmacy products.",
      );
    }
    if (input.category && input.category !== merchant.category) {
      throw new ApiError(
        400,
        "INVALID_PRODUCT_CATEGORY",
        "Product category must match the merchant category."
      );
    }
    const existing = await prisma.catalogItem.findFirst({
      where: { id: productId, section: { merchantId: merchant.id } },
      select: { id: true },
    });
    if (!existing)
      throw new ApiError(
        404,
        "PRODUCT_NOT_FOUND",
        "Catalog product not found."
      );
    const { optionGroups, ...productData } = input;
    const updated = await prisma.catalogItem.update({
      where: { id: productId },
      data: {
        ...(productData.name === undefined ? {} : { name: productData.name }),
        ...(productData.description === undefined
          ? {}
          : { description: productData.description }),
        ...(productData.category === undefined
          ? {}
          : { category: productData.category }),
        ...(productData.priceAmd === undefined
          ? {}
          : { priceAmd: productData.priceAmd }),
        ...(productData.imageUrl === undefined
          ? {}
          : { imageUrl: productData.imageUrl }),
        ...(productData.modelGlbPath === undefined
          ? {}
          : { modelGlbPath: productData.modelGlbPath }),
        ...(productData.sku === undefined ? {} : { sku: productData.sku }),
        ...(productData.barcode === undefined
          ? {}
          : { barcode: productData.barcode }),
        ...(productData.isInStock === undefined
          ? {}
          : { isInStock: productData.isInStock }),
        ...(productData.requiresPrescription === undefined
          ? {}
          : { requiresPrescription: productData.requiresPrescription }),
        ...(productData.weightGrams === undefined
          ? {}
          : { weightGrams: productData.weightGrams }),
        ...(productData.lengthCm === undefined ? {} : { lengthCm: productData.lengthCm }),
        ...(productData.widthCm === undefined ? {} : { widthCm: productData.widthCm }),
        ...(productData.heightCm === undefined ? {} : { heightCm: productData.heightCm }),
        ...(optionGroups === undefined
          ? {}
          : {
              optionGroups: {
                deleteMany: {},
                create: optionGroupCreateData(optionGroups),
              },
            }),
      },
      select: {
        id: true,
        sectionId: true,
        name: true,
        description: true,
        priceAmd: true,
        imageUrl: true,
        isInStock: true,
        requiresPrescription: true,
        updatedAt: true,
        optionGroups: {
          orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
          select: {
            id: true,
            label: true,
            required: true,
            minSelections: true,
            maxSelections: true,
            options: {
              where: { isAvailable: true },
              orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
              select: { id: true, label: true, priceDeltaAmd: true },
            },
          },
        },
      },
    });
    await invalidateMerchantCatalog(merchant.id);
    return {
      id: updated.id,
      sectionId: updated.sectionId,
      name: updated.name,
      description: updated.description ?? "",
      priceAmd: updated.priceAmd,
      photoUrl: updated.imageUrl,
      available: updated.isInStock,
      requiresPrescription: updated.requiresPrescription,
      optionGroups: updated.optionGroups.map((group) => ({
        ...group,
        options: group.options.map((option) => ({
          ...option,
          priceAmd: option.priceDeltaAmd,
        })),
      })),
      spiceLevel: 0,
      updatedAt: updated.updatedAt.toISOString(),
    };
  });

  app.patch("/me/products/:productId/availability", async (request) => {
    const { productId } = z
      .object({ productId: z.string().cuid() })
      .strict()
      .parse(request.params);
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true },
    });

    app.delete("/me/products/:productId", async (request, reply) => {
      const { productId } = z.object({ productId: z.string().cuid() }).strict().parse(request.params);
      const merchant = await prisma.merchantProfile.findUnique({
        where: { userId: request.user.sub },
        select: { id: true },
      });
      if (!merchant) {
        throw new ApiError(404, "MERCHANT_PROFILE_NOT_FOUND", "Merchant profile not found.");
      }
      const deleted = await prisma.catalogItem.deleteMany({
        where: { id: productId, section: { merchantId: merchant.id } },
      });
      if (!deleted.count) {
        throw new ApiError(404, "PRODUCT_NOT_FOUND", "Catalog product not found.");
      }
      await invalidateMerchantCatalog(merchant.id);
      return reply.code(204).send();
    });
    if (!merchant) {
      throw new ApiError(
        404,
        "MERCHANT_PROFILE_NOT_FOUND",
        "Merchant profile not found."
      );
    }
    const { available } = z
      .object({ available: z.boolean() })
      .strict()
      .parse(request.body);
    const result = await prisma.catalogItem.updateMany({
      where: { id: productId, section: { merchantId: merchant.id } },
      data: { isInStock: available },
    });
    if (!result.count)
      throw new ApiError(
        404,
        "PRODUCT_NOT_FOUND",
        "Catalog product not found."
      );
    await invalidateMerchantCatalog(merchant.id);
    const item = await prisma.catalogItem.findUniqueOrThrow({
      where: { id: productId },
      select: {
        id: true,
        sectionId: true,
        name: true,
        description: true,
        priceAmd: true,
        imageUrl: true,
        isInStock: true,
        updatedAt: true,
        optionGroups: {
          orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
          select: {
            id: true,
            label: true,
            required: true,
            minSelections: true,
            maxSelections: true,
            options: {
              where: { isAvailable: true },
              orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
              select: { id: true, label: true, priceDeltaAmd: true },
            },
          },
        },
      },
    });
    return {
      id: item.id,
      sectionId: item.sectionId,
      name: item.name,
      description: item.description ?? "",
      priceAmd: item.priceAmd,
      photoUrl: item.imageUrl,
      available: item.isInStock,
      optionGroups: item.optionGroups.map((group) => ({
        ...group,
        options: group.options.map((option) => ({
          ...option,
          priceAmd: option.priceDeltaAmd,
        })),
      })),
      spiceLevel: 0,
      updatedAt: item.updatedAt.toISOString(),
    };
  });

  app.get("/orders", async (request) => {
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true },
    });
    if (!merchant)
      throw new ApiError(
        404,
        "MERCHANT_PROFILE_NOT_FOUND",
        "Merchant profile not found."
      );
    const orders = await prisma.order.findMany({
      where: { merchantId: merchant.id },
      select: {
        id: true,
        type: true,
        status: true,
        pickupLabel: true,
        dropoffLabel: true,
        fareAmd: true,
        createdAt: true,
        items: {
          select: {
            id: true,
            itemName: true,
            quantity: true,
            unitPriceAmd: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return { orders };
  });

  app.get("/:merchantId/catalog", async (request) => {
    const { merchantId } = merchantIdParams.parse(request.params);
    const merchant = await getMerchantCatalog(merchantId);
    if (!merchant)
      throw new ApiError(404, "MERCHANT_NOT_FOUND", "Merchant not found.");
    return {
      merchant: {
        id: merchant.id,
        businessName: merchant.businessName,
        category: merchant.category,
        address: merchant.address,
        imageUrl: merchant.imageUrl,
        acceptsOrders: merchant.acceptsOrders,
        isVerified: merchant.isVerified,
      },
      sections: merchant.menuSections,
    };
  });

  app.get("/:merchantId/categories", async (request) => {
    const { merchantId } = merchantIdParams.parse(request.params);
    const merchant = await prisma.merchantProfile.findUnique({
      where: { id: merchantId },
      select: { id: true },
    });
    if (!merchant)
      throw new ApiError(404, "MERCHANT_NOT_FOUND", "Merchant not found.");
    const categories = await prisma.menuSection.findMany({
      where: { merchantId },
      select: {
        id: true,
        name: true,
        sortOrder: true,
        _count: { select: { items: true } },
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    return { categories };
  });

  app.post("/:merchantId/categories", async (request, reply) => {
    const { merchantId } = merchantIdParams.parse(request.params);
    await requireMerchantOwner(
      request.user.sub,
      request.user.roles,
      merchantId
    );
    const input = sectionSchema.parse(request.body);
    let category;
    try {
      category = await prisma.menuSection.create({
        data: {
          merchantId,
          name: input.name,
          ...(input.sortOrder === undefined
            ? {}
            : { sortOrder: input.sortOrder }),
          ...(input.i18n ? { i18n: input.i18n } : {}),
          ...(input.iconUrl ? { iconUrl: input.iconUrl } : {}),
        },
        select: { id: true, name: true, sortOrder: true },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(
          409,
          "CATEGORY_ALREADY_EXISTS",
          "A catalog category with this name already exists."
        );
      }
      throw error;
    }
    await invalidateMerchantCatalog(merchantId);
    return reply.code(201).send({ category });
  });

  app.patch("/:merchantId/categories/:sectionId", async (request) => {
    const { merchantId, sectionId } = sectionParams.parse(request.params);
    await requireMerchantOwner(
      request.user.sub,
      request.user.roles,
      merchantId
    );
    const input = sectionSchema.partial().strict().parse(request.body);
    if (!Object.keys(input).length) {
      throw new ApiError(
        400,
        "EMPTY_UPDATE",
        "Provide at least one category field to update."
      );
    }
    const section = await prisma.menuSection.findFirst({
      where: { id: sectionId, merchantId },
      select: { id: true },
    });
    if (!section)
      throw new ApiError(
        404,
        "CATEGORY_NOT_FOUND",
        "Catalog category not found."
      );
    let category;
    try {
      category = await prisma.menuSection.update({
        where: { id: section.id },
        data: {
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.sortOrder === undefined
            ? {}
            : { sortOrder: input.sortOrder }),
        },
        select: { id: true, name: true, sortOrder: true },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(
          409,
          "CATEGORY_ALREADY_EXISTS",
          "A catalog category with this name already exists."
        );
      }
      throw error;
    }
    await invalidateMerchantCatalog(merchantId);
    return { category };
  });

  app.delete("/:merchantId/categories/:sectionId", async (request, reply) => {
    const { merchantId, sectionId } = sectionParams.parse(request.params);
    await requireMerchantOwner(
      request.user.sub,
      request.user.roles,
      merchantId
    );
    const section = await prisma.menuSection.findFirst({
      where: { id: sectionId, merchantId },
      select: { id: true, _count: { select: { items: true } } },
    });
    if (!section)
      throw new ApiError(
        404,
        "CATEGORY_NOT_FOUND",
        "Catalog category not found."
      );
    if (section._count.items) {
      throw new ApiError(
        409,
        "CATEGORY_NOT_EMPTY",
        "Move or delete the products before deleting this category."
      );
    }
    const result = await prisma.menuSection.deleteMany({
      where: { id: section.id, merchantId },
    });
    if (!result.count)
      throw new ApiError(
        404,
        "CATEGORY_NOT_FOUND",
        "Catalog category not found."
      );
    await invalidateMerchantCatalog(merchantId);
    return reply.code(204).send();
  });

  app.post("/:merchantId/products", async (request, reply) => {
    const { merchantId } = merchantIdParams.parse(request.params);
    const merchant = await requireMerchantOwner(
      request.user.sub,
      request.user.roles,
      merchantId
    );
    const input = productSchema.parse(request.body);
    if (input.category !== merchant.category) {
      throw new ApiError(
        400,
        "INVALID_PRODUCT_CATEGORY",
        "Product category must match the merchant category."
      );
    }
    if (input.requiresPrescription && merchant.category !== CatalogCategory.PHARMACY) {
      throw new ApiError(
        400,
        "PRESCRIPTION_FLAG_PHARMACY_ONLY",
        "Prescription requirements can only be set for pharmacy products.",
      );
    }
    const section = await prisma.menuSection.findFirst({
      where: { id: input.sectionId, merchantId },
      select: { id: true },
    });
    if (!section)
      throw new ApiError(
        404,
        "CATEGORY_NOT_FOUND",
        "Catalog category not found."
      );
    const { optionGroups = [] } = input;
    let product;
    try {
      product = await prisma.catalogItem.create({
        data: {
          sectionId: input.sectionId,
          name: input.name,
          category: input.category,
          priceAmd: input.priceAmd,
          description: input.description ?? "",
          ...(input.imageUrl === undefined ? {} : { imageUrl: input.imageUrl }),
          ...(input.modelGlbPath === undefined
            ? {}
            : { modelGlbPath: input.modelGlbPath }),
          ...(input.sku === undefined ? {} : { sku: input.sku }),
          ...(input.barcode === undefined ? {} : { barcode: input.barcode }),
          ...(input.isInStock === undefined
            ? {}
            : { isInStock: input.isInStock }),
          requiresPrescription: input.requiresPrescription,
          ...(input.weightGrams === undefined
            ? {}
            : { weightGrams: input.weightGrams }),
          ...(input.lengthCm === undefined ? {} : { lengthCm: input.lengthCm }),
          ...(input.widthCm === undefined ? {} : { widthCm: input.widthCm }),
          ...(input.heightCm === undefined ? {} : { heightCm: input.heightCm }),
          ...(optionGroups.length
            ? { optionGroups: { create: optionGroupCreateData(optionGroups) } }
            : {}),
        },
        select: {
          id: true,
          sectionId: true,
          name: true,
          category: true,
          priceAmd: true,
          isInStock: true,
          requiresPrescription: true,
          optionGroups: {
            orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
            select: {
              id: true,
              label: true,
              required: true,
              minSelections: true,
              maxSelections: true,
              options: {
                where: { isAvailable: true },
                orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
                select: { id: true, label: true, priceDeltaAmd: true },
              },
            },
          },
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(
          409,
          "PRODUCT_SKU_ALREADY_EXISTS",
          "A product with this SKU already exists in the category."
        );
      }
      throw error;
    }
    await invalidateMerchantCatalog(merchantId);
    return reply.code(201).send({
      product: {
        ...product,
        optionGroups: product.optionGroups.map((group) => ({
          ...group,
          options: group.options.map((option) => ({
            ...option,
            priceAmd: option.priceDeltaAmd,
          })),
        })),
      },
    });
  });

  app.patch("/:merchantId/products/:productId", async (request) => {
    const { merchantId, productId } = productParams.parse(request.params);
    const merchant = await requireMerchantOwner(
      request.user.sub,
      request.user.roles,
      merchantId
    );
    const input = productUpdateSchema.parse(request.body);
    if (!Object.keys(input).length) {
      throw new ApiError(
        400,
        "EMPTY_UPDATE",
        "Provide at least one product field to update."
      );
    }
    if (input.category && input.category !== merchant.category) {
      throw new ApiError(
        400,
        "INVALID_PRODUCT_CATEGORY",
        "Product category must match the merchant category."
      );
    }
    if (
      input.requiresPrescription &&
      merchant.category !== CatalogCategory.PHARMACY
    ) {
      throw new ApiError(
        400,
        "PRESCRIPTION_FLAG_PHARMACY_ONLY",
        "Prescription requirements can only be set for pharmacy products.",
      );
    }
    const product = await prisma.catalogItem.findFirst({
      where: { id: productId, section: { merchantId } },
      select: { id: true },
    });
    if (!product)
      throw new ApiError(
        404,
        "PRODUCT_NOT_FOUND",
        "Catalog product not found."
      );
    const { optionGroups } = input;
    let updated;
    try {
      updated = await prisma.catalogItem.update({
        where: { id: product.id },
        data: {
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.description === undefined
            ? {}
            : { description: input.description }),
          ...(input.category === undefined ? {} : { category: input.category }),
          ...(input.priceAmd === undefined ? {} : { priceAmd: input.priceAmd }),
          ...(input.imageUrl === undefined ? {} : { imageUrl: input.imageUrl }),
          ...(input.modelGlbPath === undefined
            ? {}
            : { modelGlbPath: input.modelGlbPath }),
          ...(input.sku === undefined ? {} : { sku: input.sku }),
          ...(input.barcode === undefined ? {} : { barcode: input.barcode }),
          ...(input.isInStock === undefined
            ? {}
            : { isInStock: input.isInStock }),
          ...(input.requiresPrescription === undefined
            ? {}
            : { requiresPrescription: input.requiresPrescription }),
          ...(input.weightGrams === undefined
            ? {}
            : { weightGrams: input.weightGrams }),
          ...(input.lengthCm === undefined ? {} : { lengthCm: input.lengthCm }),
          ...(input.widthCm === undefined ? {} : { widthCm: input.widthCm }),
          ...(input.heightCm === undefined ? {} : { heightCm: input.heightCm }),
          ...(optionGroups === undefined
            ? {}
            : {
                optionGroups: {
                  deleteMany: {},
                  create: optionGroupCreateData(optionGroups),
                },
              }),
        },
        select: {
          id: true,
          sectionId: true,
          name: true,
          category: true,
          priceAmd: true,
          isInStock: true,
          requiresPrescription: true,
          optionGroups: {
            orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
            select: {
              id: true,
              label: true,
              required: true,
              minSelections: true,
              maxSelections: true,
              options: {
                where: { isAvailable: true },
                orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
                select: { id: true, label: true, priceDeltaAmd: true },
              },
            },
          },
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(
          409,
          "PRODUCT_SKU_ALREADY_EXISTS",
          "A product with this SKU already exists in the category."
        );
      }
      throw error;
    }
    await invalidateMerchantCatalog(merchantId);
    return {
      product: {
        ...updated,
        optionGroups: updated.optionGroups.map((group) => ({
          ...group,
          options: group.options.map((option) => ({
            ...option,
            priceAmd: option.priceDeltaAmd,
          })),
        })),
      },
    };
  });

  app.delete("/:merchantId/products/:productId", async (request, reply) => {
    const { merchantId, productId } = productParams.parse(request.params);
    await requireMerchantOwner(
      request.user.sub,
      request.user.roles,
      merchantId
    );
    const result = await prisma.catalogItem.deleteMany({
      where: { id: productId, section: { merchantId } },
    });
    if (!result.count)
      throw new ApiError(
        404,
        "PRODUCT_NOT_FOUND",
        "Catalog product not found."
      );
    await invalidateMerchantCatalog(merchantId);
    return reply.code(204).send();
  });

  app.patch("/:merchantId/products/:productId/inventory", async (request) => {
    const { merchantId, productId } = productParams.parse(request.params);
    await requireMerchantOwner(
      request.user.sub,
      request.user.roles,
      merchantId
    );
    const { isInStock } = inventorySchema.parse(request.body);
    const result = await prisma.catalogItem.updateMany({
      where: { id: productId, section: { merchantId } },
      data: { isInStock },
    });
    if (!result.count)
      throw new ApiError(
        404,
        "PRODUCT_NOT_FOUND",
        "Catalog product not found."
      );
    await invalidateMerchantCatalog(merchantId);
    return { productId, isInStock };
  });
}
