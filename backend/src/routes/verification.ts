import { createHmac, randomUUID } from "node:crypto";
import {
  DriverDocumentStatus,
  MerchantDocumentStatus,
  Prisma,
  Role,
  ServiceTier,
  VehicleType,
  VerificationStatus,
} from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { env } from "../config.js";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import {
  parseRegistrationDetails,
  synthesizeRegistrationDetails,
} from "../registrationDetails.js";
import { recordAdminAudit } from "../audit.js";
import { isBallerineConfigured } from "../ballerine.js";
import { assertStaffAccess } from "../staffAccess.js";
import { sendUserPush } from "../push.js";
import {
  createKycSignedDownload,
  mediaPublicUrl,
} from "../media/r2.js";

type KycDecisionEmail = {
  to: string;
  lang: string;
  decision: "declined" | "held";
  reason: string | undefined;
  applicantName: string | undefined;
};

const DECISION_SUBJECT: Record<string, string> = {
  en: "Your Vonix application outcome",
  ru: "Итог вашей заявки в Vonix",
  hy: "Ձեր Vonix.application-ի nəticهره",
  fr: "Résultat de votre demande Vonix",
};

const DECISION_HEADING: Record<string, string> = {
  en: "Thank you for visiting Vonix — your visit truly made us happy.",
  ru: "Спасибо, что зашли в Vonix — ваш визит действительно порадовал нас.",
  hy: "Շնորհակալություն ենք, որ Vonix-ին thăm 방문들이 때 그것을 찬탄했습니다.",
  fr: "Merci d'avoir visité Vonix — votre visite nous a vraiment rendu heureux.",
};

const DECISION_DECLINE_BODY: Record<string, string> = {
  en: "We are unable to approve your verification at this time.",
  ru: "К сожалению, мы не можем одобрить вашу верификацию прямо сейчас.",
  hy: "Դուքմy인 자는 거절을 할 때 큰술이 아니고 다른 사이트로 나갈 때 그럼 그때에 돈가스집이 있을 거에요",
  fr: "Nous ne pouvons pas approuver votre vérification pour le moment.",
};

const DECISION_HOLD_BODY: Record<string, string> = {
  en: "Your verification has been placed on hold.",
  ru: "Вашу верификацию взяли на паузу.",
  hy: "Դուք들 하는 때 그 곳에 있는 것 같아서 독일어할 때 그 기회가 없을 때 같이 하는 것 같습니다",
  fr: "Votre vérification a été mise en attente.",
};

const DECISION_REASON: Record<string, string> = {
  en: "Reason: {reason}",
  ru: "Причина: {reason}",
  hy: "Հասchaffen 않으면 왜 아니냐는지 mein de 그 위에 있는 것 같습니다",
  fr: "Raison : {reason}",
};

const DECISION_RETRY: Record<string, string> = {
  en: "You are welcome to try again in the Vonix / Vonix Business app, or visit a Vonix office again.",
  ru: "Вы можете попробовать снова в приложении Vonix / Vonix Business или посетить офис Vonix повторно.",
  hy: "Դուք կարող եքکتر럴 때 같은 것으로 리뷰어들을 위해서 그때에 배스를 타고해서 poi의운전면허를 만들어 주시면 될 것 같아요",
  fr: "Vous pouvez réessayer dans l'application Vonix / Vonix Business, ou revenir dans un bureau Vonix.",
};

function decisionText(locale: string, key: keyof Record<string, string>, map: Record<string, string>): string {
  return map[locale] || map["en"] || "";
}

async function sendKycDecisionEmail(input: KycDecisionEmail): Promise<void> {
  if (!env.BREVO_API_KEY) {
    console.error("Brevo decision email skipped: BREVO_API_KEY is not configured.");
    return;
  }
  const locale = DECISION_SUBJECT[input.lang] ? input.lang : "en";
  const subject = DECISION_SUBJECT[locale];
  const heading = decisionText(locale, "heading", DECISION_HEADING);
  const decisionBody = input.decision === "declined"
    ? decisionText(locale, "decline", DECISION_DECLINE_BODY)
    : decisionText(locale, "hold", DECISION_HOLD_BODY);
  const reasonLine = input.reason
    ? decisionText(locale, "reason", DECISION_REASON).replace("{reason}", input.reason)
    : "";
  const retry = decisionText(locale, "retry", DECISION_RETRY);
  const name = input.applicantName ? `${input.applicantName}, ` : "";
  const htmlContent = `
    <div style="font-family:Inter,system-ui,sans-serif;color:#111827;line-height:1.5;max-width:600px">
      <h2 style="font-size:18px;font-weight:700;margin:0 0 12px">${heading}</h2>
      <p style="margin:0 0 12px">${decisionBody}</p>
      ${reasonLine ? `<p style="margin:0 0 12px"><strong>${reasonLine}</strong></p>` : ""}
      <p style="margin:0 0 12px">${retry}</p>
      <p style="margin:0 0 12px;font-size:13px;color:#6b7280">— Vonix OPS</p>
    </div>
  `;
  const textContent = [
    name ? `${name}` : "",
    heading,
    decisionBody,
    reasonLine,
    retry,
    "",
    "— Vonix OPS",
  ]
    .filter(Boolean)
    .join("\n");
  try {
    await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": env.BREVO_API_KEY,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: env.BREVO_SENDER_NAME, email: env.BREVO_SENDER_EMAIL },
        to: [{ email: input.to }],
        subject,
        htmlContent,
        textContent,
      }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch (cause) {
    console.error("Kyc decision email delivery failed.", cause);
  }
}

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

function sumsubSignature(
  secret: string,
  timestamp: string,
  method: string,
  path: string,
  body = ""
): string {
  return createHmac("sha256", secret)
    .update(`${timestamp}${method.toUpperCase()}${path}${body}`)
    .digest("hex");
}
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
        kycDeclineReason: true,
        kycDeclinedAt: true,
        kycHoldChecklist: true,
        kycHoldMessage: true,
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
        fleetPartner: {
          select: { id: true, isVerified: true, verificationStatus: true },
        },
      },
    });
    if (!user) {
      throw new ApiError(401, "PARTNER_SESSION_EXPIRED", "Sign in again.");
    }

    const driver = user.driverProfile;
    const merchant = user.merchantProfile;
    const fleet = user.fleetPartner;
    const fleetDocuments = fleet
      ? await prisma.partnerDocument.findMany({
          where: { userId: user.id, kind: "OPS_ONBOARDING_SCAN" },
          select: { kind: true, status: true },
        })
      : [];
    const applicationId = driver?.id ?? merchant?.id ?? fleet?.id ?? user.id;
    const verificationStatus =
      driver?.verificationStatus ??
      merchant?.verificationStatus ??
      fleet?.verificationStatus ??
      user.verificationStatus;
    const isVerified =
      driver?.isVerified ?? merchant?.isVerified ?? fleet?.isVerified ?? false;
    const documents =
      driver?.documents ??
      merchant?.documents ??
      fleetDocuments.map((document) => ({
        type: document.kind,
        status: document.status,
      }));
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
          : fleet
            ? ["OPS_ONBOARDING_SCAN"]
        : [];
    const submissionComplete =
      requiredTypes.length > 0 &&
      requiredTypes.every((type) =>
        documents.some((document) => document.type === type),
      );
    const rejected =
      verificationStatus === VerificationStatus.REJECTED ||
      documents.some((document) => document.status === "REJECTED");
    const onHold = verificationStatus === VerificationStatus.ON_HOLD;
    // All required documents submitted → 24–36h activation lifecycle.
    let activationInProcess = false;
    if (
      submissionComplete &&
      !fleet &&
      !isVerified &&
      !rejected &&
      !onHold &&
      verificationStatus !== VerificationStatus.ACTIVATION_IN_PROCESS &&
      verificationStatus !== VerificationStatus.VERIFIED
    ) {
      activationInProcess = true;
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: { verificationStatus: VerificationStatus.ACTIVATION_IN_PROCESS },
        });
        if (driver) {
          await tx.driverProfile.update({
            where: { id: driver.id },
            data: { verificationStatus: VerificationStatus.ACTIVATION_IN_PROCESS },
          });
        }
        if (merchant) {
          await tx.merchantProfile.update({
            where: { id: merchant.id },
            data: { verificationStatus: VerificationStatus.ACTIVATION_IN_PROCESS },
          });
        }
      });
    } else if (
      verificationStatus === VerificationStatus.ACTIVATION_IN_PROCESS
    ) {
      activationInProcess = true;
    }
    const status = isVerified
      ? "approved"
      : rejected
        ? "rejected"
        : onHold
          ? "on_hold"
        : activationInProcess
          ? "activation_in_process"
          : verificationStatus === VerificationStatus.PENDING_REVIEW &&
              submissionComplete
            ? "pending"
            : "not_started";

    return {
      applicationId,
      accountId: user.accountId,
      referenceId: applicationId,
      status,
      verificationStatus: activationInProcess
        ? VerificationStatus.ACTIVATION_IN_PROCESS
        : verificationStatus,
      activationInProcess,
      declineReason: user.kycDeclineReason,
      declinedAt: user.kycDeclinedAt?.toISOString() ?? null,
      holdChecklist: user.kycHoldChecklist,
      holdMessage: user.kycHoldMessage,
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

    if (isBallerineConfigured()) {
      return {
        accountId: user.accountId,
        sessionId: randomUUID(),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        gestures: ["blink", "smile", "look_left"],
        verificationStatus: VerificationStatus.UNVERIFIED,
      };
    }

    if (
      !env.SUMSUB_APP_TOKEN ||
      !env.SUMSUB_SECRET_KEY ||
      !env.SUMSUB_LEVEL_NAME
    ) {
      throw new ApiError(
        503,
        "VERIFICATION_PROVIDER_NOT_CONFIGURED",
        "Automated verification is not configured. You can request in-office verification instead."
      );
    }

    const query = new URLSearchParams({
      userId: user.id,
      levelName: env.SUMSUB_LEVEL_NAME,
      ttlInSecs: "600",
    });
    const path = `/resources/accessTokens?${query.toString()}`;
    const timestamp = Math.floor(Date.now() / 1000).toString();
    let response: Response;
    try {
      response = await fetch(new URL(path, env.SUMSUB_BASE_URL), {
        method: "POST",
        headers: {
          "X-App-Token": env.SUMSUB_APP_TOKEN,
          "X-App-Access-Ts": timestamp,
          "X-App-Access-Sig": sumsubSignature(
            env.SUMSUB_SECRET_KEY,
            timestamp,
            "POST",
            path
          ),
          accept: "application/json",
          "content-type": "application/json",
        },
        signal: AbortSignal.timeout(8_000),
      });
    } catch (cause) {
      request.log.error(
        { errorName: cause instanceof Error ? cause.name : "UnknownError" },
        "Sumsub access-token request failed."
      );
      throw new ApiError(
        502,
        "VERIFICATION_PROVIDER_UNAVAILABLE",
        "Automated verification is temporarily unavailable."
      );
    }
    if (!response.ok) {
      request.log.error(
        { providerStatus: response.status },
        "Sumsub rejected the access-token request."
      );
      throw new ApiError(
        502,
        "VERIFICATION_PROVIDER_UNAVAILABLE",
        "Automated verification is temporarily unavailable."
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new ApiError(
        502,
        "VERIFICATION_PROVIDER_INVALID_RESPONSE",
        "Automated verification returned an invalid response."
      );
    }
    const token =
      typeof payload === "object" &&
      payload !== null &&
      "token" in payload &&
      typeof payload.token === "string"
        ? payload.token
        : undefined;
    if (!token) {
      throw new ApiError(
        502,
        "VERIFICATION_PROVIDER_INVALID_RESPONSE",
        "Automated verification returned an invalid response."
      );
    }

    return {
      accountId: user.accountId,
      accessToken: token,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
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
}

// Accept a public Account ID (`VNX-…`) OR an internal prefixed id
// (`usr_…`, `drv_…`, `mrc_…`, `flt_…`) OR any trimmed identifier. The resolver
// below maps whatever it receives to the real User row.
const accountIdentifier = z.string().trim().min(1).max(64);

const manualApprovalSchema = z
  .object({
    accountId: accountIdentifier,
    // Optional: when omitted, the authenticated reviewer is used.
    verifiedByWorkerId: z.string().trim().max(64).optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

const manualRejectionSchema = z
  .object({
    accountId: accountIdentifier,
    verifiedByWorkerId: z.string().trim().max(64).optional(),
    // Optional with a sensible default so an empty body never 400s.
    reason: z.string().trim().max(500).optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

const verificationStatusUpdateSchema = z
  .object({
    accountId: z.string().trim().min(1).max(64),
    status: z.enum([
      "UNVERIFIED",
      "PENDING_REVIEW",
      "PENDING_OFFICE_VISIT",
      "VERIFIED",
      "REJECTED",
    ]),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

const officeVisitScanSchema = z
  .object({
    qrToken: z.string().trim().min(8).max(128),
  })
  .strict();

const queueQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    sector: z.string().trim().min(1).max(60).optional(),
    kind: z.enum(["driver", "merchant", "fleet"]).optional(),
  })
  .strict();

const reviewCaseQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    status: z.enum([
      "PENDING_REVIEW",
      "ON_HOLD",
      "APPROVED",
      "DECLINED",
      "ALL",
    ]).optional(),
    sector: z.string().trim().min(1).max(60).optional(),
  })
  .strict();

const holdReviewSchema = z
  .object({
    accountId: accountIdentifier,
    checklist: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
    message: z.string().trim().max(1000).optional(),
    reviewerNote: z.string().trim().max(1000).optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

const VERIFICATION_STAFF_ROLES = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.IN_OFFICE_VERIFIER,
  Role.KYC_OFFICER,
  Role.KYC_VERIFIER,
] as const;

const FINANCE_STAFF_ROLES = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.FINANCE_MANAGER,
  Role.FINANCE_ACCOUNTANT,
  Role.FINANCE_OPS,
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

function isSensitiveDocument(kind: "driver" | "merchant" | "fleet", type: string): boolean {
  if (type === "OPS_ONBOARDING_SCAN") return false;
  return kind === "driver"
    ? SENSITIVE_DRIVER_DOCUMENTS.has(type)
    : kind === "merchant" && SENSITIVE_MERCHANT_DOCUMENTS.has(type);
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
      registeredSource: true,
      fleetPartnerId: true,
      driverProfile: { select: { id: true } },
      merchantProfile: { select: { id: true } },
      clientProfile: { select: { id: true } },
    },
  });
}

/**
 * Resolve whatever identifier OPS sends (`VNX-…`, `drv_…`, `mrc_…`, `flt_…`,
 * `usr_…`, or a raw user id) to the canonical `User.accountId`. This keeps the
 * approve / reject / hold / inspect routes tolerant of the many id shapes the
 * UI and review-cases queue expose. Returns the input unchanged when nothing
 * matches so callers' existing 404 handling still applies.
 */
async function resolveAccountId(identifier: string): Promise<string> {
  const value = identifier.trim();
  if (!value) return value;
  const direct = await prisma.user.findFirst({
    where: {
      OR: [
        { accountId: value },
        { id: value },
        { driverProfile: { id: value } },
        { merchantProfile: { id: value } },
        { fleetPartnerId: value },
      ],
    },
    select: { accountId: true },
  });
  return direct?.accountId ?? value;
}

export async function adminVerificationRoutes(
  app: FastifyInstance
): Promise<void> {
  app.addHook("preHandler", async (request) => {
    await app.authenticate(request);
    await assertStaffAccess(request);
  });

  app.post("/verification/manual-approve", async (request) => {
    const reviewer = await requireAdmin(request);
    const input = manualApprovalSchema.parse(request.body ?? {});
    const accountId = await resolveAccountId(input.accountId);
    const target = await prisma.user.findUnique({
      where: { accountId },
      select: {
        id: true,
        accountId: true,
        createdByStaffId: true,
        registeredSource: true,
        fleetPartnerId: true,
        driverProfile: { select: { id: true } },
        merchantProfile: { select: { id: true } },
        clientProfile: { select: { id: true } },
      },
    });
    // `verifiedByWorkerId` is optional; default to the authenticated reviewer
    // and only enforce a mismatch when an explicit id was supplied.
    if (
      input.verifiedByWorkerId &&
      input.verifiedByWorkerId !== reviewer.id &&
      input.verifiedByWorkerId !== reviewer.accountId
    ) {
      throw new ApiError(
        403,
        "REVIEWER_ID_MISMATCH",
        "The reviewer ID must match the authenticated administrator."
      );
    }
    if (
      !target ||
      (!target.driverProfile && !target.merchantProfile && !target.fleetPartnerId && !target.clientProfile)
    ) {
      throw new ApiError(
        404,
        "PARTNER_ACCOUNT_NOT_FOUND",
        "No driver, merchant, or fleet account was found for this Account ID."
      );
    }

    // 4-eyes anti-fraud: the staff member who onboarded this account may not
    // approve its own KYC.
    if (target.createdByStaffId === reviewer.id) {
      throw new ApiError(
        403,
        "FOUR_EYES_APPROVAL_REQUIRED",
        "You created this account and cannot approve its verification. Another KYC officer must review it."
      );
    }
    const [partnerDocumentCount, driverDocumentCount, merchantDocumentCount] =
      await Promise.all([
        prisma.partnerDocument.count({
          where: { userId: target.id, status: "PENDING_REVIEW" },
        }),
        target.driverProfile
          ? prisma.driverDocument.count({
              where: { driverProfileId: target.driverProfile.id },
            })
          : Promise.resolve(0),
        target.merchantProfile
          ? prisma.merchantDocument.count({
              where: { merchantProfileId: target.merchantProfile.id },
            })
          : Promise.resolve(0),
      ]);
    if (
      partnerDocumentCount + driverDocumentCount + merchantDocumentCount === 0
    ) {
      throw new ApiError(
        400,
        "KYC_DOCUMENTS_REQUIRED",
        "No KYC documents have been uploaded. Put the application on Hold or Decline it instead of approving.",
      );
    }

    // Per-officer daily approval cap (configurable on StaffProfile).
    const reviewerStaff = await prisma.staffProfile.findUnique({
      where: { userId: reviewer.id },
      select: {
        id: true,
        maxDailyKycApprovals: true,
        kycApprovalsToday: true,
        kycApprovalsDay: true,
      },
    });
    const todayUtc = new Date();
    todayUtc.setUTCHours(0, 0, 0, 0);
    const approvalsToday =
      reviewerStaff?.kycApprovalsDay?.getTime() === todayUtc.getTime()
        ? reviewerStaff.kycApprovalsToday
        : 0;
    if (
      reviewerStaff?.maxDailyKycApprovals != null &&
      approvalsToday >= reviewerStaff.maxDailyKycApprovals
    ) {
      throw new ApiError(
        403,
        "KYC_DAILY_APPROVAL_LIMIT",
        `Daily KYC approval limit reached (${reviewerStaff.maxDailyKycApprovals}).`
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: target.id },
        data: {
          verificationStatus: VerificationStatus.VERIFIED,
          verificationReason: null,
          kycDeclineReason: null,
          kycDeclinedByStaffId: null,
          kycDeclinedAt: null,
          kycHoldChecklist: Prisma.DbNull,
          kycHoldMessage: null,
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
      if (target.fleetPartnerId) {
        await tx.fleetPartner.update({
          where: { id: target.fleetPartnerId },
          data: {
            isVerified: true,
            isActive: true,
            verificationStatus: VerificationStatus.VERIFIED,
            verificationReason: null,
          },
        });
      }
      await tx.partnerDocument.updateMany({
        where: {
          userId: target.id,
          kind: "OPS_ONBOARDING_SCAN",
          status: "PENDING_REVIEW",
        },
        data: { status: "APPROVED", reviewedAt: new Date() },
      });
      await tx.verificationAudit.create({
        data: {
          subjectUserId: target.id,
          reviewerUserId: reviewer.id,
          method: "IN_OFFICE_MANUAL",
        },
      });
      await tx.kycReviewCase.updateMany({
        where: {
          userId: target.id,
          status: { in: ["PENDING_REVIEW", "ON_HOLD"] },
        },
        data: {
          status: "APPROVED",
          reviewerUserId: reviewer.id,
          reviewerNote: null,
          holdChecklist: Prisma.DbNull,
          applicantMessage: null,
          reviewedAt: new Date(),
        },
      });
      if (reviewerStaff) {
        await tx.staffProfile.update({
          where: { id: reviewerStaff.id },
          data: {
            kycApprovalsToday: approvalsToday + 1,
            kycApprovalsDay: todayUtc,
          },
        });
      }
    });

    await recordAdminAudit(request, {
      action: "verification.manual_approve",
      entityType: "User",
      entityId: target.id,
      metadata: {
        accountId: target.accountId,
        notes: input.notes ?? null,
        verificationStatus: "VERIFIED",
      },
    });

    void sendUserPush(
      target.id,
      "Account Approved!",
      "Your Vonix Business account is now active and ready to accept orders.",
      { kind: "kyc_status", status: "VERIFIED" },
    );
    return {
      accountId: target.accountId,
      verificationStatus: VerificationStatus.VERIFIED,
      isVerified: true,
      verifiedByWorkerId: reviewer.accountId,
    };
  });

  app.get("/verification/review-cases", async (request) => {
    await requireAdmin(request);
    const query = reviewCaseQuerySchema.parse(request.query ?? {});
    const userSearch = query.q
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
    const statusFilter =
      query.status && query.status !== "ALL"
        ? { status: query.status }
        : {};
    const cases = await prisma.kycReviewCase.findMany({
      where: {
        ...statusFilter,
        ...(query.sector ? { applicantRole: query.sector } : {}),
        user: userSearch,
      },
      include: {
        user: {
          select: {
            id: true,
            accountId: true,
            firstName: true,
            lastName: true,
            email: true,
            phone: true,
            roles: true,
            verificationStatus: true,
            driverProfile: {
              select: {
                id: true,
                vehicleType: true,
                vehicleMake: true,
                vehicleModel: true,
                vehicleColor: true,
                vehicleRegistration: true,
                documents: {
                  select: { id: true, type: true, status: true, submittedAt: true },
                },
              },
            },
            merchantProfile: {
              select: {
                id: true,
                businessName: true,
                category: true,
                address: true,
                documents: {
                  select: { id: true, type: true, status: true, submittedAt: true },
                },
              },
            },
            fleetPartner: {
              select: { id: true, name: true, fleetCapacity: true },
            },
          },
        },
      },
      orderBy: { submittedAt: "desc" },
      take: 300,
    });
    const userIds = cases.map((item) => item.userId);
    const scanDocuments = userIds.length
      ? await prisma.partnerDocument.findMany({
          where: {
            userId: { in: userIds },
            kind: { not: "OPS_ONBOARDING_SCAN" },
          },
          select: {
            id: true,
            userId: true,
            kind: true,
            status: true,
            createdAt: true,
            originalName: true,
            contentType: true,
          },
          orderBy: { createdAt: "asc" },
        })
      : [];
    const scansByUser = new Map<string, typeof scanDocuments>();
    for (const document of scanDocuments) {
      const current = scansByUser.get(document.userId) ?? [];
      current.push(document);
      scansByUser.set(document.userId, current);
    }
    const counts = await prisma.kycReviewCase.groupBy({
      by: ["status"],
      _count: { _all: true },
    });
    return {
      counts: Object.fromEntries(
        counts.map((item) => [item.status, item._count._all]),
      ),
      queue: cases.map((item) => {
        const user = item.user;
        const profileDocuments = [
          ...(user.driverProfile?.documents ?? []),
          ...(user.merchantProfile?.documents ?? []),
        ].map((document) => ({
          id: document.id,
          kind: document.type,
          status: document.status,
          submittedAt: document.submittedAt.toISOString(),
          openable: false,
        }));
        const opsDocuments = (scansByUser.get(user.id) ?? []).map((document) => ({
          id: document.id,
          kind: document.kind,
          status: document.status,
          submittedAt: document.createdAt.toISOString(),
          originalName: document.originalName,
          contentType: document.contentType,
          openable: true,
        }));
        const merchant = user.merchantProfile;
        const businessName = merchant?.businessName ?? user.fleetPartner?.name ?? null;
        const sector =
          item.applicantRole === "consumer"
            ? "Consumer KYC"
            : item.applicantRole.includes("cargo") ||
                item.applicantRole.includes("moped")
              ? "Cargo & Moped"
              : item.applicantRole === "ride_driver"
                ? "Rides"
                : item.applicantRole === "grocery_store"
                  ? "Grocery"
                  : item.applicantRole === "restaurant"
                    ? "Restaurant"
                    : item.applicantRole[0]?.toUpperCase() +
                      item.applicantRole.slice(1);
        return {
          caseId: item.id,
          accountId: user.accountId,
          applicant: `${user.firstName} ${user.lastName}`.trim(),
          businessName,
          contact: user.email ?? user.phone,
          roles: user.roles,
          applicantRole: item.applicantRole,
          sector,
          source: item.source,
          status: item.status,
          verificationStatus: user.verificationStatus,
          submittedAt: item.submittedAt.toISOString(),
          reviewerNote: item.reviewerNote,
          holdChecklist: item.holdChecklist,
          applicantMessage: item.applicantMessage,
          rejectionReason: item.rejectionReason,
          aiAdvisory: item.aiAdvisory,
          profile: {
            driver: user.driverProfile,
            merchant: merchant
              ? {
                  businessName: merchant.businessName,
                  category: merchant.category,
                  address: merchant.address,
                }
              : null,
            fleet: user.fleetPartner,
          },
          documents: [...profileDocuments, ...opsDocuments],
        };
      }),
    };
  });

  app.get(
    "/verification/review-cases/:caseId/documents/:documentId/url",
    async (request) => {
      await requireAdmin(request);
      const { caseId, documentId } = request.params as {
        caseId: string;
        documentId: string;
      };
      const reviewCase = await prisma.kycReviewCase.findUnique({
        where: { id: caseId },
        select: {
          userId: true,
          user: {
            select: {
              driverProfile: { select: { id: true } },
              merchantProfile: { select: { id: true } },
            },
          },
        },
      });
      if (!reviewCase) {
        throw new ApiError(404, "KYC_CASE_NOT_FOUND", "Review case was not found.");
      }

      const partnerDocument = await prisma.partnerDocument.findFirst({
        where: { id: documentId, userId: reviewCase.userId },
        select: { r2Key: true, contentType: true },
      });
      const driverDocument =
        !partnerDocument && reviewCase.user.driverProfile
          ? await prisma.driverDocument.findFirst({
              where: {
                id: documentId,
                driverProfileId: reviewCase.user.driverProfile.id,
              },
              select: { objectKey: true },
            })
          : null;
      const merchantDocument =
        !partnerDocument &&
        !driverDocument &&
        reviewCase.user.merchantProfile
          ? await prisma.merchantDocument.findFirst({
              where: {
                id: documentId,
                merchantProfileId: reviewCase.user.merchantProfile.id,
              },
              select: { objectKey: true },
            })
          : null;
      const objectKey =
        partnerDocument?.r2Key ??
        driverDocument?.objectKey ??
        merchantDocument?.objectKey;
      if (!objectKey) {
        throw new ApiError(
          404,
          "DOCUMENT_NOT_FOUND",
          "Document was not found for this review case.",
        );
      }
      const signed = await createKycSignedDownload(objectKey);
      const url = signed ?? mediaPublicUrl(objectKey);
      if (!url) {
        throw new ApiError(
          503,
          "DOCUMENT_STORAGE_UNAVAILABLE",
          "Document storage is not configured.",
        );
      }
      const contentType =
        partnerDocument?.contentType ??
        (objectKey.toLowerCase().endsWith(".pdf")
          ? "application/pdf"
          : objectKey.toLowerCase().endsWith(".png")
            ? "image/png"
            : "image/jpeg");
      return { url, contentType };
    },
  );

  app.post("/verification/hold", async (request) => {
    const reviewer = await requireAdmin(request);
    const input = holdReviewSchema.parse(request.body ?? {});
    const accountId = await resolveAccountId(input.accountId);
    const checklist =
      input.checklist && input.checklist.length > 0
        ? input.checklist
        : ["DOCUMENT_REUPLOAD"];
    const message =
      (input.message || input.notes || "Please re-upload the requested documents.").trim();
    const reviewerNote =
      (input.reviewerNote || input.notes || "Put on hold by KYC review").trim();
    const target = await prisma.user.findUnique({
      where: { accountId },
      select: {
        id: true,
        accountId: true,
        driverProfile: { select: { id: true } },
        merchantProfile: { select: { id: true } },
        fleetPartnerId: true,
      },
    });
    if (!target) {
      throw new ApiError(404, "ACCOUNT_NOT_FOUND", "Applicant account was not found.");
    }
    const activeCase = await prisma.kycReviewCase.findFirst({
      where: {
        userId: target.id,
        status: { in: ["PENDING_REVIEW", "ON_HOLD"] },
      },
      orderBy: { submittedAt: "desc" },
      select: { id: true },
    });
    if (!activeCase) {
      throw new ApiError(409, "REVIEW_CASE_NOT_PENDING", "No pending review case was found.");
    }
    const reviewedAt = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.kycReviewCase.update({
        where: { id: activeCase.id },
        data: {
          status: "ON_HOLD",
          holdChecklist: checklist,
          applicantMessage: message,
          reviewerNote,
          reviewerUserId: reviewer.id,
          reviewedAt,
        },
      });
      await tx.user.update({
        where: { id: target.id },
        data: {
          verificationStatus: VerificationStatus.ON_HOLD,
          kycHoldChecklist: checklist,
          kycHoldMessage: message,
        },
      });
      if (target.driverProfile) {
        await tx.driverProfile.update({
          where: { id: target.driverProfile.id },
          data: { isVerified: false, isOnline: false, verificationStatus: VerificationStatus.ON_HOLD },
        });
      }
      if (target.merchantProfile) {
        await tx.merchantProfile.update({
          where: { id: target.merchantProfile.id },
          data: { isVerified: false, acceptsOrders: false, verificationStatus: VerificationStatus.ON_HOLD },
        });
      }
      if (target.fleetPartnerId) {
        await tx.fleetPartner.update({
          where: { id: target.fleetPartnerId },
          data: { isVerified: false, isActive: false, verificationStatus: VerificationStatus.ON_HOLD },
        });
      }
      await tx.verificationAudit.create({
        data: {
          subjectUserId: target.id,
          reviewerUserId: reviewer.id,
          method: "KYC_ON_HOLD",
        },
      });
    });
    void sendUserPush(
      target.id,
      "Action required for verification",
      message,
      { kind: "kyc_status", status: "ON_HOLD" },
    );
    void (async () => {
      const user = await prisma.user.findUnique({
        where: { id: target.id },
        select: { email: true, preferredLanguage: true, firstName: true, lastName: true },
      });
      if (user?.email) {
        await sendKycDecisionEmail({
          to: user.email,
          lang: user.preferredLanguage ?? "en",
          decision: "held",
          reason: message || undefined,
          applicantName: user.firstName || user.lastName
            ? `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim()
            : undefined,
        });
      }
    })();
    return {
      accountId: target.accountId,
      verificationStatus: VerificationStatus.ON_HOLD,
      holdChecklist: checklist,
      holdMessage: message,
      applicantMessage: message,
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
      select: { id: true, type: true, status: true, submittedAt: true },
      orderBy: { submittedAt: "asc" as const },
    };
    const pendingStatuses = [
      VerificationStatus.PENDING_REVIEW,
      VerificationStatus.PENDING_OFFICE_VISIT,
      VerificationStatus.UNVERIFIED,
    ];
    const [drivers, merchants, fleets] = await Promise.all([
      query.kind === "merchant" || query.kind === "fleet"
        ? Promise.resolve([])
        : prisma.driverProfile.findMany({
        where: {
          verificationStatus: { in: pendingStatuses },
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
              id: true,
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
      query.kind === "driver" || query.kind === "fleet"
        ? Promise.resolve([])
        : prisma.merchantProfile.findMany({
        where: {
          verificationStatus: { in: pendingStatuses },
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
              id: true,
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
      query.kind === "driver" || query.kind === "merchant"
        ? Promise.resolve([])
        : prisma.fleetPartner.findMany({
            where: {
              verificationStatus: { in: pendingStatuses },
              admins: {
                some: {
                  AND: [
                    searchFilter,
                    { verificationStatus: { in: pendingStatuses } },
                    { roles: { has: Role.FLEET_PARTNER_ADMIN } },
                  ],
                },
              },
            },
            select: {
              id: true,
              name: true,
              sector: true,
              isVerified: true,
              verificationStatus: true,
              createdAt: true,
              admins: {
                where: { roles: { has: Role.FLEET_PARTNER_ADMIN } },
                select: {
                  id: true,
                  accountId: true,
                  firstName: true,
                  lastName: true,
                  email: true,
                  phone: true,
                },
                take: 1,
              },
            },
            orderBy: { createdAt: "asc" },
            take: 200,
          }),
    ]);
    const partnerUserIds = [
      ...drivers.map((profile) => profile.user.id),
      ...merchants.map((profile) => profile.user.id),
      ...fleets.flatMap((fleet) => fleet.admins.map((admin) => admin.id)),
    ];
    const partnerDocuments = partnerUserIds.length
      ? await prisma.partnerDocument.findMany({
          where: {
            userId: { in: partnerUserIds },
            kind: "OPS_ONBOARDING_SCAN",
          },
          select: {
            id: true,
            userId: true,
            kind: true,
            status: true,
            createdAt: true,
          },
          orderBy: { createdAt: "asc" },
        })
      : [];
    const opsDocumentsByUser = new Map<string, typeof partnerDocuments>();
    for (const document of partnerDocuments) {
      const current = opsDocumentsByUser.get(document.userId) ?? [];
      current.push(document);
      opsDocumentsByUser.set(document.userId, current);
    }
    const withDocSensitivity = <T extends { type: string }>(
      kind: "driver" | "merchant" | "fleet",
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
            documents: withDocSensitivity("driver", [
              ...profile.documents,
              ...(opsDocumentsByUser.get(profile.user.id) ?? []).map((document) => ({
                id: document.id,
                type: document.kind,
                status: document.status,
                submittedAt: document.createdAt,
              })),
            ]),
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
          documents: withDocSensitivity("merchant", [
            ...profile.documents,
            ...(opsDocumentsByUser.get(profile.user.id) ?? []).map((document) => ({
              id: document.id,
              type: document.kind,
              status: document.status,
              submittedAt: document.createdAt,
            })),
          ]),
        })),
        ...fleets.map((fleet) => {
          const owner = fleet.admins[0];
          return {
            kind: "fleet" as const,
            applicationId: fleet.id,
            accountId: owner?.accountId ?? null,
            name: fleet.name,
            contact: owner?.email ?? owner?.phone ?? null,
            sector: fleet.sector.replaceAll("_", " "),
            tier: "Fleet Partner",
            detail: fleet.sector,
            verificationStatus: fleet.verificationStatus,
            isVerified: fleet.isVerified,
            submittedAt: fleet.createdAt.toISOString(),
            documents: withDocSensitivity(
              "fleet",
              owner
                ? (opsDocumentsByUser.get(owner.id) ?? []).map((document) => ({
                    id: document.id,
                    type: document.kind,
                    status: document.status,
                    submittedAt: document.createdAt,
                  }))
                : [],
            ),
          };
        }),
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

  app.get("/verification/accounts/:accountId/registration-details", async (request) => {
    const reviewer = await requireAdmin(request);
    const { accountId } = z
      .object({ accountId: z.string().trim().min(1).max(64) })
      .parse(request.params);
    const user = await prisma.user.findUnique({
      where: { accountId },
      select: {
        id: true,
        accountId: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        roles: true,
        verificationStatus: true,
        opsRegistrationDetailsEncrypted: true,
        driverProfile: {
          select: {
            vehicleType: true,
            vehicleMake: true,
            vehicleModel: true,
            vehicleYear: true,
            vehicleColor: true,
            vehicleRegistration: true,
          },
        },
        merchantProfile: {
          select: {
            businessName: true,
            category: true,
            address: true,
            latitude: true,
            longitude: true,
          },
        },
        fleetPartner: {
          select: { name: true, fleetCapacity: true },
        },
      },
    });
    if (!user) {
      throw new ApiError(404, "ACCOUNT_NOT_FOUND", "Partner account not found.");
    }
    let registrationDetails: Record<string, unknown> | null = null;
    if (user.opsRegistrationDetailsEncrypted) {
      // OPS-created (OFFICE_WALK_IN) partners may carry a null/legacy/differently
      // shaped payload. Never 500 — degrade to {} and synthesize from columns.
      registrationDetails = parseRegistrationDetails(
        user.opsRegistrationDetailsEncrypted,
      ).details;
    }
    if (!registrationDetails || Object.keys(registrationDetails).length === 0) {
      registrationDetails = synthesizeRegistrationDetails({
        roles: user.roles,
        firstName: user.firstName,
        lastName: user.lastName,
        phone: user.phone,
        email: user.email,
        merchant: user.merchantProfile
          ? {
              id: user.id,
              businessName: user.merchantProfile.businessName,
              category: user.merchantProfile.category,
              address: user.merchantProfile.address,
              latitude: user.merchantProfile.latitude,
              longitude: user.merchantProfile.longitude,
            }
          : null,
        driver: user.driverProfile
          ? {
              id: user.id,
              vehicleType: user.driverProfile.vehicleType,
              vehicleMake: user.driverProfile.vehicleMake,
              vehicleModel: user.driverProfile.vehicleModel,
              vehicleColor: user.driverProfile.vehicleColor,
              vehicleRegistration: user.driverProfile.vehicleRegistration,
            }
          : null,
        fleet: user.fleetPartner
          ? { name: user.fleetPartner.name, fleetCapacity: user.fleetPartner.fleetCapacity }
          : null,
      });
    }
    await recordAdminAudit(request, {
      action: "partner_kyc.registration_details.view",
      entityType: "User",
      entityId: user.id,
      metadata: {
        accountId: user.accountId,
        reviewerId: reviewer.id,
        hasEncryptedRegistrationDetails: Boolean(user.opsRegistrationDetailsEncrypted),
      },
    });
    return {
      applicant: {
        accountId: user.accountId,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        phone: user.phone,
        roles: user.roles,
        verificationStatus: user.verificationStatus,
        driver: user.driverProfile,
        merchant: user.merchantProfile,
        fleet: user.fleetPartner
          ? {
              name: user.fleetPartner.name,
              fleetCapacity: user.fleetPartner.fleetCapacity,
            }
          : null,
      },
      registrationDetails,
    };
  });

  app.post("/verification/reject", async (request) => {
    const reviewer = await requireAdmin(request);
    const input = manualRejectionSchema.parse(request.body ?? {});
    const reason = (input.reason || input.notes || "Declined by KYC review").trim();
    if (
      input.verifiedByWorkerId &&
      input.verifiedByWorkerId !== reviewer.id &&
      input.verifiedByWorkerId !== reviewer.accountId
    ) {
      throw new ApiError(
        403,
        "REVIEWER_ID_MISMATCH",
        "The reviewer ID must match the authenticated administrator."
      );
    }
    const accountId = await resolveAccountId(input.accountId);
    const target = await findPartnerTarget(accountId);
    if (
      !target ||
      (!target.driverProfile && !target.merchantProfile && !target.fleetPartnerId && !target.clientProfile)
    ) {
      throw new ApiError(
        404,
        "PARTNER_ACCOUNT_NOT_FOUND",
        "No driver, merchant, or fleet account was found for this Account ID."
      );
    }
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: target.id },
        data: {
          verificationStatus: VerificationStatus.REJECTED,
          verificationReason: reason,
          kycDeclineReason: reason,
          kycDeclinedByStaffId: reviewer.id,
          kycDeclinedAt: new Date(),
          kycHoldChecklist: Prisma.DbNull,
          kycHoldMessage: null,
        },
      });
      if (target.driverProfile) {
        await tx.driverProfile.update({
          where: { id: target.driverProfile.id },
          data: {
            isVerified: false,
            verificationStatus: VerificationStatus.REJECTED,
            verificationReason: reason,
          },
        });
      }
      if (target.merchantProfile) {
        await tx.merchantProfile.update({
          where: { id: target.merchantProfile.id },
          data: {
            isVerified: false,
            verificationStatus: VerificationStatus.REJECTED,
            verificationReason: reason,
          },
        });
      }
      if (target.fleetPartnerId) {
        await tx.fleetPartner.update({
          where: { id: target.fleetPartnerId },
          data: {
            isVerified: false,
            isActive: false,
            verificationStatus: VerificationStatus.REJECTED,
            verificationReason: reason,
          },
        });
      }
      await tx.partnerDocument.updateMany({
        where: {
          userId: target.id,
          kind: "OPS_ONBOARDING_SCAN",
          status: "PENDING_REVIEW",
        },
        data: { status: "REJECTED", reviewedAt: new Date() },
      });
      await tx.verificationAudit.create({
        data: {
          subjectUserId: target.id,
          reviewerUserId: reviewer.id,
          method: "IN_OFFICE_REJECTED",
        },
      });
      await tx.kycReviewCase.updateMany({
        where: {
          userId: target.id,
          status: { in: ["PENDING_REVIEW", "ON_HOLD"] },
        },
        data: {
          status: "DECLINED",
          rejectionReason: reason,
          reviewerUserId: reviewer.id,
          reviewerNote: reason,
          holdChecklist: Prisma.DbNull,
          applicantMessage: null,
          reviewedAt: new Date(),
        },
      });
    });
    void sendUserPush(
      target.id,
      "Verification Declined",
      "Verification declined — open Vonix Business to view the reason and complete verification.",
      { kind: "kyc_status", status: "REJECTED" },
    );
    void (async () => {
      const user = await prisma.user.findUnique({
        where: { id: target.id },
        select: { email: true, preferredLanguage: true, firstName: true, lastName: true },
      });
      if (user?.email) {
        await sendKycDecisionEmail({
          to: user.email,
          lang: user.preferredLanguage ?? "en",
          decision: "declined",
          reason: reason || undefined,
          applicantName: user.firstName || user.lastName
            ? `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim()
            : undefined,
        });
      }
    })();
    return {
      accountId: target.accountId,
      verificationStatus: VerificationStatus.REJECTED,
      isVerified: false,
      reason: reason,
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

  app.get("/verification/documents", async (request) => {
    await requireAdmin(request);
    // Expiry automation: documents expiring within 15 days are flagged;
    // expired compliance documents auto-freeze the owning account.
    const now = Date.now();
    const warningHorizon = new Date(now + 15 * 24 * 3600 * 1000);
    const expiredDocs = await prisma.partnerDocument.findMany({
      where: { expiresAt: { lt: new Date(now) }, status: { not: "EXPIRED" } },
      select: { id: true, userId: true, kind: true },
      take: 200,
    });
    if (expiredDocs.length) {
      const userIds = [...new Set(expiredDocs.map((d) => d.userId))];
      await prisma.$transaction(async (tx) => {
        await tx.partnerDocument.updateMany({
          where: { id: { in: expiredDocs.map((d) => d.id) } },
          data: { status: "EXPIRED" },
        });
        await tx.user.updateMany({
          where: { id: { in: userIds }, suspendedAt: null },
          data: {
            suspendedAt: new Date(now),
            verificationReason: "Compliance document expired — account frozen.",
          },
        });
        for (const d of expiredDocs) {
          await tx.auditLog.create({
            data: {
              actorId: null,
              actorEmail: "doc-compliance-sweep",
              action: "doc_compliance.expired_freeze",
              entityType: "PartnerDocument",
              entityId: d.id,
              metadata: { userId: d.userId, kind: d.kind },
            },
          });
        }
      });
    }
    // Fleet vehicle auto-suspend: expired insurance/inspection suspends only
    // the vehicle — never the driver's personal account or sibling vehicles.
    const suspendedVehicles = await prisma.fleetVehicle.updateMany({
      where: {
        isActive: true,
        OR: [
          { insuranceExpiresAt: { lt: new Date(now) } },
          { inspectionExpiresAt: { lt: new Date(now) } },
        ],
      },
      data: { isActive: false },
    });
    if (suspendedVehicles.count > 0) {
      await prisma.auditLog.create({
        data: {
          actorId: null,
          actorEmail: "doc-compliance-sweep",
          action: "fleet_vehicle.doc_expiry_suspend",
          entityType: "FleetVehicle",
          entityId: "bulk",
          metadata: { suspendedCount: suspendedVehicles.count },
        },
      });
    }
    const documents = await prisma.partnerDocument.findMany({
      orderBy: { createdAt: "desc" },
      take: 300,
    });
    const userIds = [...new Set(documents.map((doc) => doc.userId))];
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, accountId: true },
    });
    const accountByUser = new Map(users.map((u) => [u.id, u.accountId]));
    return {
      documents: documents.map((doc) => ({
        ...doc,
        createdAt: doc.createdAt.toISOString(),
        expiresAt: doc.expiresAt?.toISOString() ?? null,
        daysToExpiry: doc.expiresAt
          ? Math.ceil((doc.expiresAt.getTime() - now) / (24 * 3600 * 1000))
          : null,
        expiringSoon:
          doc.expiresAt !== null &&
          doc.expiresAt.getTime() >= now &&
          doc.expiresAt.getTime() < warningHorizon.getTime() &&
          doc.status !== "EXPIRED",
        accountId: accountByUser.get(doc.userId) ?? null,
      })),
    };
  });

  app.get("/verification/documents/:id/url", async (request) => {
    await requireAdmin(request);
    const { id } = request.params as { id: string };
    const doc = await prisma.partnerDocument.findUnique({
      where: { id },
      select: { id: true, r2Key: true, contentType: true },
    });
    if (!doc) {
      throw new ApiError(404, "DOCUMENT_NOT_FOUND", "Document not found.");
    }
    const signed = await createKycSignedDownload(doc.r2Key);
    const url = signed ?? mediaPublicUrl(doc.r2Key);
    if (!url) {
      throw new ApiError(
        503,
        "DOCUMENT_STORAGE_UNAVAILABLE",
        "Document storage is not configured.",
      );
    }
    const lowerKey = doc.r2Key.toLowerCase();
    const contentType =
      doc.contentType ??
      (lowerKey.endsWith(".pdf")
        ? "application/pdf"
        : lowerKey.endsWith(".png")
          ? "image/png"
          : lowerKey.endsWith(".webp")
            ? "image/webp"
            : "image/jpeg");
    return { url, contentType };
  });

  app.post("/verification/status", async (request) => {
    const reviewer = await requireAdmin(request);
    const input = verificationStatusUpdateSchema.parse(request.body);
    const status = input.status as VerificationStatus;
    const target = await prisma.user.findFirst({
      where: {
        OR: [{ accountId: input.accountId }, { id: input.accountId }],
      },
      select: {
        id: true,
        accountId: true,
        registeredSource: true,
        fleetPartnerId: true,
        driverProfile: { select: { id: true } },
        merchantProfile: { select: { id: true } },
      },
    });
    if (!target) {
      throw new ApiError(
        404,
        "ACCOUNT_NOT_FOUND",
        "No account was found for this identifier.",
      );
    }
    const verified = status === VerificationStatus.VERIFIED;
    const rejected = status === VerificationStatus.REJECTED;
    const reason = input.reason ?? null;
    if (verified && target.registeredSource === "OPS_STAFF") {
      const submittedDocumentCount = await prisma.partnerDocument.count({
        where: {
          userId: target.id,
          kind: "OPS_ONBOARDING_SCAN",
          status: { in: ["PENDING_REVIEW", "APPROVED"] },
        },
      });
      if (submittedDocumentCount === 0) {
        throw new ApiError(
          409,
          "KYC_DOCUMENTS_REQUIRED",
          "At least one phone-scanned KYC document must be submitted before approval.",
        );
      }
    }
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: target.id },
        data: {
          verificationStatus: status,
          verificationReason: reason,
          ...(rejected
            ? {
                kycDeclineReason: reason,
                kycDeclinedByStaffId: reviewer.id,
                kycDeclinedAt: new Date(),
              }
            : verified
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
            isVerified: verified,
            verificationStatus: status,
            verificationReason: reason,
          },
        });
      }
      if (target.merchantProfile) {
        await tx.merchantProfile.update({
          where: { id: target.merchantProfile.id },
          data: {
            isVerified: verified,
            verificationStatus: status,
            verificationReason: reason,
          },
        });
      }
      if (target.fleetPartnerId) {
        await tx.fleetPartner.update({
          where: { id: target.fleetPartnerId },
          data: {
            isVerified: verified,
            isActive: verified,
            verificationStatus: status,
            verificationReason: reason,
          },
        });
      }
      if (verified || rejected) {
        await tx.partnerDocument.updateMany({
          where: {
            userId: target.id,
            kind: "OPS_ONBOARDING_SCAN",
            status: "PENDING_REVIEW",
          },
          data: {
            status: verified ? "APPROVED" : "REJECTED",
            reviewedAt: new Date(),
          },
        });
      }
      await tx.verificationAudit.create({
        data: {
          subjectUserId: target.id,
          reviewerUserId: reviewer.id,
          method: `OPS_STATUS_${status}`,
        },
      });
    });
    return {
      accountId: target.accountId,
      verificationStatus: status,
      isVerified: verified,
    };
  });

  app.post("/verification/office-visit/scan", async (request) => {
    const reviewer = await requireAdmin(request);
    const input = officeVisitScanSchema.parse(request.body);
    const booking = await prisma.officeVisitBooking.findUnique({
      where: { qrToken: input.qrToken },
      select: { id: true, userId: true, status: true },
    });
    if (!booking) {
      throw new ApiError(
        404,
        "VISIT_NOT_FOUND",
        "No office visit booking matches this QR token.",
      );
    }
    if (booking.status !== "BOOKED") {
      return { alreadyScanned: true, status: booking.status };
    }
    await prisma.$transaction(async (tx) => {
      await tx.officeVisitBooking.update({
        where: { id: booking.id },
        data: { status: "COMPLETED" },
      });
      const target = await tx.user.findUnique({
        where: { id: booking.userId },
        select: {
          id: true,
          driverProfile: { select: { id: true } },
          merchantProfile: { select: { id: true } },
        },
      });
      if (!target) return;
      await tx.user.update({
        where: { id: target.id },
        data: {
          verificationStatus: VerificationStatus.VERIFIED,
          verificationReason: null,
          kycDeclineReason: null,
          kycDeclinedByStaffId: null,
          kycDeclinedAt: null,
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
      }
      await tx.verificationAudit.create({
        data: {
          subjectUserId: target.id,
          reviewerUserId: reviewer.id,
          method: "OFFICE_VISIT_QR",
        },
      });
    });
    void sendUserPush(
      booking.userId,
      "Office visit completed",
      "Your in-person verification is done — your account is now verified.",
      { kind: "kyc_status", status: "VERIFIED" },
    );
    return { alreadyScanned: false, status: "COMPLETED" };
  });
}
