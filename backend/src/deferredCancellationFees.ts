import {
  DeferredCancellationFeeStatus,
  OrderLedgerEntryType,
  OrderStatus,
  SettlementParty,
  StoreOrderStatus,
  type Prisma,
} from "@prisma/client";
import { ApiError } from "./errors.js";
import { prisma } from "./db.js";
import { wakeOrderRequestScans } from "./scanFlags.js";
import {
  applyWelcomeDiscount,
  attachDeferredCancellationFees,
  type DeferredCancellationFeeAllocation,
  type PricingReceipt,
} from "./pricing.js";
import {
  claimWelcomePromotionIdentity,
  welcomeDiscountForCustomer,
} from "./welcomePromotion.js";

export const DEFERRED_CANCELLATION_FEE_AMD = 200;
const DRIVER_ALLOCATION_AMD = 100;
const PLATFORM_ACCOUNT_ID = "vonix_platform";
const MAX_POSTGRES_INTEGER = 2_147_483_647;

type FeeTransaction = Prisma.TransactionClient;

export function isDeferredCancellationFeeDue(
  status: OrderStatus,
  pickupArrivedAt: Date | null,
  now: Date,
): boolean {
  const arrivalStatuses: OrderStatus[] = [
    OrderStatus.ARRIVED_AT_PICKUP,
    OrderStatus.PREPARING,
    OrderStatus.READY_FOR_PICKUP,
    OrderStatus.READY_FOR_DELIVERY,
    OrderStatus.PICKED_UP,
    OrderStatus.IN_TRANSIT,
    OrderStatus.DELIVERED,
    OrderStatus.COMPLETED,
  ];
  const arrivalHasOccurred = arrivalStatuses.includes(status);
  return arrivalHasOccurred &&
    pickupArrivedAt !== null &&
    now.getTime() - pickupArrivedAt.getTime() >= 60_000;
}

async function lockCustomerFeeBalance(
  transaction: FeeTransaction,
  customerAccountId: string,
): Promise<void> {
  await transaction.$queryRaw<{ locked: boolean }[]>`
    WITH customer_fee_lock AS MATERIALIZED (
      SELECT pg_advisory_xact_lock(
        hashtext('deferred-cancellation:' || ${customerAccountId})::bigint
      )
    )
    SELECT TRUE AS locked FROM customer_fee_lock
  `;
}

export async function cancelOrderWithDeferredFee(input: {
  orderId: string;
  customerAccountId: string;
  expectedStatus: OrderStatus;
  customerCancellationDebtAmd?: number;
  expectedStoreStatus?: StoreOrderStatus;
  changedErrorCode: string;
  changedErrorMessage: string;
}): Promise<{
  alreadyCancelled: boolean;
  feeAmd: number;
  cancellationDebtAmd: number;
}> {
  return prisma.$transaction(async (transaction) => {
    await lockCustomerFeeBalance(transaction, input.customerAccountId);
    const order = await transaction.order.findFirst({
      where: {
        id: input.orderId,
        customerId: input.customerAccountId,
      },
      select: {
        id: true,
        status: true,
        pickupArrivedAt: true,
        driverProfileId: true,
        storeStatus: true,
        createdAt: true,
      },
    });
    if (!order) {
      throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    }
    if (order.status === OrderStatus.CANCELLED) {
      return { alreadyCancelled: true, feeAmd: 0, cancellationDebtAmd: 0 };
    }
    if (
      order.status !== input.expectedStatus ||
      (input.expectedStoreStatus !== undefined &&
        order.storeStatus !== input.expectedStoreStatus)
    ) {
      throw new ApiError(409, input.changedErrorCode, input.changedErrorMessage);
    }

    const updated = await transaction.order.updateMany({
      where: {
        id: order.id,
        customerId: input.customerAccountId,
        status: order.status,
        pickupArrivedAt: order.pickupArrivedAt,
        driverProfileId: order.driverProfileId,
        ...(input.expectedStoreStatus !== undefined
          ? { storeStatus: input.expectedStoreStatus }
          : {}),
      },
      data: { status: OrderStatus.CANCELLED, isOnHold: false },
    });
    if (!updated.count) {
      throw new ApiError(409, input.changedErrorCode, input.changedErrorMessage);
    }

    const cancellationDebtAmd = input.customerCancellationDebtAmd ?? 0;
    if (!Number.isSafeInteger(cancellationDebtAmd) || cancellationDebtAmd < 0) {
      throw new ApiError(400, "INVALID_CANCELLATION_DEBT", "Cancellation debt must be a non-negative AMD amount.");
    }
    const updatedCustomer = await transaction.user.update({
      where: { id: input.customerAccountId },
      data: {
        consecutiveCancellations: { increment: 1 },
        ...(cancellationDebtAmd > 0
          ? { cancellationDebtAmd: { increment: cancellationDebtAmd } }
          : {}),
      },
      select: { cancellationDebtAmd: true },
    });
    if (cancellationDebtAmd > 0) {
      await transaction.customerCancellationDebtEntry.create({
        data: {
          userId: input.customerAccountId,
          orderId: input.orderId,
          type: "CHARGE",
          amountAmd: cancellationDebtAmd,
          balanceAfterAmd: updatedCustomer.cancellationDebtAmd,
        },
      });
    }

    const feeDue = isDeferredCancellationFeeDue(
      order.status,
      order.pickupArrivedAt,
      new Date(),
    ) &&
      Date.now() - order.createdAt.getTime() >= 60_000 &&
      order.driverProfileId !== null &&
      cancellationDebtAmd === 0;
    if (!feeDue || !order.driverProfileId) {
      return {
        alreadyCancelled: false,
        feeAmd: 0,
        cancellationDebtAmd,
      };
    }

    await transaction.deferredCancellationFee.create({
      data: {
        originalOrderId: order.id,
        customerAccountId: input.customerAccountId,
        driverProfileId: order.driverProfileId,
        amountAmd: DEFERRED_CANCELLATION_FEE_AMD,
        driverAllocationAmd: DRIVER_ALLOCATION_AMD,
        platformAllocationAmd: DEFERRED_CANCELLATION_FEE_AMD - DRIVER_ALLOCATION_AMD,
      },
    });
    await transaction.orderLedgerEntry.createMany({
      data: [
        {
          orderId: order.id,
          party: SettlementParty.DRIVER,
          entryType: OrderLedgerEntryType.CANCELLATION_FEE,
          accountId: order.driverProfileId,
          driverProfileId: order.driverProfileId,
          grossAmd: DRIVER_ALLOCATION_AMD,
          commissionAmd: 0,
          payoutAmd: DRIVER_ALLOCATION_AMD,
        },
        {
          orderId: order.id,
          party: SettlementParty.VONIX,
          entryType: OrderLedgerEntryType.CANCELLATION_FEE,
          accountId: PLATFORM_ACCOUNT_ID,
          grossAmd: DEFERRED_CANCELLATION_FEE_AMD - DRIVER_ALLOCATION_AMD,
          commissionAmd: 0,
          payoutAmd: DEFERRED_CANCELLATION_FEE_AMD - DRIVER_ALLOCATION_AMD,
        },
      ],
    });
    return {
      alreadyCancelled: false,
      feeAmd: DEFERRED_CANCELLATION_FEE_AMD,
      cancellationDebtAmd,
    };
  });
}

function isPricingReceipt(value: unknown): value is PricingReceipt {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const receipt = value as Partial<PricingReceipt>;
  return receipt.currency === "AMD" &&
    typeof receipt.totalAmd === "number" &&
    Array.isArray(receipt.lines) &&
    Array.isArray(receipt.settlements);
}

function fallbackCheckoutReceipt(baseFareAmd: number): PricingReceipt {
  return {
    currency: "AMD",
    totalAmd: baseFareAmd,
    commissionAmd: 0,
    platformEarningsAmd: 0,
    driverPayoutAmd: 0,
    merchantPayoutAmd: 0,
    roundingAdjustmentAmd: 0,
    lines: [{ label: "Trip fare", amountAmd: baseFareAmd }],
    settlements: [],
    deferredCancellationFeeAmd: 0,
    cancellationFeeDriverAllocationAmd: 0,
    cancellationFeePlatformAllocationAmd: 0,
    deferredCancellationFeeAllocations: [],
  };
}

function toReceiptAllocation(
  fee: {
    id: string;
    originalOrderId: string;
    customerAccountId: string;
    driverProfileId: string;
    driverAllocationAmd: number;
    platformAccountId: string;
    platformAllocationAmd: number;
  },
): DeferredCancellationFeeAllocation {
  return {
    feeId: fee.id,
    cancelledOrderId: fee.originalOrderId,
    customerAccountId: fee.customerAccountId,
    driverAccountId: fee.driverProfileId,
    driverAllocationAmd: fee.driverAllocationAmd,
    platformAccountId: fee.platformAccountId,
    platformAllocationAmd: fee.platformAllocationAmd,
  };
}

export async function createOrderWithPendingCancellationFees<
  TSelect extends Prisma.OrderSelect & { id: true },
>(
  customerAccountId: string,
  data: Prisma.OrderUncheckedCreateInput,
  select: TSelect,
  options: { installId?: string | null } = {},
): Promise<Prisma.OrderGetPayload<{ select: TSelect }>> {
  return prisma.$transaction(async (transaction) => {
    await lockCustomerFeeBalance(transaction, customerAccountId);
    const coinRedemptionAmd =
      typeof data.coinRedemptionAmd === "number" ? data.coinRedemptionAmd : 0;
    const quotedWelcomeDiscountAmd =
      typeof data.welcomeDiscountAmd === "number" ? data.welcomeDiscountAmd : 0;
    const eligibleSubtotalAmd =
      data.fareAmd + coinRedemptionAmd + quotedWelcomeDiscountAmd;
    const availableWelcomeDiscountAmd = await welcomeDiscountForCustomer(
      transaction,
      customerAccountId,
      eligibleSubtotalAmd,
      options.installId,
    );
    if (
      quotedWelcomeDiscountAmd > 0 &&
      quotedWelcomeDiscountAmd !== availableWelcomeDiscountAmd
    ) {
      throw new ApiError(
        409,
        "WELCOME_PROMO_CHANGED",
        "Your welcome offer changed. Recalculate the fare and try again.",
      );
    }
    const welcomeDiscountAmd =
      quotedWelcomeDiscountAmd || availableWelcomeDiscountAmd;
    const discountedData: Prisma.OrderUncheckedCreateInput = {
      ...data,
      fareAmd: data.fareAmd - (quotedWelcomeDiscountAmd ? 0 : welcomeDiscountAmd),
      welcomeDiscountAmd,
      ...(isPricingReceipt(data.pricingReceipt) && !quotedWelcomeDiscountAmd
        ? {
            pricingReceipt: applyWelcomeDiscount(
              data.pricingReceipt,
              welcomeDiscountAmd,
            ) as Prisma.InputJsonValue,
          }
        : {}),
    };

    const pendingFees = await transaction.deferredCancellationFee.findMany({
      where: {
        customerAccountId,
        status: DeferredCancellationFeeStatus.PENDING,
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        originalOrderId: true,
        customerAccountId: true,
        driverProfileId: true,
        driverAllocationAmd: true,
        platformAccountId: true,
        platformAllocationAmd: true,
        amountAmd: true,
      },
    });
    const feeAmd = pendingFees.reduce((total, fee) => total + fee.amountAmd, 0);
    const totalFareAmd = discountedData.fareAmd + feeAmd;
    if (
      !Number.isSafeInteger(totalFareAmd) ||
      totalFareAmd > MAX_POSTGRES_INTEGER
    ) {
      throw new ApiError(
        409,
        "PENDING_BALANCE_TOO_LARGE",
        "The pending cancellation balance cannot be added to this checkout.",
      );
    }

    const checkoutData: Prisma.OrderUncheckedCreateInput = {
      ...discountedData,
      fareAmd: totalFareAmd,
      deferredCancellationFeeAmd: feeAmd,
      ...(feeAmd > 0
        ? {
            pricingReceipt: attachDeferredCancellationFees(
              isPricingReceipt(discountedData.pricingReceipt)
                ? discountedData.pricingReceipt
                : fallbackCheckoutReceipt(discountedData.fareAmd),
              pendingFees.map(toReceiptAllocation),
            ) as Prisma.InputJsonValue,
          }
        : {}),
    };
    const order = await transaction.order.create({ data: checkoutData, select }) as
      Prisma.OrderGetPayload<{ select: TSelect }> & { id: string };
    wakeOrderRequestScans();
    if (welcomeDiscountAmd > 0) {
      await claimWelcomePromotionIdentity(
        transaction,
        customerAccountId,
        options.installId ?? null,
      );
    }
    if (pendingFees.length > 0) {
      const included = await transaction.deferredCancellationFee.updateMany({
        where: {
          id: { in: pendingFees.map((fee) => fee.id) },
          customerAccountId,
          status: DeferredCancellationFeeStatus.PENDING,
        },
        data: {
          status: DeferredCancellationFeeStatus.INCLUDED_IN_CHECKOUT,
          checkoutOrderId: order.id,
          includedAt: new Date(),
        },
      });
      if (included.count !== pendingFees.length) {
        throw new ApiError(
          409,
          "PENDING_BALANCE_CHANGED",
          "The pending cancellation balance changed during checkout.",
        );
      }
    }
    return order;
  });
}

export function cancellationFeeAllocationsFromRows(
  fees: Array<{
    id: string;
    originalOrderId: string;
    customerAccountId: string;
    driverProfileId: string;
    driverAllocationAmd: number;
    platformAccountId: string;
    platformAllocationAmd: number;
  }>,
): DeferredCancellationFeeAllocation[] {
  return fees.map(toReceiptAllocation);
}
