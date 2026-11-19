import { z } from "zod";
import { prisma } from "./db.js";

const uuidV4OrV7 = "[0-9a-f]{8}-[0-9a-f]{4}-[47][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";

export const userIdSchema = z.string().regex(new RegExp(`^usr_${uuidV4OrV7}$`, "i"));
export const driverIdSchema = z.string().regex(new RegExp(`^drv_${uuidV4OrV7}$`, "i"));
export const merchantIdSchema = z.string().regex(new RegExp(`^mrt_${uuidV4OrV7}$`, "i"));
export const orderIdSchema = z.string().regex(new RegExp(`^ord_${uuidV4OrV7}$`, "i"));

export type PublicOrderSector =
  | "ride"
  | "food"
  | "grocery"
  | "cargo"
  | "moped"
  | "retail"
  | "support";

const SECTOR_PREFIX: Record<PublicOrderSector, string> = {
  ride: "0094",
  food: "0095",
  grocery: "0096",
  cargo: "0097",
  moped: "0098",
  retail: "0099",
  support: "0090",
};

export function sectorPrefixForOrderType(type: string | null | undefined): string {
  switch (type) {
    case "RIDE":
      return SECTOR_PREFIX.ride;
    case "FOOD_DELIVERY":
      return SECTOR_PREFIX.food;
    case "GROCERY_PICKUP":
      return SECTOR_PREFIX.grocery;
    case "CARGO":
      return SECTOR_PREFIX.cargo;
    case "EXPRESS_MOPED":
      return SECTOR_PREFIX.moped;
    case "PHARMA_PRESCRIPTION":
      return SECTOR_PREFIX.retail;
    default:
      return SECTOR_PREFIX.ride;
  }
}

export function formatSectorOrderNumber(
  sector: PublicOrderSector,
  sequence: number,
): string {
  return `${SECTOR_PREFIX[sector]}${String(sequence).padStart(4, "0")}`;
}

export function publicOrderNumber(order: {
  orderNumber?: number | null;
  sectorSequence?: number | null | undefined;
  id: string;
  type?: string | null;
}): string {
  const prefix = sectorPrefixForOrderType(order.type);
  const sequence =
    order.sectorSequence ?? order.orderNumber ?? numericFallback(order.id);
  return `${prefix}${String(sequence).padStart(4, "0")}`;
}

/** Attach per-sector sequential ranks (8-digit public IDs) to a batch of orders. */
export async function withSectorSequences<
  T extends { id: string; type?: string | null; orderNumber?: number | null },
>(orders: T[]): Promise<(T & { sectorSequence: number })[]> {
  if (orders.length === 0) return [];
  const rows = await prisma.$queryRaw<
    { id: string; sectorSequence: bigint }[]
  >`
    SELECT o.id,
      ROW_NUMBER() OVER (PARTITION BY o.type ORDER BY o."orderNumber")::bigint AS "sectorSequence"
    FROM "Order" o
    WHERE o.id = ANY(${orders.map((o) => o.id)})
  `;
  const seqById = new Map(rows.map((r) => [r.id, Number(r.sectorSequence)]));
  return orders.map((o) => ({
    ...o,
    sectorSequence: seqById.get(o.id) ?? o.orderNumber ?? 1,
  }));
}

/** Single-order variant of withSectorSequences. */
export async function sectorSequenceForOrder(order: {
  id: string;
  type?: string | null;
  orderNumber?: number | null;
}): Promise<number> {
  const [row] = await prisma.$queryRaw<{ sectorSequence: bigint }[]>`
    SELECT COUNT(*)::bigint + 1 AS "sectorSequence"
    FROM "Order"
    WHERE type = ${order.type ?? "RIDE"}::"OrderType"
      AND "orderNumber" <= ${order.orderNumber ?? 0}
  `;
  return row ? Number(row.sectorSequence) : (order.orderNumber ?? 1);
}

function numericFallback(id: string): number {
  const digits = id.replace(/[^0-9]/g, "");
  const value = Number(digits.slice(-4));
  return Number.isFinite(value) && value > 0 ? value : 1;
}

export function isUserId(value: string): boolean {
  return userIdSchema.safeParse(value).success;
}

export function isDriverId(value: string): boolean {
  return driverIdSchema.safeParse(value).success;
}

export function isMerchantId(value: string): boolean {
  return merchantIdSchema.safeParse(value).success;
}

export function isOrderId(value: string): boolean {
  return orderIdSchema.safeParse(value).success;
}
