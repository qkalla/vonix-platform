import {
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import {
  DriverDocumentStatus,
  LivenessStatus,
  MerchantDocumentStatus,
  VerificationStatus,
} from "@prisma/client";
import { createReadStream } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { env } from "./config.js";
import { prisma } from "./db.js";
import { ApiError } from "./errors.js";
import { sendUserPush } from "./push.js";

export type BallerineDocument = {
  id: string;
  category: string;
  type: string;
  issuer: { country: string };
  issuingVersion: number;
  version: number;
  pages: {
    provider: "http";
    uri: string;
    type: "jpg" | "png" | "pdf";
    data: string;
    metadata: { side: string; pageNumber: string };
  }[];
  properties: Record<string, unknown>;
};

export function isBallerineConfigured(): boolean {
  return Boolean(
    env.BALLERINE_API_BASE_URL &&
    env.BALLERINE_PUBLIC_API_URL &&
    env.BALLERINE_API_TOKEN &&
    env.BALLERINE_BUSINESS_WORKFLOW_ID &&
    env.BALLERINE_INDIVIDUAL_WORKFLOW_ID &&
    env.BALLERINE_WEBHOOK_SECRET,
  );
}

export function createBallerineDocumentUrl(
  accountId: string,
  documentId: string,
  expiresAt: number,
): string {
  if (!env.BALLERINE_PUBLIC_API_URL || !env.BALLERINE_WEBHOOK_SECRET) {
    throw new ApiError(
      503,
      "BALLERINE_NOT_CONFIGURED",
      "Ballerine document delivery is not configured.",
    );
  }
  const signedValue = `${accountId}\n${documentId}\n${expiresAt}`;
  const signature = createHmac("sha256", env.BALLERINE_WEBHOOK_SECRET)
    .update(signedValue)
    .digest("hex");
  const url = new URL(
    `/api/v1/verification/ballerine/documents/${encodeURIComponent(documentId)}`,
    env.BALLERINE_PUBLIC_API_URL,
  );
  url.searchParams.set("accountId", accountId);
  url.searchParams.set("expiresAt", String(expiresAt));
  url.searchParams.set("signature", signature);
  return url.toString();
}

export async function startBallerineWorkflow(input: {
  accountId: string;
  workflow: "business" | "individual";
  entityData: Record<string, unknown>;
  documents: BallerineDocument[];
}): Promise<string> {
  if (!isBallerineConfigured()) {
    throw new ApiError(
      503,
      "BALLERINE_NOT_CONFIGURED",
      "Automated verification is not configured. Contact Vonix support or use in-office verification.",
    );
  }
  const workflowId =
    input.workflow === "business"
      ? env.BALLERINE_BUSINESS_WORKFLOW_ID!
      : env.BALLERINE_INDIVIDUAL_WORKFLOW_ID!;
  const baseUrl = env.BALLERINE_API_BASE_URL!.endsWith("/")
    ? env.BALLERINE_API_BASE_URL!
    : `${env.BALLERINE_API_BASE_URL!}/`;
  let response: Response;
  try {
    response = await fetch(
      new URL("api/v1/external/workflows/run", baseUrl),
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${env.BALLERINE_API_TOKEN}`,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          workflowId,
          context: {
            entity: {
              type: input.workflow,
              id: input.accountId,
              data: input.entityData,
            },
            documents: input.documents,
          },
          config: {
            subscriptions: [
              {
                type: "webhook",
                url: new URL(
                  "/api/v1/verification/ballerine/webhook",
                  env.BALLERINE_PUBLIC_API_URL!,
                ).toString(),
                events: ["workflow.completed"],
              },
            ],
          },
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );
  } catch (cause) {
    throw new ApiError(
      502,
      "BALLERINE_UNAVAILABLE",
      cause instanceof Error && cause.name === "TimeoutError"
        ? "Ballerine verification timed out. Try again."
        : "Ballerine verification is temporarily unavailable.",
    );
  }
  if (!response.ok) {
    throw new ApiError(
      502,
      "BALLERINE_WORKFLOW_REJECTED",
      "Ballerine could not start the verification workflow.",
    );
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ApiError(
      502,
      "BALLERINE_INVALID_RESPONSE",
      "Ballerine returned an invalid workflow response.",
    );
  }
  if (
    typeof body !== "object" ||
    body === null ||
    !("workflowRuntimeId" in body) ||
    typeof body.workflowRuntimeId !== "string" ||
    body.workflowRuntimeId.length < 8
  ) {
    throw new ApiError(
      502,
      "BALLERINE_INVALID_RESPONSE",
      "Ballerine returned an invalid workflow response.",
    );
  }
  return body.workflowRuntimeId;
}

export async function updateBallerineWorkflowDocuments(input: {
  workflowRuntimeId: string;
  accountId: string;
  workflow: "business" | "individual";
  entityData: Record<string, unknown>;
  documents: BallerineDocument[];
}): Promise<void> {
  if (!isBallerineConfigured()) {
    throw new ApiError(
      503,
      "BALLERINE_NOT_CONFIGURED",
      "Ballerine document delivery is not configured.",
    );
  }
  const baseUrl = env.BALLERINE_API_BASE_URL!.endsWith("/")
    ? env.BALLERINE_API_BASE_URL!
    : `${env.BALLERINE_API_BASE_URL!}/`;
  let response: Response;
  try {
    response = await fetch(
      new URL(
        `api/v1/external/workflows/${encodeURIComponent(input.workflowRuntimeId)}`,
        baseUrl,
      ),
      {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${env.BALLERINE_API_TOKEN!}`,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          context: {
            entity: {
              type: input.workflow,
              id: input.accountId,
              data: input.entityData,
            },
            documents: input.documents,
          },
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );
  } catch (cause) {
    throw new ApiError(
      502,
      "BALLERINE_UNAVAILABLE",
      cause instanceof Error && cause.name === "TimeoutError"
        ? "Ballerine document delivery timed out. Try again."
        : "Ballerine document delivery is temporarily unavailable.",
    );
  }
  if (!response.ok) {
    throw new ApiError(
      502,
      "BALLERINE_DOCUMENT_UPDATE_REJECTED",
      "Ballerine could not attach the uploaded documents to this verification session.",
    );
  }
}

const webhookSchema = z.object({
  id: z.string().min(1).max(256),
  eventName: z.string().min(1).max(128),
  correlationId: z.string().min(1).max(128),
  workflowFinalState: z.string().optional(),
  data: z.unknown().optional(),
}).passthrough();

function validWebhookSignature(payload: unknown, signature: string): boolean {
  const secret = env.BALLERINE_WEBHOOK_SECRET;
  if (!secret || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret)
    .update(JSON.stringify(payload))
    .digest();
  const actual = Buffer.from(signature, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function rejectionReason(data: unknown): string {
  if (typeof data !== "object" || data === null) return "Ballerine verification was declined.";
  const root = data as Record<string, unknown>;
  const decision =
    typeof root.decision === "object" && root.decision !== null
      ? root.decision as Record<string, unknown>
      : undefined;
  if (typeof decision?.rejectionReason === "string" && decision.rejectionReason.trim()) {
    return decision.rejectionReason.trim().slice(0, 500);
  }
  const documents = Array.isArray(root.documents) ? root.documents : [];
  for (const document of documents) {
    if (typeof document !== "object" || document === null || !("decision" in document)) continue;
    const value = document.decision;
    if (
      typeof value === "object" &&
      value !== null &&
      "rejectionReason" in value &&
      typeof value.rejectionReason === "string" &&
      value.rejectionReason.trim()
    ) {
      return value.rejectionReason.trim().slice(0, 500);
    }
  }
  return "Ballerine verification was declined.";
}

export async function ballerineWebhookRoutes(
  app: FastifyInstance,
): Promise<void> {
  app.post("/ballerine/webhook", async (request, reply) => {
    const signature = request.headers["x-hmac-signature"];
    if (
      typeof signature !== "string" ||
      !validWebhookSignature(request.body, signature)
    ) {
      throw new ApiError(401, "INVALID_WEBHOOK_SIGNATURE", "Webhook signature is invalid.");
    }
    const parsed = webhookSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ApiError(400, "INVALID_WEBHOOK", "Webhook payload is invalid.");
    }
    const event = parsed.data;
    if (event.eventName !== "workflow.completed") {
      return reply.code(200).send({ received: true, processed: false });
    }
    const finalState = event.workflowFinalState?.toLowerCase();
    const status =
      finalState === "approved" || finalState === "auto_approved"
        ? VerificationStatus.VERIFIED
        : finalState === "rejected" || finalState === "auto_rejected"
          ? VerificationStatus.REJECTED
          : undefined;
    if (!status) {
      throw new ApiError(400, "INVALID_WORKFLOW_DECISION", "Workflow decision is not final.");
    }
    const target = await prisma.user.findUnique({
      where: { accountId: event.correlationId },
      select: {
        id: true,
        accountId: true,
        driverProfile: { select: { id: true } },
        merchantProfile: { select: { id: true } },
      },
    });
    if (!target || (!target.driverProfile && !target.merchantProfile)) {
      throw new ApiError(404, "VERIFICATION_ACCOUNT_NOT_FOUND", "Verification account was not found.");
    }
    const reason = status === VerificationStatus.REJECTED
      ? rejectionReason(event.data)
      : null;
    try {
      await prisma.$transaction(async (tx) => {
        await tx.ballerineWebhookEvent.create({
          data: {
            id: event.id,
            accountId: target.accountId,
            eventName: event.eventName,
          },
        });
        await tx.user.update({
          where: { id: target.id },
          data: {
            verificationStatus: status,
            verificationReason: reason,
            ...(status === VerificationStatus.REJECTED
              ? {
                  kycDeclineReason:
                    reason ?? "Automated verification could not confirm your documents.",
                  kycDeclinedByStaffId: "AUTOMATED_KYC_CHECK",
                  kycDeclinedAt: new Date(),
                }
              : status === VerificationStatus.VERIFIED
                ? {
                    kycDeclineReason: null,
                    kycDeclinedByStaffId: null,
                    kycDeclinedAt: null,
                  }
                : {}),
          },
        });
        if (target.driverProfile) {
          await tx.driverProfile.update({
            where: { id: target.driverProfile.id },
            data: {
              verificationStatus: status,
              verificationReason: reason,
              isVerified: status === VerificationStatus.VERIFIED,
              ...(status !== VerificationStatus.VERIFIED ? { isOnline: false } : {}),
              ...(status === VerificationStatus.VERIFIED
                ? { livenessStatus: LivenessStatus.PASSED }
                : {}),
            },
          });
          await tx.driverDocument.updateMany({
            where: { driverProfileId: target.driverProfile.id },
            data: {
              status: status === VerificationStatus.VERIFIED
                ? DriverDocumentStatus.APPROVED
                : DriverDocumentStatus.REJECTED,
              reviewedAt: new Date(),
            },
          });
        }
        if (target.merchantProfile) {
          await tx.merchantProfile.update({
            where: { id: target.merchantProfile.id },
            data: {
              verificationStatus: status,
              verificationReason: reason,
              isVerified: status === VerificationStatus.VERIFIED,
              ...(status !== VerificationStatus.VERIFIED
                ? { acceptsOrders: false }
                : {}),
            },
          });
          await tx.merchantDocument.updateMany({
            where: { merchantProfileId: target.merchantProfile.id },
            data: {
              status: status === VerificationStatus.VERIFIED
                ? MerchantDocumentStatus.APPROVED
                : MerchantDocumentStatus.REJECTED,
              reviewedAt: new Date(),
            },
          });
        }
      });
    } catch (cause) {
      if (
        typeof cause === "object" &&
        cause !== null &&
        "code" in cause &&
        cause.code === "P2002"
      ) {
        return reply.code(200).send({ received: true, duplicate: true });
      }
      throw cause;
    }
    void sendUserPush(
      target.id,
      status === VerificationStatus.VERIFIED
        ? "Account Approved!"
        : "Verification Declined",
      status === VerificationStatus.VERIFIED
        ? "Your Vonix Business account is now active and ready to accept orders."
        : `Verification declined — open Vonix Business to view the reason: ${reason ?? "documents could not be verified"}`,
      { kind: "kyc_status", status },
    );
    return reply.code(200).send({
      received: true,
      accountId: target.accountId,
      verificationStatus: status,
    });
  });
}

export async function ballerineDocumentRoutes(
  app: FastifyInstance,
): Promise<void> {
  app.get("/ballerine/documents/:documentId", async (request, reply) => {
    if (!env.BALLERINE_WEBHOOK_SECRET) {
      throw new ApiError(
        503,
        "BALLERINE_NOT_CONFIGURED",
        "Ballerine document delivery is not configured.",
      );
    }
    const params = z.object({ documentId: z.string().cuid() }).strict().parse(request.params);
    const query = z.object({
      accountId: z.string().regex(/^VNX-(?:BIZ-)?[A-Z0-9]{5}$/),
      expiresAt: z.coerce.number().int().positive(),
      signature: z.string().regex(/^[a-f0-9]{64}$/i),
    }).strict().parse(request.query);
    const signature = createHmac("sha256", env.BALLERINE_WEBHOOK_SECRET ?? "")
      .update(`${query.accountId}\n${params.documentId}\n${query.expiresAt}`)
      .digest();
    const provided = Buffer.from(query.signature, "hex");
    if (
      query.expiresAt < Math.floor(Date.now() / 1000) ||
      query.expiresAt > Math.floor(Date.now() / 1000) + 3600 ||
      provided.length !== signature.length ||
      !timingSafeEqual(provided, signature)
    ) {
      throw new ApiError(403, "DOCUMENT_LINK_EXPIRED", "Document link is invalid or expired.");
    }
    const merchantDocument = await prisma.merchantDocument.findUnique({
      where: { id: params.documentId },
      select: {
        type: true,
        objectKey: true,
        merchantProfileId: true,
        merchantProfile: {
          select: { user: { select: { accountId: true } } },
        },
      },
    });
    const driverDocument = merchantDocument
      ? null
      : await prisma.driverDocument.findUnique({
          where: { id: params.documentId },
          select: {
            objectKey: true,
            driverProfileId: true,
            driverProfile: {
              select: { user: { select: { accountId: true } } },
            },
          },
        });
    const accountId = merchantDocument?.merchantProfile.user.accountId ??
      driverDocument?.driverProfile.user.accountId;
    if (!accountId || accountId !== query.accountId) {
      throw new ApiError(404, "DOCUMENT_NOT_FOUND", "Document was not found.");
    }
    const document = merchantDocument ?? driverDocument;
    if (!document) {
      throw new ApiError(404, "DOCUMENT_NOT_FOUND", "Document was not found.");
    }
    const merchantPrefix = merchantDocument
      ? `merchant-documents/${merchantDocument.merchantProfileId}/`
      : "";
    const driverPrefix = driverDocument
      ? `courier-documents/${driverDocument.driverProfileId}/`
      : "";
    const prefix = merchantPrefix || driverPrefix;
    if (!document.objectKey.startsWith(prefix)) {
      throw new ApiError(404, "DOCUMENT_NOT_FOUND", "Document was not found.");
    }
    const fileName = document.objectKey.slice(prefix.length);
    if (!/^[a-f0-9-]{36}\.(jpg|png|pdf)$/.test(fileName)) {
      throw new ApiError(404, "DOCUMENT_NOT_FOUND", "Document was not found.");
    }
    const profileId = merchantDocument?.merchantProfileId ?? driverDocument?.driverProfileId;
    const storageRoot = merchantDocument
      ? "../private-uploads/merchant-documents/"
      : "../private-uploads/courier-documents/";
    const absolutePath = resolve(
      fileURLToPath(new URL(storageRoot, import.meta.url)),
      profileId!,
      fileName,
    );
    const contentType = fileName.endsWith(".jpg")
      ? "image/jpeg"
      : fileName.endsWith(".png")
        ? "image/png"
        : "application/pdf";
    return reply
      .header("content-type", contentType)
      .header("content-disposition", "attachment")
      .header("cache-control", "private, no-store")
      .header("x-content-type-options", "nosniff")
      .send(createReadStream(absolutePath));
  });
}
