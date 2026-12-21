import { OrderStatus, PaymentMethod, StoreOrderStatus, type Prisma } from "@prisma/client";
import { prisma } from "./db.js";
import { publishOrderStatus } from "./websocket/tracking.js";
import { idleScanFlags } from "./scanFlags.js";

/**
 * Merchant acceptance countdown protection for card-paid food/market orders.
 *
 * Card orders are created with `acceptDeadlineAt`. If the merchant has not
 * moved the order out of PENDING by then, the order is auto-cancelled and a
 * full refund is recorded as PENDING_PROVIDER OrderItemRefund rows (picked up
 * by the finance/settlement pipeline), and the customer is notified via the
 * order-status websocket event.
 */

const ACCEPTANCE_WINDOW_MS = 5 * 60 * 1000;
const SWEEP_INTERVAL_MS = 30 * 1000;

export function merchantAcceptanceDeadline(scheduledFor: Date | null, now = new Date()): Date {
  // Immediate orders: 5 minutes from now. Scheduled pre-orders: 5 minutes
  // after the scheduled release time.
  return new Date((scheduledFor ?? now).getTime() + ACCEPTANCE_WINDOW_MS);
}

/**
 * Record a full card refund for an order inside an existing transaction.
 * Refund rows are distributed across order items so their amounts sum to the
 * order's payable total (fareAmd).
 */
export async function recordFullCardRefund(
  tx: Prisma.TransactionClient,
  orderId: string,
  totalAmd: number,
): Promise<number> {
  const items = await tx.orderItem.findMany({
    where: { orderId },
    select: { id: true, quantity: true, unitPriceAmd: true },
  });
  if (items.length === 0) return 0;
  let remaining = Math.max(0, totalAmd);
  let created = 0;
  for (const [index, item] of items.entries()) {
    const isLast = index === items.length - 1;
    const natural = item.unitPriceAmd * item.quantity;
    const amount = isLast ? remaining : Math.min(natural, remaining);
    remaining -= amount;
    if (amount <= 0) continue;
    await tx.orderItemRefund.upsert({
      where: { orderId_orderItemId: { orderId, orderItemId: item.id } },
      create: { orderId, orderItemId: item.id, amountAmd: amount },
      update: { amountAmd: amount, status: "PENDING_PROVIDER", processedAt: null },
    });
    created += 1;
  }
  return created;
}

/** Cancel a still-PENDING card order and refund it. Returns true if cancelled. */
export async function voidPendingCardOrder(orderId: string): Promise<boolean> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      status: true,
      storeStatus: true,
      paymentMethod: true,
      fareAmd: true,
    },
  });
  if (
    !order ||
    order.paymentMethod !== PaymentMethod.CARD ||
    order.status !== OrderStatus.REQUESTED ||
    order.storeStatus !== StoreOrderStatus.PENDING
  ) {
    return false;
  }
  const cancelled = await prisma.$transaction(async (tx) => {
    const updated = await tx.order.updateMany({
      where: {
        id: order.id,
        status: OrderStatus.REQUESTED,
        storeStatus: StoreOrderStatus.PENDING,
      },
      data: { status: OrderStatus.CANCELLED, isOnHold: false },
    });
    if (updated.count !== 1) return false;
    await recordFullCardRefund(tx, order.id, order.fareAmd);
    return true;
  });
  if (cancelled) {
    await publishOrderStatus(order.id, OrderStatus.CANCELLED);
  }
  return cancelled;
}

/** Sweep all card orders whose merchant-acceptance deadline has passed. */
export async function sweepExpiredMerchantAcceptances(
  now = new Date(),
): Promise<{ voided: number; active: number }> {
  // `acceptDeadlineAt: { not: null }` keeps the scan "active" while any pending
  // card order has a deadline — including future ones — so the idle flag only
  // parks once every acceptance window has resolved.
  const pending = await prisma.order.findMany({
    where: {
      acceptDeadlineAt: { not: null },
      paymentMethod: PaymentMethod.CARD,
      status: OrderStatus.REQUESTED,
      storeStatus: StoreOrderStatus.PENDING,
    },
    select: { id: true, acceptDeadlineAt: true },
    orderBy: { acceptDeadlineAt: "asc" },
    take: 100,
  });
  const expired = pending.filter(
    (order) => order.acceptDeadlineAt !== null && order.acceptDeadlineAt < now,
  );
  let voided = 0;
  for (const order of expired) {
    try {
      if (await voidPendingCardOrder(order.id)) voided += 1;
    } catch {
      // Leave for the next sweep tick.
    }
  }
  return { voided, active: pending.length };
}

let sweeperTimer: ReturnType<typeof setInterval> | null = null;

/** Start the periodic acceptance-deadline sweeper (call once at boot). */
export function startMerchantAcceptanceSweeper(): void {
  if (sweeperTimer) return;
  const tick = () => {
    if (!idleScanFlags.merchantAcceptance) return;
    void sweepExpiredMerchantAcceptances()
      .then((result) => {
        idleScanFlags.merchantAcceptance = result.active > 0;
      })
      .catch(() => undefined);
  };
  tick();
  sweeperTimer = setInterval(tick, SWEEP_INTERVAL_MS);
  sweeperTimer.unref?.();
}
