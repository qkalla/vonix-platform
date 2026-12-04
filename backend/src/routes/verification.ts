import { randomUUID } from "node:crypto";
import {
  DriverDocumentStatus,
  MerchantDocumentStatus,
  Role,
  ServiceTier,
  VehicleType,
  VerificationStatus,
} from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { assertStaffAccess } from "../staffAccess.js";
import {
  biometricalVerifyConfigured,
  createVerificationChallenge,
  submitVerificationAnalysis,
} from "../biometricalVerify.js";
import { createKycSignedDownload, createPresignedKycUpload } from "../media/r2.js";
import {
  analyzeDocumentBuffer,
  phashDistance,
} from "../security/documentForensics.js";

const startSchema = z
  .object({
    applicationId: z.string().cuid(),
    role: z.enum([
      "ride_driver",
      "cargo_driver",
      "moped_courier",
      "restaurant",
      "retail_shop",
      "grocery_store",
    ]),
  })
  .strict();

const roleMap = {
  ride_driver: [Role.RIDE_DRIVER],
  cargo_driver: [Role.CARGO_DRIVER],
  moped_courier: [Role.MOPED_COURIER],
  restaurant: [Role.RESTAURANT_OWNER],
  retail_shop: [Role.PHARMA_BEAUTY_OWNER],
  grocery_store: [Role.GROCERY_OWNER],
} as const;


export async function verificationRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    await app.authenticate(request);
  });

  app.get("/status", async (request) => {
    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: {
        id: true,
        accountId: true,
        verificationStatus: true,
        driverProfile: {
          select: {
            id: true,
            isVerified: true,
            verificationStatus: true,
            livenessStatus: true,
            documents: { select: { type: true, status: true } },
          },
        },
        merchantProfile: {
          select: {
            id: true,
            isVerified: true,
            verificationStatus: true,
            documents: { select: { type: true, status: true } },
          },
        },
      },
    });
    if (!user) {
      throw new ApiError(401, "PARTNER_SESSION_EXPIRED", "Sign in again.");
    }

    const driver = user.driverProfile;
    const merchant = user.merchantProfile;
    const applicationId = driver?.id ?? merchant?.id ?? user.id;
    const verificationStatus =
      driver?.verificationStatus ??
      merchant?.verificationStatus ??
      user.verificationStatus;
    const isVerified =
      driver?.isVerified ?? merchant?.isVerified ?? false;
    const documents = driver?.documents ?? merchant?.documents ?? [];
    const requiredTypes = driver
      ? [
          "GOVERNMENT_ID_FRONT",
          "GOVERNMENT_ID_BACK",
          "DRIVER_LICENSE",
          "SELFIE",
        ]
      : merchant
        ? [
            "BUSINESS_LICENSE",
            "TAX_REGISTRATION",
            "HEALTH_PERMIT",
            "OWNER_ID",
          ]
        : [];
    const submissionComplete =
      requiredTypes.length > 0 &&
      requiredTypes.every((type) =>
        documents.some((document) => document.type === type),
      );
    const rejected =
      verificationStatus === VerificationStatus.REJECTED ||
      documents.some((document) => document.status === "REJECTED");
    const status = isVerified
      ? "approved"
      : rejected
        ? "rejected"
        : verificationStatus === VerificationStatus.PENDING_REVIEW &&
            submissionComplete
          ? "pending"
          : "not_started";

    return {
      applicationId,
      accountId: user.accountId,
      referenceId: applicationId,
      status,
      verificationStatus,
      livenessStatus: driver?.livenessStatus ?? "NOT_STARTED",
      checks: {
        livenessPassed: driver?.livenessStatus === "PASSED",
        documentsAuthentic:
          documents.length > 0 &&
          documents.every((document) => document.status === "APPROVED"),
        faceMatchScore: null,
      },
    };
  });

  app.post("/start", async (request) => {
    const input = startSchema.parse(request.body);
    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: {
        id: true,
        accountId: true,
        roles: true,
        email: true,
        firstName: true,
        lastName: true,
        driverProfile: {
          select: { id: true, userId: true, ballerineWorkflowRuntimeId: true },
        },
        merchantProfile: {
          select: {
            id: true,
            userId: true,
            businessName: true,
            ballerineWorkflowRuntimeId: true,
          },
        },
      },
    });
    const isMerchantRole = [
      "restaurant",
      "retail_shop",
      "grocery_store",
    ].includes(input.role);
    const profile =
      user?.driverProfile?.id === input.applicationId
        ? user.driverProfile
        : user?.merchantProfile?.id === input.applicationId
          ? user.merchantProfile
          : null;
    if (
      !user ||
      (!profile &&
        !(isMerchantRole && input.applicationId === user.id)) ||
      (profile && profile.userId !== request.user.sub) ||
      !roleMap[input.role].some((role) => user.roles.includes(role))
    ) {
      throw new ApiError(
        404,
        "APPLICATION_NOT_FOUND",
        "Verification application not found."
      );
    }

    // Self-hosted biometrical-verify engine: all ID scans and liveness
    // video stay inside our infrastructure. When the engine is not
    // configured (e.g. Render free tier sleeping), fall back to the
    // lightweight local forensics path + mandatory office visit.
    if (biometricalVerifyConfigured()) {
      const challenge = await createVerificationChallenge();
      return {
        accountId: user.accountId,
        challengeId: challenge.challengeId,
        nonce: challenge.nonce,
        videoSeconds: challenge.videoSeconds,
        expiresAt: challenge.expiresAt,
        gestures: ["blink"],
        engine: "biometrical-verify",
        verificationStatus: VerificationStatus.UNVERIFIED,
      };
    }

    return {
      accountId: user.accountId,
      sessionId: randomUUID(),
      expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      gestures: ["blink"],
      engine: "local-forensics",
      verificationStatus: VerificationStatus.UNVERIFIED,
    };
  });

  app.post("/request-office-review", async (request) => {
    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: {
        id: true,
        accountId: true,
        verificationStatus: true,
        driverProfile: {
          select: { id: true, verificationStatus: true, isVerified: true },
        },
        merchantProfile: {
          select: { id: true, verificationStatus: true, isVerified: true },
        },
      },
    });
    if (!user) {
      throw new ApiError(401, "PARTNER_SESSION_EXPIRED", "Sign in again.");
    }
    const profile = user.driverProfile ?? user.merchantProfile;
    if (!profile) {
      throw new ApiError(
        404,
        "APPLICATION_NOT_FOUND",
        "No partner application exists for this account."
      );
    }
    if (profile.isVerified || profile.verificationStatus === VerificationStatus.VERIFIED) {
      return {
        applicationId: profile.id,
        accountId: user.accountId,
        verificationStatus: VerificationStatus.VERIFIED,
        status: "approved",
      };
    }
    if (profile.verificationStatus === VerificationStatus.PENDING_REVIEW) {
      return {
        applicationId: profile.id,
        accountId: user.accountId,
        verificationStatus: VerificationStatus.PENDING_REVIEW,
        status: "pending",
      };
    }
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { verificationStatus: VerificationStatus.PENDING_REVIEW },
      });
      if (user.driverProfile) {
        await tx.driverProfile.update({
          where: { id: user.driverProfile.id },
          data: { verificationStatus: VerificationStatus.PENDING_REVIEW },
        });
      }
      if (user.merchantProfile) {
        await tx.merchantProfile.update({
          where: { id: user.merchantProfile.id },
          data: { verificationStatus: VerificationStatus.PENDING_REVIEW },
        });
      }
      await tx.verificationAudit.create({
        data: {
          subjectUserId: user.id,
          reviewerUserId: user.id,
          method: "IN_OFFICE_REQUESTED",
        },
      });
    });
    return {
      applicationId: profile.id,
      accountId: user.accountId,
      verificationStatus: VerificationStatus.PENDING_REVIEW,
      status: "pending",
    };
  });

  const forensicSchema = z
    .object({
      kind: z.enum([
        "id",
        "passport",
        "license",
        "techpassport",
        "selfie",
        "business_doc",
      ]),
      imageBase64: z.string().min(64).max(14_000_000).optional(),
      sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
      phash: z.string().regex(/^[a-f0-9]{16}$/).optional(),
      tin: z.string().trim().max(20).optional(),
      plateNumber: z.string().trim().max(20).optional(),
      challengeId: z.string().trim().max(128).optional(),
      nonce: z.string().trim().max(256).optional(),
      selfieVideoBase64: z.string().min(64).max(30_000_000).optional(),
      r2Key: z.string().regex(/^kyc-vault\/[a-zA-Z0-9/_-]+$/).max(300).optional(),
      legalEntityType: z.string().trim().max(40).optional(),
      licenseNumber: z.string().trim().max(60).optional(),
      iban: z.string().trim().max(40).optional(),
      idramPhone: z.string().trim().max(20).optional(),
    })
    .strict();

  app.post("/documents/analyze", async (request) => {
    const input = forensicSchema.parse(request.body);
    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: {
        driverProfile: { select: { id: true } },
        merchantProfile: { select: { id: true } },
      },
    });
    let buffer: Buffer | null = null;
    if (input.imageBase64) {
      buffer = Buffer.from(input.imageBase64, "base64");
      if (buffer.length < 32 || buffer.length > 10 * 1024 * 1024) {
        throw new ApiError(400, "INVALID_DOCUMENT", "Document image is empty or too large.");
      }
    }
    if (!buffer && !input.sha256 && !input.selfieVideoBase64) {
      throw new ApiError(400, "INVALID_DOCUMENT", "Provide imageBase64, sha256, or selfieVideoBase64.");
    }

    const sha256 = input.sha256 ?? null;
    const duplicateSha256 = sha256
      ? (await prisma.documentForensicReport.count({
          where: { sha256, userId: { not: request.user.sub } },
        })) > 0
      : false;
    let duplicatePhash = false;
    if (input.phash) {
      const prior = await prisma.documentForensicReport.findMany({
        where: { phash: { not: null }, userId: { not: request.user.sub } },
        select: { phash: true },
        take: 500,
      });
      duplicatePhash = prior.some(
        (row) =>
          row.phash !== null &&
          (phashDistance(row.phash, input.phash!) ?? 99) <= 10,
      );
    }

    const result = buffer
      ? analyzeDocumentBuffer({
          buffer,
          ...(input.tin ? { tin: input.tin } : {}),
          ...(input.plateNumber ? { plateNumber: input.plateNumber } : {}),
          duplicateSha256,
          duplicatePhash,
        })
      : {
          sha256: sha256!,
          format: "unknown" as const,
          flags: [
            ...(duplicateSha256 ? (["DUPLICATE_SHA256"] as const) : []),
            ...(duplicatePhash ? (["DUPLICATE_PHASH"] as const) : []),
          ],
          riskScore: duplicateSha256 ? 60 : duplicatePhash ? 45 : 0,
          tinValid: input.tin ? null : null,
          plateValid: input.plateNumber ? null : null,
        };

    // Self-hosted engine pass: full liveness/deepfake/face-match pipeline.
    // Runs only when BIOMETRICAL_VERIFY_URL is configured and the client
    // supplies a challenge nonce; otherwise the 512MB-safe local
    // forensics result stands and the account proceeds to office review.
    let engineDecision: "APPROVE" | "REJECT" | "REVIEW" | null = null;
    let receiptId: string | null = null;
    if (
      biometricalVerifyConfigured() &&
      input.challengeId &&
      input.nonce &&
      (buffer || input.selfieVideoBase64)
    ) {
      const decision = await submitVerificationAnalysis({
        challengeId: input.challengeId,
        nonce: input.nonce,
        userId: request.user.sub,
        kind: input.kind,
        ...(input.imageBase64 ? { imageBase64: input.imageBase64 } : {}),
        ...(input.selfieVideoBase64
          ? { selfieVideoBase64: input.selfieVideoBase64 }
          : {}),
        ...(input.tin ? { tin: input.tin } : {}),
        ...(input.plateNumber ? { plateNumber: input.plateNumber } : {}),
        ...(result.sha256 ? { sha256: result.sha256 } : {}),
        ...(input.phash ? { phash: input.phash } : {}),
      });
      engineDecision = decision.result;
      receiptId = decision.receiptId ?? null;
      if (decision.result === "REJECT") {
        await prisma.$transaction(async (tx) => {
          await tx.user.update({
            where: { id: request.user.sub },
            data: { verificationStatus: VerificationStatus.REJECTED },
          });
          if (user?.driverProfile) {
            await tx.driverProfile.update({
              where: { id: user.driverProfile.id },
              data: { verificationStatus: VerificationStatus.REJECTED },
            });
          }
          if (user?.merchantProfile) {
            await tx.merchantProfile.update({
              where: { id: user.merchantProfile.id },
              data: { verificationStatus: VerificationStatus.REJECTED },
            });
          }
        });
      } else if (decision.result === "APPROVE") {
        await prisma.$transaction(async (tx) => {
          await tx.user.update({
            where: { id: request.user.sub },
            data: { verificationStatus: VerificationStatus.PENDING_OFFICE_VISIT },
          });
          if (user?.driverProfile) {
            await tx.driverProfile.update({
              where: { id: user.driverProfile.id },
              data: { verificationStatus: VerificationStatus.PENDING_OFFICE_VISIT },
            });
          }
          if (user?.merchantProfile) {
            await tx.merchantProfile.update({
              where: { id: user.merchantProfile.id },
              data: { verificationStatus: VerificationStatus.PENDING_OFFICE_VISIT },
            });
          }
        });
      }
    }

    const status =
      engineDecision === "REJECT" || result.riskScore >= 60
        ? "FLAGGED"
        : engineDecision === "APPROVE"
          ? "ENGINE_APPROVED"
          : result.riskScore >= 25
            ? "REVIEW"
            : "CLEAR";
    const report = await prisma.documentForensicReport.create({
      data: {
        userId: request.user.sub,
        kind: input.kind,
        sha256: result.sha256,
        phash: input.phash ?? null,
        tin: input.tin ?? null,
        plateNumber: input.plateNumber ?? null,
        flags: [...result.flags],
        riskScore: result.riskScore,
        status,
        engineDecision,
        receiptId,
      },
    });
    if (input.r2Key) {
      await prisma.partnerDocument.create({
        data: {
          userId: request.user.sub,
          kind: input.kind,
          r2Key: input.r2Key,
          sha256: result.sha256,
          phash: input.phash ?? null,
          tin: input.tin ?? null,
          plateNumber: input.plateNumber ?? null,
          legalEntityType: input.legalEntityType ?? null,
          licenseNumber: input.licenseNumber ?? null,
          iban: input.iban ?? null,
          idramPhone: input.idramPhone ?? null,
          engineDecision,
          receiptId,
          status: status === "ENGINE_APPROVED" ? "ENGINE_APPROVED" : status,
        },
      });
    }
    return { report, verdict: status, engine: engineDecision };
  });

  const kycUploadSchema = z
    .object({
      kind: z.enum(["id", "passport", "license", "techpassport", "selfie", "business_doc"]),
      contentType: z.enum(["image/jpeg", "image/png", "image/webp", "video/mp4"]),
      extension: z.string().regex(/^[a-z0-9]{2,5}$/),
    })
    .strict();

  app.post("/documents/upload-url", async (request, reply) => {
    const input = kycUploadSchema.parse(request.body);
    const presigned = await createPresignedKycUpload({
      userId: request.user.sub,
      kind: input.kind,
      contentType: input.contentType,
      extension: input.extension,
    });
    if (!presigned) {
      throw new ApiError(503, "VAULT_NOT_CONFIGURED", "Document vault is not configured.");
    }
    return reply.code(201).send({ upload: presigned });
  });

  const officeSlotsQuery = z
    .object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() })
    .strict();

  app.get("/office-slots", async (request) => {
    const { date } = officeSlotsQuery.parse(request.query);
    const day = date ? new Date(`${date}T00:00:00Z`) : new Date();
    if (Number.isNaN(day.getTime())) {
      throw new ApiError(400, "INVALID_DATE", "Invalid date.");
    }
    const slots: { start: string; end: string; available: boolean }[] = [];
    for (let hour = 10; hour < 18; hour += 1) {
      for (const minute of [0, 30]) {
        const start = new Date(day);
        start.setUTCHours(hour, minute, 0, 0);
        const end = new Date(start.getTime() + 30 * 60_000);
        if (start.getTime() <= Date.now()) continue;
        const booked = await prisma.officeVisitBooking.count({
          where: {
            slotStart: start,
            status: { in: ["BOOKED", "COMPLETED"] },
          },
        });
        slots.push({
          start: start.toISOString(),
          end: end.toISOString(),
          available: booked < 4,
        });
      }
    }
    return { date: day.toISOString().slice(0, 10), slots };
  });

  const officeVisitSchema = z
    .object({
      slotStart: z.string().datetime(),
      officeId: z.string().trim().max(64).optional(),
    })
    .strict();

  app.post("/office-visit/book", async (request, reply) => {
    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: {
        id: true,
        driverProfile: { select: { id: true } },
        merchantProfile: { select: { id: true } },
      },
    });
    if (!user || (!user.driverProfile && !user.merchantProfile)) {
      throw new ApiError(404, "APPLICATION_NOT_FOUND", "No partner application exists.");
    }
    const input = officeVisitSchema.parse(request.body);
    const slotStart = new Date(input.slotStart);
    if (Number.isNaN(slotStart.getTime()) || slotStart.getTime() <= Date.now()) {
      throw new ApiError(400, "INVALID_SLOT", "Choose a future time slot.");
    }
    const slotEnd = new Date(slotStart.getTime() + 30 * 60_000);
    const clash = await prisma.officeVisitBooking.count({
      where: {
        userId: user.id,
        status: { in: ["BOOKED", "COMPLETED"] },
        slotStart: { gte: new Date(slotStart.getTime() - 30 * 60_000), lte: slotEnd },
      },
    });
    if (clash > 0) {
      throw new ApiError(409, "SLOT_CONFLICT", "You already have a visit booked in this window.");
    }
    const capacity = await prisma.officeVisitBooking.count({
      where: { slotStart, status: { in: ["BOOKED", "COMPLETED"] } },
    });
    if (capacity >= 4) {
      throw new ApiError(409, "SLOT_FULL", "This time slot is fully booked.");
    }
    const qrToken = randomUUID();
    const booking = await prisma.$transaction(async (tx) => {
      const created = await tx.officeVisitBooking.create({
        data: {
          userId: user.id,
          officeId: input.officeId ?? null,
          slotStart,
          slotEnd,
          qrToken,
        },
      });
      await tx.user.update({
        where: { id: user.id },
        data: { verificationStatus: VerificationStatus.PENDING_OFFICE_VISIT },
      });
      if (user.driverProfile) {
        await tx.driverProfile.update({
          where: { id: user.driverProfile.id },
          data: { verificationStatus: VerificationStatus.PENDING_OFFICE_VISIT },
        });
      }
      if (user.merchantProfile) {
        await tx.merchantProfile.update({
          where: { id: user.merchantProfile.id },
          data: { verificationStatus: VerificationStatus.PENDING_OFFICE_VISIT },
        });
      }
      await tx.verificationAudit.create({
        data: {
          subjectUserId: user.id,
          reviewerUserId: user.id,
          method: "OFFICE_VISIT_BOOKED",
        },
      });
      return created;
    });
    return reply.code(201).send({
      booking: {
        id: booking.id,
        slotStart: booking.slotStart.toISOString(),
        slotEnd: booking.slotEnd.toISOString(),
        qrToken: booking.qrToken,
        status: booking.status,
      },
      verificationStatus: VerificationStatus.PENDING_OFFICE_VISIT,
    });
  });
}

const manualApprovalSchema = z
  .object({
    accountId: z.string().regex(/^VNX-(?:BIZ-)?[A-Z0-9]{5}$/),
    verifiedByWorkerId: z.string().trim().min(1).max(64),
  })
  .strict();

const manualRejectionSchema = z
  .object({
    accountId: z.string().regex(/^VNX-(?:BIZ-)?[A-Z0-9]{5}$/),
    verifiedByWorkerId: z.string().trim().min(1).max(64),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

const queueQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    sector: z.string().trim().min(1).max(60).optional(),
    kind: z.enum(["driver", "merchant"]).optional(),
  })
  .strict();

const VERIFICATION_STAFF_ROLES = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.IN_OFFICE_VERIFIER,
] as const;

const FINANCE_STAFF_ROLES = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.FINANCE_MANAGER,
] as const;

async function requireRole(
  request: { user: { sub: string; roles: Role[] } },
  allowed: readonly Role[],
): Promise<{ id: string; accountId: string | null }> {
  if (!request.user.roles.some((role) => allowed.includes(role))) {
    throw new ApiError(403, "FORBIDDEN", "Administrator access is required.");
  }
  const reviewer = await prisma.user.findUnique({
    where: { id: request.user.sub },
    select: { id: true, accountId: true, roles: true },
  });
  if (!reviewer || !reviewer.roles.some((role) => allowed.includes(role))) {
    throw new ApiError(403, "FORBIDDEN", "Administrator access is required.");
  }
  return reviewer;
}

async function requireAdmin(request: {
  user: { sub: string; roles: Role[] };
}): Promise<{ id: string; accountId: string | null }> {
  return requireRole(request, VERIFICATION_STAFF_ROLES);
}

const SENSITIVE_DRIVER_DOCUMENTS = new Set([
  "GOVERNMENT_ID_FRONT",
  "GOVERNMENT_ID_BACK",
  "DRIVER_LICENSE",
]);

const SENSITIVE_MERCHANT_DOCUMENTS = new Set(["OWNER_ID"]);

function isSensitiveDocument(kind: "driver" | "merchant", type: string): boolean {
  return kind === "driver"
    ? SENSITIVE_DRIVER_DOCUMENTS.has(type)
    : SENSITIVE_MERCHANT_DOCUMENTS.has(type);
}

const MERCHANT_SECTOR_LABELS: Record<string, string> = {
  FOOD: "Restaurant",
  GROCERY: "Grocery",
  PHARMACY: "Pharmacy",
  SHOP: "Shop",
  BEAUTY: "Beauty",
};

function driverSectorAndTier(
  serviceTier: ServiceTier | null,
  vehicleType: VehicleType | null,
): { sector: string; tier: string | null } {
  if (serviceTier === ServiceTier.CARGO) {
    const cargoLabel =
      vehicleType === VehicleType.TRUCK
        ? "Cargo Large"
        : vehicleType === VehicleType.SPRINTER
          ? "Cargo Medium"
          : vehicleType === VehicleType.VAN
            ? "Cargo Small"
            : "Cargo";
    return { sector: "Cargo & Moped", tier: cargoLabel };
  }
  if (
    serviceTier === ServiceTier.MOPED_EXPRESS ||
    serviceTier === ServiceTier.FOOD_DELIVERY ||
    serviceTier === ServiceTier.GROCERY ||
    serviceTier === ServiceTier.PHARMACY ||
    vehicleType === VehicleType.MOPED ||
    vehicleType === VehicleType.MOTORCYCLE
  ) {
    return { sector: "Cargo & Moped", tier: "Moped Courier" };
  }
  const rideTier =
    serviceTier === ServiceTier.START
      ? "Start"
      : serviceTier === ServiceTier.COMFORT
        ? "Comfort"
        : serviceTier === ServiceTier.BUSINESS
          ? "Business"
          : serviceTier
            ? serviceTier
            : null;
  return { sector: "Rides", tier: rideTier };
}

async function findPartnerTarget(accountId: string) {
  return prisma.user.findUnique({
    where: { accountId },
    select: {
      id: true,
      accountId: true,
      driverProfile: { select: { id: true } },
      merchantProfile: { select: { id: true } },
    },
  });
}

export async function adminVerificationRoutes(
  app: FastifyInstance
): Promise<void> {
  app.addHook("preHandler", async (request) => {
    await app.authenticate(request);
    await assertStaffAccess(request);
  });

  app.get("/verification/documents", async (request) => {
    await requireAdmin(request);
    const { status, userId } = z
      .object({
        status: z.string().trim().max(40).optional(),
        userId: z.string().trim().max(64).optional(),
      })
      .strict()
      .parse(request.query);
    const documents = await prisma.partnerDocument.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(userId ? { userId } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return { documents };
  });

  app.get("/verification/documents/:documentId/url", async (request) => {
    await requireAdmin(request);
    const { documentId } = z
      .object({ documentId: z.string().cuid() })
      .parse(request.params);
    const doc = await prisma.partnerDocument.findUnique({
      where: { id: documentId },
      select: { r2Key: true },
    });
    if (!doc) throw new ApiError(404, "DOCUMENT_NOT_FOUND", "Document not found.");
    const url = await createKycSignedDownload(doc.r2Key);
    if (!url) {
      throw new ApiError(503, "VAULT_NOT_CONFIGURED", "Document vault is not configured.");
    }
    return { url, expiresIn: 300 };
  });

  app.post("/verification/office-visit/scan", async (request) => {
    const reviewer = await requireAdmin(request);
    const { qrToken } = z
      .object({ qrToken: z.string().uuid() })
      .strict()
      .parse(request.body);
    const booking = await prisma.officeVisitBooking.findUnique({
      where: { qrToken },
    });
    if (!booking || booking.status === "CANCELLED") {
      throw new ApiError(404, "VISIT_NOT_FOUND", "Office visit pass not found.");
    }
    if (booking.status === "COMPLETED") {
      return { bookingId: booking.id, status: "COMPLETED", alreadyScanned: true };
    }
    const result = await prisma.$transaction(async (tx) => {
      await tx.officeVisitBooking.update({
        where: { id: booking.id },
        data: { status: "COMPLETED" },
      });
      await tx.user.update({
        where: { id: booking.userId },
        data: { verificationStatus: VerificationStatus.VERIFIED },
      });
      const driver = await tx.driverProfile.findFirst({
        where: { userId: booking.userId },
        select: { id: true },
      });
      if (driver) {
        await tx.driverProfile.update({
          where: { id: driver.id },
          data: { verificationStatus: VerificationStatus.VERIFIED, isVerified: true },
        });
      }
      const merchant = await tx.merchantProfile.findFirst({
        where: { userId: booking.userId },
        select: { id: true },
      });
      if (merchant) {
        await tx.merchantProfile.update({
          where: { id: merchant.id },
          data: { verificationStatus: VerificationStatus.VERIFIED, isVerified: true },
        });
      }
      await tx.auditLog.create({
        data: {
          actorId: reviewer.id,
          actorEmail: reviewer.accountId ?? "staff",
          action: "verification.office_visit_completed",
          entityType: "OfficeVisitBooking",
          entityId: booking.id,
          metadata: { userId: booking.userId },
        },
      });
      return booking;
    });
    return { bookingId: result.id, status: "COMPLETED" };
  });

  const statusUpdateSchema = z
    .object({
      accountId: z.string().trim().min(3).max(40),
      status: z.enum([
        "UNVERIFIED",
        "PENDING_REVIEW",
        "PENDING_OFFICE_VISIT",
        "VERIFIED",
        "REJECTED",
      ]),
      reason: z.string().trim().max(300).optional(),
    })
    .strict();

  app.post("/verification/status", async (request) => {
    const reviewer = await requireAdmin(request);
    const input = statusUpdateSchema.parse(request.body);
    const target = await prisma.user.findUnique({
      where: { accountId: input.accountId },
      select: {
        id: true,
        driverProfile: { select: { id: true } },
        merchantProfile: { select: { id: true } },
      },
    });
    if (!target) {
      throw new ApiError(404, "USER_NOT_FOUND", "Account not found.");
    }
    const status = input.status as VerificationStatus;
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: target.id },
        data: {
          verificationStatus: status,
          verificationReason: input.reason ?? null,
        },
      });
      if (target.driverProfile) {
        await tx.driverProfile.update({
          where: { id: target.driverProfile.id },
          data: {
            verificationStatus: status,
            isVerified: status === VerificationStatus.VERIFIED,
          },
        });
      }
      if (target.merchantProfile) {
        await tx.merchantProfile.update({
          where: { id: target.merchantProfile.id },
          data: {
            verificationStatus: status,
            isVerified: status === VerificationStatus.VERIFIED,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          actorId: reviewer.id,
          actorEmail: reviewer.accountId ?? "staff",
          action: "verification.status_set",
          entityType: "User",
          entityId: target.id,
          metadata: { accountId: input.accountId, status, reason: input.reason ?? null },
        },
      });
    });
    return { accountId: input.accountId, verificationStatus: status };
  });

  app.post("/verification/manual-approve", async (request) => {
    const reviewer = await requireAdmin(request);
    const input = manualApprovalSchema.parse(request.body);
    const target = await prisma.user.findUnique({
      where: { accountId: input.accountId },
      select: {
        id: true,
        accountId: true,
        driverProfile: { select: { id: true } },
        merchantProfile: { select: { id: true } },
      },
    });
    if (
      input.verifiedByWorkerId !== reviewer.id &&
      input.verifiedByWorkerId !== reviewer.accountId
    ) {
      throw new ApiError(
        403,
        "REVIEWER_ID_MISMATCH",
        "The reviewer ID must match the authenticated administrator."
      );
    }
    if (!target || (!target.driverProfile && !target.merchantProfile)) {
      throw new ApiError(
        404,
        "PARTNER_ACCOUNT_NOT_FOUND",
        "No driver or merchant account was found for this Account ID."
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: target.id },
        data: {
          verificationStatus: VerificationStatus.VERIFIED,
          verificationReason: null,
        },
      });
      if (target.driverProfile) {
        await tx.driverProfile.update({
          where: { id: target.driverProfile.id },
          data: {
            isVerified: true,
            verificationStatus: VerificationStatus.VERIFIED,
            verificationReason: null,
          },
        });
        await tx.driverDocument.updateMany({
          where: { driverProfileId: target.driverProfile.id },
          data: {
            status: DriverDocumentStatus.APPROVED,
            reviewedAt: new Date(),
          },
        });
      }
      if (target.merchantProfile) {
        await tx.merchantProfile.update({
          where: { id: target.merchantProfile.id },
          data: {
            isVerified: true,
            verificationStatus: VerificationStatus.VERIFIED,
            verificationReason: null,
          },
        });
        await tx.merchantDocument.updateMany({
          where: { merchantProfileId: target.merchantProfile.id },
          data: {
            status: MerchantDocumentStatus.APPROVED,
            reviewedAt: new Date(),
          },
        });
      }
      await tx.verificationAudit.create({
        data: {
          subjectUserId: target.id,
          reviewerUserId: reviewer.id,
          method: "IN_OFFICE_MANUAL",
        },
      });
    });

    return {
      accountId: target.accountId,
      verificationStatus: VerificationStatus.VERIFIED,
      isVerified: true,
      verifiedByWorkerId: reviewer.accountId,
    };
  });

  app.get("/verification/queue", async (request) => {
    const reviewer = await requireAdmin(request);
    void reviewer;
    const query = queueQuerySchema.parse(request.query ?? {});
    const searchFilter = query.q
      ? {
          OR: [
            { firstName: { contains: query.q, mode: "insensitive" as const } },
            { lastName: { contains: query.q, mode: "insensitive" as const } },
            { email: { contains: query.q, mode: "insensitive" as const } },
            { phone: { contains: query.q, mode: "insensitive" as const } },
            { accountId: { contains: query.q, mode: "insensitive" as const } },
          ],
        }
      : {};
    const documentSelect = {
      select: { type: true, status: true, submittedAt: true },
      orderBy: { submittedAt: "asc" as const },
    };
    const [drivers, merchants] = await Promise.all([
      query.kind === "merchant"
        ? Promise.resolve([])
        : prisma.driverProfile.findMany({
        where: {
          verificationStatus: {
            in: [VerificationStatus.PENDING_REVIEW, VerificationStatus.UNVERIFIED],
          },
          user: searchFilter,
        },
        select: {
          id: true,
          isVerified: true,
          verificationStatus: true,
          vehicleType: true,
          serviceTier: true,
          createdAt: true,
          user: {
            select: {
              accountId: true,
              firstName: true,
              lastName: true,
              email: true,
              phone: true,
              roles: true,
            },
          },
          documents: documentSelect,
        },
        orderBy: { createdAt: "asc" },
        take: 200,
      }),
      query.kind === "driver"
        ? Promise.resolve([])
        : prisma.merchantProfile.findMany({
        where: {
          verificationStatus: {
            in: [VerificationStatus.PENDING_REVIEW, VerificationStatus.UNVERIFIED],
          },
          user: searchFilter,
        },
        select: {
          id: true,
          isVerified: true,
          verificationStatus: true,
          businessName: true,
          category: true,
          createdAt: true,
          user: {
            select: {
              accountId: true,
              firstName: true,
              lastName: true,
              email: true,
              phone: true,
              roles: true,
            },
          },
          documents: documentSelect,
        },
        orderBy: { createdAt: "asc" },
        take: 200,
      }),
    ]);
    const withDocSensitivity = <T extends { type: string }>(
      kind: "driver" | "merchant",
      docs: T[],
    ) =>
      docs.map((doc) => ({
        ...doc,
        sensitive: isSensitiveDocument(kind, doc.type),
      }));
    return {
      queue: [
        ...drivers.map((profile) => {
          const { sector, tier } = driverSectorAndTier(
            profile.serviceTier,
            profile.vehicleType,
          );
          return {
            kind: "driver" as const,
            applicationId: profile.id,
            accountId: profile.user.accountId,
            name: `${profile.user.firstName} ${profile.user.lastName}`.trim(),
            contact: profile.user.email ?? profile.user.phone ?? null,
            sector,
            tier,
            vehicleType: profile.vehicleType,
            detail: profile.vehicleType
              ? `${profile.vehicleType}${profile.serviceTier ? ` · ${profile.serviceTier}` : ""}`
              : null,
            verificationStatus: profile.verificationStatus,
            isVerified: profile.isVerified,
            submittedAt: profile.createdAt.toISOString(),
            documents: withDocSensitivity("driver", profile.documents),
          };
        }),
        ...merchants.map((profile) => ({
          kind: "merchant" as const,
          applicationId: profile.id,
          accountId: profile.user.accountId,
          name: profile.businessName,
          contact: profile.user.email ?? profile.user.phone ?? null,
          sector: MERCHANT_SECTOR_LABELS[profile.category] ?? profile.category,
          tier: profile.category,
          category: profile.category,
          detail: profile.category ?? null,
          verificationStatus: profile.verificationStatus,
          isVerified: profile.isVerified,
          submittedAt: profile.createdAt.toISOString(),
          documents: withDocSensitivity("merchant", profile.documents),
        })),
      ]
        .filter(
          (item) =>
            !query.sector ||
            item.sector === query.sector ||
            item.tier === query.sector ||
            ("category" in item && item.category === query.sector),
        )
        .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt)),
    };
  });

  app.post("/verification/reject", async (request) => {
    const reviewer = await requireAdmin(request);
    const input = manualRejectionSchema.parse(request.body);
    if (
      input.verifiedByWorkerId !== reviewer.id &&
      input.verifiedByWorkerId !== reviewer.accountId
    ) {
      throw new ApiError(
        403,
        "REVIEWER_ID_MISMATCH",
        "The reviewer ID must match the authenticated administrator."
      );
    }
    const target = await findPartnerTarget(input.accountId);
    if (!target || (!target.driverProfile && !target.merchantProfile)) {
      throw new ApiError(
        404,
        "PARTNER_ACCOUNT_NOT_FOUND",
        "No driver or merchant account was found for this Account ID."
      );
    }
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: target.id },
        data: {
          verificationStatus: VerificationStatus.REJECTED,
          verificationReason: input.reason,
        },
      });
      if (target.driverProfile) {
        await tx.driverProfile.update({
          where: { id: target.driverProfile.id },
          data: {
            isVerified: false,
            verificationStatus: VerificationStatus.REJECTED,
            verificationReason: input.reason,
          },
        });
      }
      if (target.merchantProfile) {
        await tx.merchantProfile.update({
          where: { id: target.merchantProfile.id },
          data: {
            isVerified: false,
            verificationStatus: VerificationStatus.REJECTED,
            verificationReason: input.reason,
          },
        });
      }
      await tx.verificationAudit.create({
        data: {
          subjectUserId: target.id,
          reviewerUserId: reviewer.id,
          method: "IN_OFFICE_REJECTED",
        },
      });
    });
    return {
      accountId: target.accountId,
      verificationStatus: VerificationStatus.REJECTED,
      isVerified: false,
      reason: input.reason,
    };
  });

  app.get("/finance/summary", async (request) => {
    await requireRole(request, FINANCE_STAFF_ROLES);
    const [wallets, recentEntries, pendingDebts] = await Promise.all([
      prisma.driverWallet.aggregate({
        _sum: { escrowBalanceAmd: true, cashDebtAmd: true },
        _count: { _all: true },
      }),
      prisma.orderLedgerEntry.findMany({
        select: {
          id: true,
          party: true,
          entryType: true,
          grossAmd: true,
          commissionAmd: true,
          payoutAmd: true,
          createdAt: true,
          order: { select: { id: true, type: true, status: true, fareAmd: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.driverProfile.aggregate({
        where: { cashDebtAmd: { gt: 0 } },
        _sum: { cashDebtAmd: true },
        _count: { _all: true },
      }),
    ]);
    return {
      escrowBalanceAmd: wallets._sum.escrowBalanceAmd ?? 0,
      cashDebtOutstandingAmd: wallets._sum.cashDebtAmd ?? 0,
      walletsTracked: wallets._count._all,
      driversWithDebt: pendingDebts._count._all,
      driverDebtTotalAmd: pendingDebts._sum.cashDebtAmd ?? 0,
      recentLedger: recentEntries.map((entry) => ({
        id: entry.id,
        party: entry.party,
        type: entry.entryType,
        grossAmd: entry.grossAmd,
        commissionAmd: entry.commissionAmd,
        payoutAmd: entry.payoutAmd,
        createdAt: entry.createdAt.toISOString(),
        order: entry.order,
      })),
    };
  });
}
