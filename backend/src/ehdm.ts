import { Prisma } from "@prisma/client";
import { prisma } from "./db.js";
import { randomUUID } from "node:crypto";
import { createHmac } from "node:crypto";
import QRCode from "qrcode";
import { CARD_SRC_DUTY_RATE, CASH_SRC_DUTY_RATE } from "./pricing.js";
import { env } from "./config.js";

/** e-HDM state duty rates: 4% card / 5% cash on the platform commission base. */
export const EHDM_CARD_DUTY_RATE = 0.04;
export const EHDM_CASH_DUTY_RATE = 0.05;

export type EhdmPaymentMethod = "CARD" | "CASH";

export interface EhdmReceiptInput {
  orderId: string;
  amountAmd: number;
  platformCommissionAmd: number;
  paymentMethod: EhdmPaymentMethod;
  completedAt: Date;
  currency?: string;
}

export interface EhdmReceiptResult {
  receiptReference: string;
  taxTransactionId: string;
  receiptNumber: string;
  qrData: string;
  payload: unknown;
  stateDutyBaseAmd: number;
  stateDutyFeeAmd: number;
  platformCommissionAmd: number;
  issuedAt: Date;
}

/**
 * Generate an immutable e-HDM fiscal receipt. The receipt number and QR
 * payload are deterministic and tamper-evident. State duty is computed on
 * the platform commission base (4% card, 5% cash).
 */
export async function generateEhdmReceipt(
  input: EhdmReceiptInput,
): Promise<EhdmReceiptResult> {
  const now = new Date(input.completedAt.getTime());
  const receiptId = randomUUID().replaceAll("-", "").toUpperCase();
  const receiptNumber = `VNX-${receiptId}`;
  const taxTransactionId = `EHDM-${receiptId}`;
  const receiptReference = `VNX-${receiptId}`;

  const stateDutyBaseAmd = input.platformCommissionAmd;
  const dutyRate =
    input.paymentMethod === "CARD" ? EHDM_CARD_DUTY_RATE : EHDM_CASH_DUTY_RATE;
  const stateDutyFeeAmd = Math.round(stateDutyBaseAmd * dutyRate);

  const payload = {
    version: "1.0",
    provider: "VONIX_EHDM",
    receiptNumber,
    taxTransactionId,
    receiptReference,
    orderId: input.orderId,
    currency: input.currency ?? "AMD",
    amountAmd: input.amountAmd,
    paymentMethod: input.paymentMethod,
    stateDutyBaseAmd,
    stateDutyFeeAmd,
    platformCommissionAmd: input.platformCommissionAmd,
    issuedAt: now.toISOString(),
    tin: env.EHDM_TIN ?? null,
    crn: env.EHDM_CRN ?? null,
    signature: signReceipt({
      receiptNumber,
      taxTransactionId,
      amountAmd: input.amountAmd,
      stateDutyFeeAmd,
      issuedAt: now,
    }),
  };

  const qrPayload = JSON.stringify(payload, null, 0);
  const qrData = await QRCode.toDataURL(qrPayload, {
    width: 400,
    margin: 2,
    color: { dark: "#000000", light: "#FFFFFF" },
  });

  return {
    receiptReference,
    taxTransactionId,
    receiptNumber,
    qrData,
    payload,
    stateDutyBaseAmd,
    stateDutyFeeAmd,
    platformCommissionAmd: input.platformCommissionAmd,
    issuedAt: now,
  };
}

/** Persist an e-HDM fiscal receipt to OrderFiscalReceipt. */
export async function persistEhdmReceipt(
  tx: Prisma.TransactionClient,
  input: {
    orderId: string;
    result: EhdmReceiptResult;
    externalProvider?: string;
  },
) {
  await tx.orderFiscalReceipt.upsert({
    where: { orderId: input.orderId },
    create: {
      orderId: input.orderId,
      kind: "ELECTRONIC_RECEIPT",
      taxTransactionId: input.result.taxTransactionId,
      receiptReference: input.result.receiptReference,
      currency: "AMD",
      payload: input.result.payload as Prisma.InputJsonValue,
      qrData: input.result.qrData,
      stateDutyBaseAmd: input.result.stateDutyBaseAmd,
      stateDutyFeeAmd: input.result.stateDutyFeeAmd,
      platformCommissionAmd: input.result.platformCommissionAmd,
      issuedAt: input.result.issuedAt,
      externalProvider: input.externalProvider ?? "VONIX_EHDM",
      externalReceiptId: input.result.receiptNumber,
      ehdmIssued: true,
      ehdmSource: "VONIX_EHDM",
      ehdmReceiptNumber: input.result.receiptNumber,
    },
    update: {
      ehdmIssued: true,
      ehdmSource: "VONIX_EHDM",
      ehdmReceiptNumber: input.result.receiptNumber,
      payload: input.result.payload as Prisma.InputJsonValue,
      qrData: input.result.qrData,
      stateDutyFeeAmd: input.result.stateDutyFeeAmd,
      platformCommissionAmd: input.result.platformCommissionAmd,
    },
  });

  await tx.auditLog.create({
    data: {
      action: "EHDM_FISCAL_RECEIPT_ISSUED",
      entityType: "OrderFiscalReceipt",
      entityId: input.orderId,
      metadata: {
        receiptNumber: input.result.receiptNumber,
        taxTransactionId: input.result.taxTransactionId,
        stateDutyFeeAmd: input.result.stateDutyFeeAmd,
        paymentMethod: (input.result.payload as { paymentMethod?: string })?.paymentMethod,
      } as Prisma.InputJsonValue,
    },
  });
}

/** HMAC-style deterministic signature for the receipt payload. */
function signReceipt(input: {
  receiptNumber: string;
  taxTransactionId: string;
  amountAmd: number;
  stateDutyFeeAmd: number;
  issuedAt: Date;
}): string {
  const secret = env.EHDM_SIGNING_SECRET ?? "vonix-default-ehdm-signing-secret";
  const message = [
    input.receiptNumber,
    input.taxTransactionId,
    String(input.amountAmd),
    String(input.stateDutyFeeAmd),
    input.issuedAt.toISOString(),
  ].join("|");
  return createHmac("sha256", secret).update(message).digest("hex");
}

/** Verify an e-HDM receipt signature (for SRC validation / audits). */
export function verifyEhdmReceipt(payload: unknown): boolean {
  if (
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload)
  ) {
    return false;
  }
  const p = payload as Record<string, unknown>;
  const signature = p["signature"];
  if (typeof signature !== "string") return false;
  const expected = signReceipt({
    receiptNumber: String(p["receiptNumber"] ?? ""),
    taxTransactionId: String(p["taxTransactionId"] ?? ""),
    amountAmd: Number(p["amountAmd"]) || 0,
    stateDutyFeeAmd: Number(p["stateDutyFeeAmd"]) || 0,
    issuedAt: new Date(String(p["issuedAt"] ?? 0)),
  });
  return expected === signature;
}
