import {
  OrderType,
  PaymentMethod,
  SettlementParty,
  type Prisma,
} from "@prisma/client";
import { randomUUID } from "node:crypto";
import { ApiError } from "./errors.js";
import {
  attachDeferredCancellationFees,
  calculateOrderFinancials,
  applyVonixCoinRedemption,
  applyWelcomeDiscount,
  calculatePricingReceipt,
  calculateWaitingCharge,
  DEFAULT_PLATFORM_COMMISSION_RATE,
  MOPED_PLATFORM_COMMISSION_RATE,
  RIDE_PLATFORM_COMMISSION_RATE,
} from "./pricing.js";
import {
  cancellationFeeAllocationsFromRows,
} from "./deferredCancellationFees.js";
import { creditVonixCoins } from "./vonixCoins.js";
import { DeferredCancellationFeeStatus } from "@prisma/client";
import { activeCommissionOverride } from "./promoRule.js";
import {
  generateEhdmReceipt,
  persistEhdmReceipt,
  type EhdmPaymentMethod,
} from "./ehdm.js";

type OrderToSettle = {
  id: string;
  customerId: string;
  type: OrderType;
  fareAmd: number;
  deferredCancellationFeeAmd: number;
  waitingChargeAmd: number;
  deliveryFeeAmd: number;
  serviceFeeAmd: number;
  coinRedemptionAmd?: number;
  welcomeDiscountAmd?: number;
  driverProfileId: string | null;
  merchantId: string | null;
  pickupArrivedAt: Date | null;
  pickupDepartedAt: Date | null;
  dropoffArrivedAt: Date | null;
  settledAt: Date | null;
  paymentMethod?: PaymentMethod;
  driverTipAmd?: number;
  deliveryDetails?: unknown;
  items: { unitPriceAmd: number; quantity: number }[];
};

function pricingService(type: OrderType) {
  if (type === OrderType.RIDE) return "ride" as const;
  if (type === OrderType.CARGO) return "cargo" as const;
  if (
    type === OrderType.FOOD_DELIVERY ||
    type === OrderType.GROCERY_PICKUP ||
    type === OrderType.PHARMA_PRESCRIPTION
  ) return "food" as const;
  return "moped" as const;
}

function elapsedSeconds(start: Date | null, end: Date): number {
  return start
    ? Math.max(0, (end.getTime() - start.getTime()) / 1000)
    : 0;
}

function courierCommissionRate(order: OrderToSettle): number {
  if (order.type === OrderType.RIDE) return RIDE_PLATFORM_COMMISSION_RATE;
  if (order.type === OrderType.EXPRESS_MOPED) return MOPED_PLATFORM_COMMISSION_RATE;
  if (
    order.type === OrderType.FOOD_DELIVERY ||
    order.type === OrderType.GROCERY_PICKUP ||
    order.type === OrderType.PHARMA_PRESCRIPTION
  ) {
    const details =
      typeof order.deliveryDetails === "object" &&
      order.deliveryDetails !== null &&
      !Array.isArray(order.deliveryDetails)
        ? order.deliveryDetails as Record<string, unknown>
        : null;
    if (details?.dispatchCapacity === "car") {
      return RIDE_PLATFORM_COMMISSION_RATE;
    }
    if (details?.dispatchCapacity === "cargo") {
      return DEFAULT_PLATFORM_COMMISSION_RATE;
    }
    return MOPED_PLATFORM_COMMISSION_RATE;
  }
  return DEFAULT_PLATFORM_COMMISSION_RATE;
}

export async function settleCompletedOrder(
  transaction: Prisma.TransactionClient,
  order: OrderToSettle,
  completedAt: Date,
) {
  if (order.settledAt) {
    throw new Error("Order settlement has already been recorded.");
  }
  const service = pricingService(order.type);
  const waitingChargeAmd = calculateWaitingCharge({
    service,
    pickupWaitSeconds:
      service === "ride"
        ? elapsedSeconds(order.pickupArrivedAt, order.pickupDepartedAt ?? completedAt)
        : 0,
    dropoffWaitSeconds:
      service === "cargo"
        ? elapsedSeconds(order.dropoffArrivedAt, completedAt)
        : 0,
  });
  const itemSubtotalAmd = order.items.reduce(
    (total, item) => total + item.unitPriceAmd * item.quantity,
    0,
  );
  const promoDriver = order.driverProfileId
    ? await transaction.driverProfile.findUnique({
        where: { id: order.driverProfileId },
        select: { promoCommissionFreeUntil: true },
      })
    : null;
  const driverPromoActive =
    promoDriver?.promoCommissionFreeUntil !== null &&
    promoDriver?.promoCommissionFreeUntil !== undefined &&
    completedAt < promoDriver.promoCommissionFreeUntil;
  const driverCommissionRate = driverPromoActive
    ? 0
    : courierCommissionRate(order);

  // Partner commission override: check driver and merchant profiles for an
  // active 0% override. When active, the platform commission is 0% for the
  // affected party for the duration of the override window.
  const merchantPromoActive = order.merchantId
    ? (await activeCommissionOverride(transaction, order.customerId, completedAt))?.active ?? false
    : false;
  const merchantCommissionRate = merchantPromoActive
    ? 0
    : undefined; // use default from pricing.ts

  const driverOverrideActive = driverPromoActive;
  const merchantOverrideActive = merchantPromoActive;
  if (driverOverrideActive || merchantOverrideActive) {
    await transaction.auditLog.create({
      data: {
        actorId: order.customerId,
        action: "PROMO_COMMISSION_OVERRIDE_SETTLEMENT",
        entityType: "Order",
        entityId: order.id,
        metadata: {
          driverCommissionRate: driverOverrideActive ? 0 : courierCommissionRate(order),
          merchantCommissionRate: merchantOverrideActive ? 0 : undefined,
          driverOverrideActive,
          merchantOverrideActive,
          settledAt: completedAt.toISOString(),
        } as Prisma.InputJsonValue,
      },
    });
  }

  const welcomeDiscountAmd = order.welcomeDiscountAmd ?? 0;
  const tripFareAmd =
    order.fareAmd - order.deferredCancellationFeeAmd + welcomeDiscountAmd;
  if (tripFareAmd < 0) {
    throw new ApiError(
      409,
      "ORDER_NOT_SETTLABLE",
      "The deferred cancellation fee exceeds this trip's fare.",
    );
  }
  const baseReceipt = calculatePricingReceipt({
    service,
    baseFareAmd: tripFareAmd,
    waitingChargeAmd,
    ...(service === "food"
      ? {
          itemSubtotalAmd,
          deliveryFeeAmd: order.deliveryFeeAmd,
          serviceFeeAmd: order.serviceFeeAmd,
        }
      : {}),
    driverTipAmd: order.driverTipAmd ?? 0,
    driverCommissionRate,
    ...(merchantCommissionRate !== undefined
      ? { merchantCommissionRate }
      : {}),
    ...(driverCommissionRate === MOPED_PLATFORM_COMMISSION_RATE
      ? {
          driverCommissionableAmd:
            service === "food" ? order.deliveryFeeAmd : tripFareAmd,
        }
      : {}),
  });
  const deferredFees = order.deferredCancellationFeeAmd > 0
    ? await transaction.deferredCancellationFee.findMany({
        where: {
          checkoutOrderId: order.id,
          status: DeferredCancellationFeeStatus.INCLUDED_IN_CHECKOUT,
        },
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
      })
    : [];
  const appliedFeeAmd = deferredFees.reduce(
    (total, fee) => total + fee.amountAmd,
    0,
  );
  if (appliedFeeAmd !== order.deferredCancellationFeeAmd) {
    throw new ApiError(
      409,
      "ORDER_NOT_SETTLABLE",
      "The deferred cancellation fee allocations do not match this order.",
    );
  }
  const receiptAfterWelcomeDiscount = applyWelcomeDiscount(
    baseReceipt,
    welcomeDiscountAmd,
  );
  const receiptWithDeferredFees = deferredFees.length > 0
    ? attachDeferredCancellationFees(
        receiptAfterWelcomeDiscount,
        cancellationFeeAllocationsFromRows(deferredFees),
      )
    : receiptAfterWelcomeDiscount;
  const receipt = applyVonixCoinRedemption(
    receiptWithDeferredFees,
    order.coinRedemptionAmd ?? 0,
  );

  for (const share of receipt.settlements) {
    if (share.party === "driver" && !order.driverProfileId) {
      throw new ApiError(
        409,
        "ORDER_NOT_SETTLABLE",
        "An assigned driver is required before this order can be completed.",
      );
    }
    if (share.party === "merchant" && !order.merchantId) {
      throw new ApiError(
        409,
        "ORDER_NOT_SETTLABLE",
        "An assigned merchant is required before this store order can be completed.",
      );
    }
  }

  await transaction.order.update({
    where: { id: order.id },
    data: {
      fareAmd: receipt.totalAmd,
      waitingChargeAmd,
      pricingReceipt: receipt as Prisma.InputJsonValue,
      settledAt: completedAt,
    },
  });
  const financials = calculateOrderFinancials({
    grossFare: receipt.totalAmd,
    platformCommission: receipt.commissionAmd,
    driverPayout: receipt.driverPayoutAmd,
    merchantCommission: receipt.settlements
      .filter((share) => share.party === "merchant")
      .reduce((total, share) => total + share.commissionAmd, 0),
    merchantPayout: receipt.merchantPayoutAmd,
    paymentMethod: order.paymentMethod ?? PaymentMethod.CASH,
    coinRedemptionAmd: order.coinRedemptionAmd ?? 0,
    welcomeDiscountAmd,
  });
  await transaction.orderFinancials.create({
    data: {
      orderId: order.id,
      paymentMethod: order.paymentMethod ?? PaymentMethod.CASH,
      welcomeDiscountAmd,
      ...financials,
    },
  });
  const fiscalReceiptId = randomUUID().replaceAll("-", "").toUpperCase();
  const fiscalReceiptReference = `VNX-${fiscalReceiptId}`;
  await transaction.orderFiscalReceipt.create({
    data: {
      orderId: order.id,
      kind:
        (order.paymentMethod ?? PaymentMethod.CASH) === PaymentMethod.CASH
          ? "CASH_SUMMARY"
          : "ELECTRONIC_RECEIPT",
      taxTransactionId: `INT-${fiscalReceiptId}`,
      receiptReference: fiscalReceiptReference,
      payload: {
        status: "INTERNAL_SUMMARY_NOT_SRC_ISSUED",
        orderId: order.id,
        currency: "AMD",
        completedAt: completedAt.toISOString(),
        paymentMethod: order.paymentMethod ?? PaymentMethod.CASH,
        amountAmd: receipt.totalAmd,
        lines: receipt.lines,
        financialBreakdown: {
          platformCommissionAmd: financials.platformCommission,
          stateDutyBaseAmd: financials.platformCommission,
          stateDutyFeeAmd: financials.stateDutyFee,
          gatewayFeeAmd: financials.paymentGatewayFee,
          driverPayoutAmd: financials.driverPayout,
          merchantPayoutAmd: financials.merchantPayout,
        },
        notice:
          (order.paymentMethod ?? PaymentMethod.CASH) === PaymentMethod.CASH
            ? "This Vonix in-app cash summary is not an SRC-issued fiscal receipt. The independent driver is responsible for issuing any required personal fiscal receipt."
            : "This Vonix in-app payment summary is not an SRC-issued fiscal receipt.",
      } as Prisma.InputJsonValue,
      qrData: `vonix://receipt/${fiscalReceiptReference}`,
      stateDutyBaseAmd: financials.platformCommission,
      stateDutyFeeAmd: financials.stateDutyFee,
      platformCommissionAmd: financials.platformCommission,
      issuedAt: completedAt,
    },
  });
  // e-HDM fiscal receipt: immutable, tamper-evident, with 4% card / 5% cash
  // state duty on the platform commission base.
  const paymentMethod: EhdmPaymentMethod =
    (order.paymentMethod ?? PaymentMethod.CASH) === PaymentMethod.CASH
      ? "CASH"
      : "CARD";
  const ehdmResult = await generateEhdmReceipt({
    orderId: order.id,
    amountAmd: receipt.totalAmd,
    platformCommissionAmd: receipt.commissionAmd,
    paymentMethod,
    completedAt,
  });
  await persistEhdmReceipt(transaction, {
    orderId: order.id,
    result: ehdmResult,
    externalProvider: "VONIX_EHDM",
  });
  await transaction.orderLedgerEntry.createMany({
    data: receipt.settlements.map((share) => {
      const party = share.party === "driver"
        ? SettlementParty.DRIVER
        : share.party === "merchant"
          ? SettlementParty.MERCHANT
          : SettlementParty.VONIX;
      const accountId =
        share.party === "driver"
          ? order.driverProfileId
          : share.party === "merchant"
            ? order.merchantId
            : "vonix_platform";
      if (!accountId) {
        throw new Error(`Missing ${share.party} account for order settlement.`);
      }
      return {
        orderId: order.id,
        party,
        accountId,
        grossAmd: share.grossAmd,
        commissionAmd: share.commissionAmd,
        payoutAmd: share.payoutAmd,
        ...(share.party === "driver"
          ? { driverProfileId: order.driverProfileId }
          : {}),
        ...(share.party === "merchant"
          ? { merchantId: order.merchantId }
          : {}),
      };
    }),
  });
  const platformReserveCreditAmd =
    receipt.platformEarningsAmd + (order.coinRedemptionAmd ?? 0);
  if (!Number.isSafeInteger(platformReserveCreditAmd)) {
    throw new ApiError(
      409,
      "ORDER_NOT_SETTLABLE",
      "Platform commission reserve calculation is invalid.",
    );
  }
  await transaction.vonixPlatformReserve.upsert({
    where: { id: "vonix" },
    create: { id: "vonix" },
    update: {},
  });
  await transaction.$queryRaw`
    SELECT "id" FROM "VonixPlatformReserve" WHERE "id" = 'vonix' FOR UPDATE
  `;
  const reserve = await transaction.vonixPlatformReserve.update({
    where: { id: "vonix" },
    data: { balanceAmd: { increment: platformReserveCreditAmd } },
    select: { balanceAmd: true },
  });
  await transaction.vonixReserveEntry.create({
    data: {
      reserveId: "vonix",
      orderId: order.id,
      type: "PLATFORM_EARNINGS",
      amountAmd: platformReserveCreditAmd,
      balanceAmd: reserve.balanceAmd,
      createdAt: completedAt,
    },
  });
  const driverSettlement = receipt.settlements.find(
    (share) => share.party === "driver",
  );
  if (order.driverProfileId && driverSettlement) {
    const wallet = await transaction.driverWallet.upsert({
      where: { driverProfileId: order.driverProfileId },
      create: { driverProfileId: order.driverProfileId },
      update: {},
      select: { escrowBalanceAmd: true, cashDebtAmd: true },
    });
    if ((order.paymentMethod ?? PaymentMethod.CASH) === PaymentMethod.CASH) {
      const newDebt = wallet.cashDebtAmd + driverSettlement.commissionAmd;
      await transaction.driverWallet.update({
        where: { driverProfileId: order.driverProfileId },
        data: { cashDebtAmd: newDebt },
      });
      await transaction.driverProfile.update({
        where: { id: order.driverProfileId },
        data: { cashDebtAmd: newDebt },
      });
      await transaction.driverWalletEntry.create({
        data: {
          driverProfileId: order.driverProfileId,
          orderId: order.id,
          type: "CASH_COMMISSION_DEBT",
          amountAmd: driverSettlement.commissionAmd,
          balanceAfterAmd: newDebt,
        },
      });
    } else {
      const newEscrowBalance =
        wallet.escrowBalanceAmd + driverSettlement.payoutAmd;
      await transaction.driverWallet.update({
        where: { driverProfileId: order.driverProfileId },
        data: { escrowBalanceAmd: newEscrowBalance },
      });
      await transaction.driverWalletEntry.create({
        data: {
          driverProfileId: order.driverProfileId,
          orderId: order.id,
          type: "CARD_EARNINGS_ESCROW",
          amountAmd: driverSettlement.payoutAmd,
          balanceAfterAmd: newEscrowBalance,
        },
      });
    }
  }
  // Account ledger: cash commissions become real debt; card payouts become
  // pending payouts. Mirrors the driver wallet cashDebt/escrow bookkeeping.
  const isCashOrder = (order.paymentMethod ?? PaymentMethod.CASH) === PaymentMethod.CASH;
  if (receipt.settlements.some((s) => s.party !== "vonix" && (s.commissionAmd > 0 || s.payoutAmd > 0))) {
    const [driverProfile, merchantProfile] = await Promise.all([
      order.driverProfileId
        ? transaction.driverProfile.findUnique({
            where: { id: order.driverProfileId },
            select: { userId: true },
          })
        : null,
      order.merchantId
        ? transaction.merchantProfile.findUnique({
            where: { id: order.merchantId },
            select: { userId: true },
          })
        : null,
    ]);
    for (const share of receipt.settlements) {
      if (share.party === "vonix") continue;
      const accountType =
        share.party === "driver" ? "DRIVER" : share.party === "merchant" ? "MERCHANT" : "USER";
      const ownerUserId =
        share.party === "driver" ? driverProfile?.userId : merchantProfile?.userId;
      const fallbackAccountId =
        share.party === "driver" ? order.driverProfileId : order.merchantId;
      const accountId = ownerUserId ?? fallbackAccountId;
      if (!accountId) continue;
      if (isCashOrder && share.commissionAmd > 0) {
        await transaction.accountLedgerEntry.create({
          data: {
            accountId,
            accountType,
            userId: ownerUserId ?? null,
            kind: "CASH_ORDER_COMMISSION_OWED",
            amountAmd: share.commissionAmd,
            reference: order.id,
          },
        });
        if (ownerUserId) {
          await transaction.user.update({
            where: { id: ownerUserId },
            data: { outstandingDebtAmd: { increment: share.commissionAmd } },
          });
        }
      } else if (!isCashOrder && share.payoutAmd > 0) {
        await transaction.accountLedgerEntry.create({
          data: {
            accountId,
            accountType,
            userId: ownerUserId ?? null,
            kind: "CARD_ORDER_PAYOUT_EARNED",
            amountAmd: -share.payoutAmd,
            reference: order.id,
          },
        });
        if (ownerUserId) {
          await transaction.user.update({
            where: { id: ownerUserId },
            data: { pendingPayoutAmd: { increment: share.payoutAmd } },
          });
        }
      }
    }
  }
  await creditVonixCoins(transaction, {
    userId: order.customerId,
    orderId: order.id,
    eligibleGrossAmd: receipt.totalAmd,
    now: completedAt,
  });
  return receipt;
}
