import { OrderStatus, Role, type Prisma } from "@prisma/client";
import { ApiError } from "./errors.js";
import { welcomePromotionIdentityHashes } from "./installIdentity.js";

export const WELCOME_PROMO_MAX_ORDERS = 2;
export const WELCOME_PROMO_MAX_DISCOUNT_AMD = 1_000;

export function isVerifiedArmenianPhone(
  phone: string | null,
  phoneVerifiedAt: Date | null,
): phone is string {
  return Boolean(phoneVerifiedAt && phone && /^\+374\d{8}$/.test(phone));
}

export function calculateWelcomeDiscountAmd(eligibleSubtotalAmd: number): number {
  if (!Number.isSafeInteger(eligibleSubtotalAmd) || eligibleSubtotalAmd < 0) {
    throw new Error("Welcome promotion subtotal must be a non-negative integer.");
  }
  return Math.min(
    WELCOME_PROMO_MAX_DISCOUNT_AMD,
    Math.floor(eligibleSubtotalAmd / 2),
  );
}

const activeOrderStatuses: OrderStatus[] = [
  OrderStatus.REQUESTED,
  OrderStatus.ACCEPTED,
  OrderStatus.DRIVER_EN_ROUTE,
  OrderStatus.ARRIVED_AT_PICKUP,
  OrderStatus.PREPARING,
  OrderStatus.READY_FOR_PICKUP,
  OrderStatus.READY_FOR_DELIVERY,
  OrderStatus.PICKED_UP,
  OrderStatus.IN_TRANSIT,
];

export async function welcomeDiscountForCustomer(
  transaction: Prisma.TransactionClient,
  customerId: string,
  eligibleSubtotalAmd: number,
  installId: string | null = null,
): Promise<number> {
  if (!installId) return 0;
  const customer = await transaction.user.findUnique({
    where: { id: customerId },
    select: { phone: true, phoneVerifiedAt: true, roles: true },
  });
  if (
    !customer ||
    !isVerifiedArmenianPhone(customer.phone, customer.phoneVerifiedAt) ||
    !customer.roles.includes(Role.CLIENT)
  ) {
    return 0;
  }
  const identity = welcomePromotionIdentityHashes(customer.phone, installId);
  const existingClaim = await transaction.welcomePromotionIdentityClaim.findFirst({
    where: {
      OR: [
        { phoneHash: identity.phoneHash },
        { installHash: identity.installHash },
        { userId: customerId },
      ],
    },
    select: {
      userId: true,
      phoneHash: true,
      installHash: true,
    },
  });
  if (
    existingClaim &&
    (existingClaim.userId !== customerId ||
      existingClaim.phoneHash !== identity.phoneHash ||
      existingClaim.installHash !== identity.installHash)
  ) {
    return 0;
  }

  const [completedOrders, reservedDiscounts] = await Promise.all([
    transaction.order.count({
      where: {
        customerId,
        status: { in: [OrderStatus.COMPLETED, OrderStatus.DELIVERED] },
      },
    }),
    transaction.order.count({
      where: {
        customerId,
        welcomeDiscountAmd: { gt: 0 },
        status: { in: activeOrderStatuses },
      },
    }),
  ]);
  if (completedOrders + reservedDiscounts >= WELCOME_PROMO_MAX_ORDERS) return 0;
  return calculateWelcomeDiscountAmd(eligibleSubtotalAmd);
}

export async function claimWelcomePromotionIdentity(
  transaction: Prisma.TransactionClient,
  customerId: string,
  installId: string | null,
): Promise<void> {
  if (!installId) {
    throw new ApiError(
      409,
      "WELCOME_PROMO_CHANGED",
      "A verified app installation is required to use the welcome offer.",
    );
  }
  const customer = await transaction.user.findUnique({
    where: { id: customerId },
    select: { phone: true, phoneVerifiedAt: true, roles: true },
  });
  if (
    !customer ||
    !isVerifiedArmenianPhone(customer.phone, customer.phoneVerifiedAt) ||
    !customer.roles.includes(Role.CLIENT)
  ) {
    throw new ApiError(
      409,
      "WELCOME_PROMO_CHANGED",
      "The welcome offer requires a verified Armenian phone number.",
    );
  }

  const identity = welcomePromotionIdentityHashes(customer.phone, installId);
  const existingClaim = await transaction.welcomePromotionIdentityClaim.findFirst({
    where: {
      OR: [
        { phoneHash: identity.phoneHash },
        { installHash: identity.installHash },
        { userId: customerId },
      ],
    },
    select: {
      userId: true,
      phoneHash: true,
      installHash: true,
    },
  });
  if (existingClaim) {
    if (
      existingClaim.userId === customerId &&
      existingClaim.phoneHash === identity.phoneHash &&
      existingClaim.installHash === identity.installHash
    ) {
      return;
    }
    throw new ApiError(
      409,
      "WELCOME_PROMO_CHANGED",
      "This welcome offer has already been used with another account or app installation.",
    );
  }
  try {
    await transaction.welcomePromotionIdentityClaim.create({
      data: {
        userId: customerId,
        phoneHash: identity.phoneHash,
        installHash: identity.installHash,
      },
    });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      throw new ApiError(
        409,
        "WELCOME_PROMO_CHANGED",
        "This welcome offer has already been used with another account or app installation.",
      );
    }
    throw error;
  }
}
