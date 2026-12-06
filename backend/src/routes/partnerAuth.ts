import { Role } from "@prisma/client";
import type { FastifyInstance, FastifyReply } from "fastify";
import { randomUUID } from "node:crypto";
import { createAccountId } from "../accountId.js";
import { z } from "zod";
import { env } from "../config.js";
import { prisma } from "../db.js";
import { userIdSchema } from "../entityIds.js";
import { ApiError, accountDeactivatedError } from "../errors.js";
import {
  assertNotLocked,
  clearFailedAttempts,
  createOtp,
  createRefreshSecret,
  deliverOtp,
  DEVELOPMENT_OTP_CODE,
  hashOpaque,
  hashSecret,
  isDevelopmentPhoneOtpSandbox,
  isSandboxOtpIdentity,
  isSandboxOtpMode,
  normalizeIdentifier,
  recordFailedAttempt,
  consumeOtpRequestLimit,
  SmsDeliveryError,
  verifySecret,
} from "../security.js";
import { redis } from "../redis.js";
import { verifyFirebaseIdToken } from "../firebaseAuth.js";
import { loginSchema } from "../schemas.js";
import { creditSignupVonixCoins } from "../vonixCoins.js";
import { smsDeliveryEnabled } from "../smsProvider.js";
import { PARTNER_AGREEMENT_VERSION } from "../partnerAgreements.js";

const partnerLoginSchema = loginSchema.extend({
  role: z.enum([
    "ride_driver",
    "cargo_driver",
    "moped_courier",
    "restaurant",
    "retail_shop",
    "grocery_store",
  ]),
}).strict();

const partnerRegistrationRoleSchema = z.enum([
  "ride_driver",
  "cargo_driver",
  "moped_courier",
  "restaurant",
  "retail_shop",
  "grocery_store",
]);
const partnerDemoSessionSchema = z.object({
  role: partnerRegistrationRoleSchema,
  merchantCategory: z.enum(["PHARMACY", "BEAUTY", "SHOP"]).optional(),
}).strict();
const retailDemoAccountEmails = {
  PHARMACY: "pharmacy.demo@vonix.local",
  BEAUTY: "beauty.demo@vonix.local",
  SHOP: "shop.demo@vonix.local",
} as const;
const demoAccountEmails = {
  ride_driver: "driver.e2e@vonix.local",
  cargo_driver: "cargo.demo@vonix.am",
  moped_courier: "courier.demo@vonix.local",
  restaurant: "restaurant.demo@vonix.local",
  retail_shop: "pharmacy.demo@vonix.local",
  grocery_store: "grocery.demo@vonix.local",
} as const;
const demoAccountEmailValues: readonly string[] = [
  ...new Set([
    ...Object.values(demoAccountEmails),
    ...Object.values(retailDemoAccountEmails),
  ]),
];
const partnerRegistrationSchema = z.object({
  role: partnerRegistrationRoleSchema,
  firstName: z.string().trim().min(2).max(80),
  middleName: z.string().trim().max(80).optional(),
  lastName: z.string().trim().min(2).max(80),
  birthDate: z.iso.date(),
  phoneNumber: z.string().trim().min(8).max(24),
  email: z.email().trim().toLowerCase(),
  agreementAccepted: z.literal(true),
  password: env.NODE_ENV === "development"
    ? z.string().min(8).max(128)
    : z.string().min(12).max(128).regex(/[a-z]/).regex(/[A-Z]/).regex(/\d/),
}).strict();
const registrationEmailVerifySchema = z.object({
  registrationId: z.uuid(),
  challengeId: z.uuid(),
  code: z.string().regex(/^\d{6}$/),
}).strict();
const registrationEmailResendSchema = z.object({
  registrationId: z.uuid(),
}).strict();
const registrationPhoneVerifySchema = z.object({
  registrationId: z.uuid(),
  challengeId: z.uuid().optional(),
  role: partnerRegistrationRoleSchema,
  phoneNumber: z.string().trim().min(8).max(24),
  code: z.string().regex(/^\d{6}$/).optional(),
  firebaseIdToken: z.string().min(20).max(8192).optional(),
  // "Skip for now" — only honored while SMS delivery is disabled; the phone
  // stays saved on the profile and can be verified later.
  skipPhoneVerification: z.literal(true).optional(),
}).strict();
const registrationPhoneResendSchema = z.object({
  registrationId: z.uuid(),
  challengeId: z.uuid(),
  phoneNumber: z.string().trim().min(8).max(24),
}).strict();
const phoneOtpSendSchema = z.object({
  phoneNumber: z.string().trim().min(8).max(24),
  appVariant: z.enum(["Vonix Business", "Vonix"]).default("Vonix Business"),
}).strict();
const phoneOtpVerifySchema = phoneOtpSendSchema.extend({
  challengeId: z.uuid().optional(),
  code: z.string().regex(/^\d{6}$/).optional(),
  firebaseIdToken: z.string().min(20).max(8192).optional(),
  role: partnerRegistrationRoleSchema,
}).strict();
const passwordResetPhoneSchema = z
  .object({
    phoneNumber: z.string().trim().min(8).max(24),
    firebaseIdToken: z.string().min(20).max(8192),
    newPassword:
      env.NODE_ENV === "development"
        ? z.string().min(8).max(128)
        : z.string().min(12).max(128).regex(/[a-z]/).regex(/[A-Z]/).regex(/\d/),
  })
  .strict();
const emailOtpSendSchema = z.object({
  email: z.email().trim().toLowerCase(),
  role: partnerRegistrationRoleSchema,
  appVariant: z.enum(["Vonix Business", "Vonix"]).default("Vonix Business"),
}).strict();
const emailOtpVerifySchema = emailOtpSendSchema.extend({
  challengeId: z.uuid(),
  code: z.string().regex(/^\d{6}$/),
}).strict();
const refreshSchema = z.object({
  refreshToken: z.string().min(16).max(512),
}).strict();

type PartnerRegistration = z.infer<typeof partnerRegistrationSchema>;
type PendingPartnerRegistration = Omit<
  PartnerRegistration,
  "password" | "middleName"
> & {
  middleName?: string | undefined;
  passwordHash: string;
  emailChallenge: { id: string; hash: string };
  phoneChallenge?: { id: string; hash: string; expiresAt: string } | undefined;
  emailVerified: boolean;
};

const registrationTtlSeconds = 15 * 60;
const phoneOtpTtlSeconds = 5 * 60;
const registrationKey = (registrationId: string) =>
  `partner:registration:${registrationId}`;
const registrationAttemptKey = (registrationId: string) =>
  `partner:registration:attempts:${registrationId}`;
const registrationResendKey = (registrationId: string) =>
  `partner:registration:resend:${registrationId}`;
const registrationEmailResendKey = (registrationId: string) =>
  `partner:registration:email-resend:${registrationId}`;
const phoneOtpKey = (appVariant: string, phoneNumber: string) =>
  `partner:phone-otp:${hashOpaque(`${appVariant}:${phoneNumber}`)}`;
const phoneOtpAttemptsKey = (appVariant: string, phoneNumber: string) =>
  `partner:phone-otp:attempts:${hashOpaque(`${appVariant}:${phoneNumber}`)}`;
const phoneOtpResendKey = (appVariant: string, phoneNumber: string) =>
  `partner:phone-otp:resend:${hashOpaque(`${appVariant}:${phoneNumber}`)}`;
const emailOtpKey = (appVariant: string, email: string) =>
  `partner:email-otp:${hashOpaque(`${appVariant}:${email}`)}`;
const emailOtpAttemptsKey = (appVariant: string, email: string) =>
  `partner:email-otp:attempts:${hashOpaque(`${appVariant}:${email}`)}`;
const emailOtpResendKey = (appVariant: string, email: string) =>
  `partner:email-otp:resend:${hashOpaque(`${appVariant}:${email}`)}`;

const refreshCookieOptions = {
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: "strict" as const,
  path: "/",
};

const roleMap = {
  ride_driver: [Role.RIDE_DRIVER],
  cargo_driver: [Role.CARGO_DRIVER],
  moped_courier: [Role.MOPED_COURIER],
  restaurant: [Role.RESTAURANT_OWNER],
  retail_shop: [Role.PHARMA_BEAUTY_OWNER],
  grocery_store: [Role.GROCERY_OWNER],
} as const;

const registrationRoleMap = {
  ride_driver: Role.RIDE_DRIVER,
  cargo_driver: Role.CARGO_DRIVER,
  moped_courier: Role.MOPED_COURIER,
  restaurant: Role.RESTAURANT_OWNER,
  retail_shop: Role.PHARMA_BEAUTY_OWNER,
  grocery_store: Role.GROCERY_OWNER,
} as const;

function normalizePhone(value: string): string {
  const normalized = normalizeIdentifier(value);
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
    throw new ApiError(400, "INVALID_PHONE", "Enter a valid international phone number.");
  }
  return normalized;
}

export function assertPhoneAccountCanRegister(
  existingAccount: { phoneVerifiedAt: Date | null } | null,
): void {
  if (existingAccount?.phoneVerifiedAt) {
    throw new ApiError(
      400,
      "ACCOUNT_EXISTS",
      "Account already exists. Please log in.",
    );
  }
}

function parsePendingRegistration(
  raw: string | null,
): PendingPartnerRegistration {
  if (!raw) {
    throw new ApiError(410, "REGISTRATION_EXPIRED", "This registration expired. Start again.");
  }
  try {
    const value: unknown = JSON.parse(raw);
    const parsed = z.object({
      ...partnerRegistrationSchema.omit({ password: true }).shape,
      passwordHash: z.string().min(20),
      emailChallenge: z.object({ id: z.uuid(), hash: z.string().min(20) }),
      phoneChallenge: z.object({
        id: z.uuid(),
        hash: z.string().min(20),
        expiresAt: z.iso.datetime(),
      }).optional(),
      emailVerified: z.boolean(),
    }).strict().safeParse(value);
    if (!parsed.success) throw new Error("Invalid pending registration data.");
    return parsed.data;
  } catch {
    throw new ApiError(
      500,
      "REGISTRATION_STATE_INVALID",
      "Registration state is unavailable. Start again.",
    );
  }
}

async function getPendingRegistration(
  registrationId: string,
): Promise<PendingPartnerRegistration> {
  return parsePendingRegistration(await redis.get(registrationKey(registrationId)));
}

async function savePendingRegistration(
  registrationId: string,
  registration: PendingPartnerRegistration,
): Promise<void> {
  const saved = await redis.set(
    registrationKey(registrationId),
    JSON.stringify(registration),
    "EX",
    registrationTtlSeconds,
  );
  if (saved !== "OK") {
    throw new ApiError(503, "REGISTRATION_UNAVAILABLE", "Could not save registration. Try again.");
  }
}

async function createPhoneChallenge(phoneNumber: string): Promise<{
  challenge: { id: string; hash: string; expiresAt: string };
  code: string;
  developmentCode?: string;
}> {
  const sandbox = isDevelopmentPhoneOtpSandbox(phoneNumber);
  const code = sandbox ? DEVELOPMENT_OTP_CODE : createOtp();
  return {
    challenge: {
      id: randomUUID(),
      hash: await hashSecret(code),
      expiresAt: new Date(Date.now() + phoneOtpTtlSeconds * 1000).toISOString(),
    },
    code,
    ...(sandbox ? { developmentCode: code } : {}),
  };
}

async function deliverPartnerPhoneOtp(
  phoneNumber: string,
  code: string,
): Promise<void> {
  // Production phone verification is Firebase Phone Auth on the client
  // ($0 Spark tier) — the backend only verifies the ID token, so there is
  // no SMS to deliver. Dev/test/sandbox flows still exercise the legacy
  // code path.
  if (
    env.NODE_ENV !== "production" ||
    isDevelopmentPhoneOtpSandbox(phoneNumber)
  ) {
    await deliverOtp(phoneNumber, "phone", code);
  }
}

async function verifyRegistrationChallenge(
  registrationId: string,
  challengeId: string,
  code: string,
  expected: { id: string; hash: string } | undefined,
): Promise<void> {
  if (!expected || expected.id !== challengeId) {
    throw new ApiError(400, "INVALID_OTP", "The verification code is invalid or expired.");
  }
  await countRegistrationVerificationAttempt(registrationId, challengeId, expected);
  if (!(await verifySecret(expected.hash, code))) {
    throw new ApiError(400, "INVALID_OTP", "The verification code is invalid or expired.");
  }
}

async function countRegistrationVerificationAttempt(
  registrationId: string,
  challengeId: string,
  expected: { id: string; hash: string } | undefined,
): Promise<void> {
  if (!expected || expected.id !== challengeId) {
    throw new ApiError(400, "INVALID_OTP", "The verification code is invalid or expired.");
  }
  const attempts = await redis.incr(registrationAttemptKey(registrationId));
  if (attempts === 1) {
    await redis.expire(registrationAttemptKey(registrationId), registrationTtlSeconds);
  }
  if (attempts > 5) {
    await redis.del(registrationKey(registrationId), registrationAttemptKey(registrationId));
    throw new ApiError(429, "REGISTRATION_ATTEMPTS_EXCEEDED", "Too many attempts. Start registration again.");
  }
}

function isUniqueConstraintViolation(error: unknown): boolean {
  return error instanceof Error &&
    "code" in error &&
    error.code === "P2002";
}

async function issuePartnerRefreshSession(
  userId: string,
  reply: FastifyReply,
  revokeExisting = false,
) {
  const secret = createRefreshSecret();
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_SECONDS * 1000);
  const session = await prisma.$transaction(async (tx) => {
    if (revokeExisting) {
      await tx.$queryRaw<{ locked: boolean }[]>`
        WITH session_lock AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtext(${userId}))
        )
        SELECT TRUE AS locked FROM session_lock
      `;
      await tx.refreshSession.updateMany({
        where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { revokedAt: new Date() },
      });
    }
    return tx.refreshSession.create({
      data: {
        userId,
        tokenHash: await hashSecret(secret),
        expiresAt,
      },
      select: { id: true },
    });
  });
  const refreshToken = `${session.id}.${secret}`;
  reply.setCookie(env.REFRESH_COOKIE_NAME, refreshToken, {
    ...refreshCookieOptions,
    expires: expiresAt,
  });
  return { sessionId: session.id, refreshToken };
}

async function issuePartnerSession(
  reply: FastifyReply,
  user: { id: string; roles: Role[] },
  applicationId: string,
  accountId: string,
  verificationStatus: "not_started" | "pending" | "approved",
  demoMode = false,
) {
  await clearFailedAttempts(user.id);
  const session = await issuePartnerRefreshSession(user.id, reply, true);
  const accessToken = await reply.jwtSign(
    {
      sub: user.id,
      sid: session.sessionId,
      roles: user.roles,
      ...(demoMode ? { demoMode: true } : {}),
    },
    { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS },
  );
  return {
    accessToken,
    refreshToken: session.refreshToken,
    applicationId,
    accountId,
    verificationStatus,
  };
}

function isMerchantPartnerRole(
  role: PartnerRegistration["role"],
): role is "restaurant" | "retail_shop" | "grocery_store" {
  return role === "restaurant" || role === "retail_shop" || role === "grocery_store";
}

async function resolvePartnerApplication(
  userId: string,
  role: PartnerRegistration["role"],
): Promise<{
  applicationId: string;
  accountId: string;
  verificationStatus: "not_started" | "pending" | "approved";
}> {
  const account = await prisma.user.findUnique({
    where: { id: userId },
    select: { accountId: true },
  });
  if (!account) {
    throw new ApiError(401, "PARTNER_SESSION_EXPIRED", "Sign in again.");
  }
  if (isMerchantPartnerRole(role)) {
    const merchant = await prisma.merchantProfile.findUnique({
      where: { userId },
      select: { id: true, isVerified: true },
    });
    return {
      applicationId: merchant?.id ?? userId,
      accountId: account.accountId,
      verificationStatus: merchant
        ? merchant.isVerified
          ? "approved"
          : "pending"
        : "not_started",
    };
  }

  const driver = await prisma.driverProfile.findUnique({
    where: { userId },
    select: { id: true, isVerified: true },
  });
  if (!driver) {
    throw new ApiError(
      409,
      "PARTNER_PROFILE_MISSING",
      "This account does not have a partner profile.",
    );
  }
  return {
    applicationId: driver.id,
    accountId: account.accountId,
    verificationStatus: driver.isVerified ? "approved" : "pending",
  };
}

export async function partnerAuthRoutes(app: FastifyInstance): Promise<void> {
  app.post("/demo-session", async (request, reply) => {
    if (
      env.NODE_ENV !== "development" ||
      (!env.VONIX_DEMO_PASSWORD && !env.VONIX_CARGO_DEMO_PASSWORD)
    ) {
      throw new ApiError(404, "DEMO_SESSION_UNAVAILABLE", "Demo sign-in is unavailable.");
    }

    const input = partnerDemoSessionSchema.parse(request.body);
    if (input.merchantCategory && input.role !== "retail_shop") {
      throw new ApiError(
        400,
        "INVALID_DEMO_PROFILE",
        "Choose a retail partner role for pharmacy, beauty, or shop demo accounts.",
      );
    }
    const demoPasswords = [
      input.role === "cargo_driver" ? env.VONIX_CARGO_DEMO_PASSWORD : undefined,
      env.VONIX_DEMO_PASSWORD,
    ].filter((password): password is string => Boolean(password));
    const rateLimitKey = `auth:partner-demo:ip:${request.ip}`;
    const attempts = await redis.incr(rateLimitKey);
    if (attempts === 1) await redis.expire(rateLimitKey, 15 * 60);
    if (attempts > 10) {
      throw new ApiError(429, "DEMO_LOGIN_RATE_LIMITED", "Try demo sign-in again later.");
    }

    const user = await prisma.user.findUnique({
      where: {
        email:
          input.role === "retail_shop"
            ? retailDemoAccountEmails[input.merchantCategory ?? "PHARMACY"]
            : demoAccountEmails[input.role],
      },
      select: {
        id: true,
        passwordHash: true,
        roles: true,
        emailVerifiedAt: true,
        phoneVerifiedAt: true,
      },
    });
    let passwordMatches = false;
    if (user) {
      for (const password of demoPasswords) {
        if (await verifySecret(user.passwordHash, password)) {
          passwordMatches = true;
          break;
        }
      }
    }
    if (
      !user ||
      !user.emailVerifiedAt ||
      !roleMap[input.role].some((role) => user.roles.includes(role)) ||
      !passwordMatches
    ) {
      throw new ApiError(
        503,
        "DEMO_ACCOUNT_UNAVAILABLE",
        "This demo account is not ready. Seed the development demo accounts and try again.",
      );
    }
    await assertNotLocked(user.id);
    const partnerApplication = await resolvePartnerApplication(user.id, input.role);
    if (partnerApplication.verificationStatus !== "approved") {
      throw new ApiError(
        503,
        "DEMO_ACCOUNT_NOT_VERIFIED",
        "This demo account is not approved for live operations.",
      );
    }

    return issuePartnerSession(
      reply,
      user,
      partnerApplication.applicationId,
      partnerApplication.accountId,
      partnerApplication.verificationStatus,
      true,
    );
  });

  app.get("/profile", async (request) => {
    await app.authenticate(request);
    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: {
        accountId: true,
        roles: true,
        driverProfile: { select: { id: true } },
        merchantProfile: { select: { id: true } },
      },
    });
    if (!user) {
      throw new ApiError(401, "PARTNER_SESSION_EXPIRED", "Sign in again.");
    }
    return {
      accountId: user.accountId,
      applicationId:
        user.driverProfile?.id ??
        user.merchantProfile?.id ??
        request.user.sub,
      roles: user.roles,
    };
  });

  app.post("/registrations", async (request, reply) => {
    const input = partnerRegistrationSchema.parse(request.body);
    const phoneNumber = normalizePhone(input.phoneNumber);
    const birthDate = new Date(`${input.birthDate}T00:00:00.000Z`);
    const today = new Date();
    const adultCutoff = new Date(
      Date.UTC(today.getUTCFullYear() - 18, today.getUTCMonth(), today.getUTCDate()),
    );
    if (birthDate > adultCutoff) {
      throw new ApiError(400, "PARTNER_AGE_REQUIREMENT", "Partner applicants must be at least 18 years old.");
    }

    const email = input.email.trim().toLowerCase();
    if (
      isSandboxOtpMode() &&
      !env.DEV_OTP_BYPASS &&
      (!isSandboxOtpIdentity(email) || !isSandboxOtpIdentity(phoneNumber))
    ) {
      throw new ApiError(
        403,
        "OTP_SANDBOX_IDENTITY_NOT_ALLOWED",
        "Sandbox registration is available only for designated test identities.",
      );
    }
    const [existingPhoneUser, existingEmailUser] = await Promise.all([
      prisma.user.findUnique({
        where: { phone: phoneNumber },
        select: { id: true, phoneVerifiedAt: true },
      }),
      prisma.user.findUnique({
        where: { email },
        select: { id: true },
      }),
    ]);
    assertPhoneAccountCanRegister(existingPhoneUser);
    if (
      existingEmailUser &&
      existingEmailUser.id !== existingPhoneUser?.id
    ) {
      throw new ApiError(409, "ACCOUNT_EXISTS", "An account already exists for these details.");
    }

    if (env.NODE_ENV === "production") {
      const rateLimitKeys = [
        `partner:registration:ip:${hashOpaque(request.ip)}`,
        `partner:registration:email:${hashOpaque(email)}`,
        `partner:registration:phone:${hashOpaque(phoneNumber)}`,
      ];
      const rateLimitResult = await redis.eval(
        `for _, key in ipairs(KEYS) do
           local count = redis.call('INCR', key)
           if count == 1 then redis.call('EXPIRE', key, ARGV[1]) end
           if count > tonumber(ARGV[2]) then return 0 end
         end
         return 1`,
        rateLimitKeys.length,
        ...rateLimitKeys,
        900,
        3,
      );
      if (rateLimitResult !== 1) {
        throw new ApiError(429, "REGISTRATION_RATE_LIMITED", "Too many registration attempts. Try again later.");
      }
    }

    const registrationId = randomUUID();
    const emailCode = createOtp();
    const emailChallenge = { id: randomUUID(), hash: await hashSecret(emailCode) };
    const bypassEmailVerification = env.BYPASS_PARTNER_EMAIL_VERIFICATION;
    const phoneOtp = bypassEmailVerification
      ? await createPhoneChallenge(phoneNumber)
      : undefined;
    const phoneChallenge = phoneOtp?.challenge;
    const pending: PendingPartnerRegistration = {
      role: input.role,
      firstName: input.firstName,
      ...(input.middleName ? { middleName: input.middleName } : {}),
      lastName: input.lastName,
      birthDate: input.birthDate,
      email,
      phoneNumber,
      passwordHash: await hashSecret(input.password),
      agreementAccepted: true,
      emailChallenge,
      ...(phoneChallenge ? { phoneChallenge } : {}),
      emailVerified: bypassEmailVerification,
    };
    await savePendingRegistration(registrationId, pending);
    if (phoneOtp) {
      try {
        await deliverPartnerPhoneOtp(phoneNumber, phoneOtp.code);
      } catch (cause) {
        await redis.del(registrationKey(registrationId));
        request.log.error(
          {
            code: cause instanceof ApiError ? cause.code : undefined,
            ...(cause instanceof SmsDeliveryError
              ? {
                  diagnosticCode: cause.diagnosticCode,
                  providerStatus: cause.providerStatus,
                  providerErrors: cause.providerErrors,
                }
              : {}),
          },
          "Partner registration phone OTP delivery failed.",
        );
        throw cause;
      }
    }
    let developmentCode: string | undefined;
    if (!bypassEmailVerification) {
      try {
        developmentCode = await deliverOtp(email, "email", emailCode);
      } catch (cause) {
        await redis.del(registrationKey(registrationId));
        request.log.error({ err: cause }, "Partner registration email OTP delivery failed.");
        if (cause instanceof TypeError) {
          throw new ApiError(503, "OTP_DELIVERY_UNAVAILABLE", "Could not deliver verification code.");
        }
        throw cause;
      }
    }
    return reply.code(201).send({
      registrationId,
      ...(phoneChallenge
        ? {
            phoneChallenge: {
              challengeId: phoneChallenge.id,
              expiresAt: phoneChallenge.expiresAt,
              provider: "delivery",
              ...(phoneOtp?.developmentCode
                ? { developmentCode: phoneOtp.developmentCode }
                : {}),
              ...(developmentCode ? { developmentCode } : {}),
            },
          }
        : {
            emailChallenge: {
              challengeId: emailChallenge.id,
              expiresAt: new Date(Date.now() + registrationTtlSeconds * 1000).toISOString(),
              ...(developmentCode ? { developmentCode } : {}),
            },
          }),
    });
  });

  app.post("/registrations/email/verify", async (request) => {
    const input = registrationEmailVerifySchema.parse(request.body);
    const pending = await getPendingRegistration(input.registrationId);
    await verifyRegistrationChallenge(
      input.registrationId,
      input.challengeId,
      input.code,
      pending.emailChallenge,
    );
    await consumeOtpRequestLimit(request.ip, pending.phoneNumber);
    const cooldown = await redis.set(
      registrationResendKey(input.registrationId),
      "1",
      "EX",
      60,
      "NX",
    );
    if (cooldown !== "OK") {
      throw new ApiError(429, "OTP_RESEND_WAIT", "Wait before requesting another code.");
    }

    const phoneOtp = await createPhoneChallenge(pending.phoneNumber);
    const { challenge: phoneChallenge, code } = phoneOtp;
    const nextPending: PendingPartnerRegistration = {
      ...pending,
      emailVerified: true,
      phoneChallenge,
    };
    await savePendingRegistration(input.registrationId, nextPending);
    try {
      await deliverPartnerPhoneOtp(pending.phoneNumber, code);
    } catch (cause) {
      await savePendingRegistration(input.registrationId, {
        ...pending,
        emailVerified: true,
        phoneChallenge: undefined,
      });
      await redis.del(registrationResendKey(input.registrationId));
      request.log.error(
        {
          code: cause instanceof ApiError ? cause.code : undefined,
          ...(cause instanceof SmsDeliveryError
            ? {
                diagnosticCode: cause.diagnosticCode,
                providerStatus: cause.providerStatus,
                providerErrors: cause.providerErrors,
              }
            : {}),
        },
        "Partner registration phone OTP delivery failed.",
      );
      throw cause;
    }
    return {
      challengeId: phoneChallenge.id,
      expiresAt: phoneChallenge.expiresAt,
      provider: "delivery",
      ...(phoneOtp.developmentCode
        ? { developmentCode: phoneOtp.developmentCode }
        : {}),
    };
  });

  app.post("/registrations/email/resend", async (request) => {
    const input = registrationEmailResendSchema.parse(request.body);
    const pending = await getPendingRegistration(input.registrationId);
    if (pending.emailVerified) {
      throw new ApiError(400, "REGISTRATION_STEP_INVALID", "The email is already verified.");
    }
    await consumeOtpRequestLimit(request.ip, pending.email);
    const cooldown = await redis.set(
      registrationEmailResendKey(input.registrationId),
      "1",
      "EX",
      60,
      "NX",
    );
    if (cooldown !== "OK") {
      throw new ApiError(429, "OTP_RESEND_WAIT", "Wait before requesting another code.");
    }
    const emailCode = createOtp();
    const emailChallenge = {
      id: randomUUID(),
      hash: await hashSecret(emailCode),
    };
    await savePendingRegistration(input.registrationId, {
      ...pending,
      emailChallenge,
    });
    let developmentCode: string | undefined;
    try {
      developmentCode = await deliverOtp(pending.email, "email", emailCode);
    } catch (cause) {
      await savePendingRegistration(input.registrationId, pending);
      await redis.del(registrationEmailResendKey(input.registrationId));
      request.log.error({ err: cause }, "Partner registration email OTP resend failed.");
      throw cause;
    }
    return {
      challengeId: emailChallenge.id,
      expiresAt: new Date(Date.now() + registrationTtlSeconds * 1000).toISOString(),
      ...(developmentCode ? { developmentCode } : {}),
    };
  });

  app.post("/registrations/phone/resend", async (request) => {
    const input = registrationPhoneResendSchema.parse(request.body);
    const pending = await getPendingRegistration(input.registrationId);
    const phoneNumber = normalizePhone(input.phoneNumber);
    if (
      !pending.emailVerified ||
      pending.phoneNumber !== phoneNumber ||
      pending.phoneChallenge?.id !== input.challengeId
    ) {
      throw new ApiError(400, "INVALID_OTP", "The verification request is invalid or expired.");
    }

    await consumeOtpRequestLimit(request.ip, phoneNumber);
    const cooldown = await redis.set(
      registrationResendKey(input.registrationId),
      "1",
      "EX",
      60,
      "NX",
    );
    if (cooldown !== "OK") {
      throw new ApiError(429, "OTP_RESEND_WAIT", "Wait before requesting another code.");
    }

    const phoneOtp = await createPhoneChallenge(phoneNumber);
    const { challenge, code } = phoneOtp;
    const nextPending = { ...pending, phoneChallenge: challenge };
    await savePendingRegistration(input.registrationId, nextPending);
    try {
      await deliverPartnerPhoneOtp(phoneNumber, code);
    } catch (cause) {
      await savePendingRegistration(input.registrationId, pending);
      await redis.del(registrationResendKey(input.registrationId));
      request.log.error(
        {
          code: cause instanceof ApiError ? cause.code : undefined,
          ...(cause instanceof SmsDeliveryError
            ? {
                diagnosticCode: cause.diagnosticCode,
                providerStatus: cause.providerStatus,
                providerErrors: cause.providerErrors,
              }
            : {}),
        },
        "Partner registration phone OTP delivery failed.",
      );
      throw cause;
    }
    return {
      challengeId: challenge.id,
      expiresAt: new Date(Date.now() + registrationTtlSeconds * 1000).toISOString(),
      provider: "delivery",
      ...(phoneOtp.developmentCode
        ? { developmentCode: phoneOtp.developmentCode }
        : {}),
    };
  });

  app.post("/registrations/phone/verify", async (request, reply) => {
    const input = registrationPhoneVerifySchema.parse(request.body);
    const pending = await getPendingRegistration(input.registrationId);
    if (!pending.emailVerified || pending.role !== input.role) {
      throw new ApiError(400, "REGISTRATION_STEP_INVALID", "Verify the email code before verifying the phone.");
    }
    if (normalizePhone(input.phoneNumber) !== pending.phoneNumber) {
      throw new ApiError(400, "PHONE_NUMBER_MISMATCH", "Verify the phone number used for this registration.");
    }
    const skipPhoneVerification = input.skipPhoneVerification === true;
    if (skipPhoneVerification && smsDeliveryEnabled()) {
      throw new ApiError(
        403,
        "PHONE_VERIFICATION_REQUIRED",
        "Phone verification is required while SMS delivery is enabled.",
      );
    }
    if (!skipPhoneVerification && input.firebaseIdToken) {
      // Firebase Phone Auth proof: the verified token must carry the same
      // E.164 number as this registration.
      const identity = await verifyFirebaseIdToken(input.firebaseIdToken);
      if (normalizePhone(identity.phone) !== pending.phoneNumber) {
        throw new ApiError(400, "PHONE_NUMBER_MISMATCH", "Verify the phone number used for this registration.");
      }
    } else if (!skipPhoneVerification) {
      if (
        !input.challengeId ||
        !input.code ||
        !pending.phoneChallenge ||
        pending.phoneChallenge.id !== input.challengeId ||
        Date.parse(pending.phoneChallenge.expiresAt) <= Date.now()
      ) {
        throw new ApiError(400, "INVALID_PHONE_VERIFICATION", "Phone verification failed.");
      }
      await verifyRegistrationChallenge(
        input.registrationId,
        input.challengeId,
        input.code,
        pending.phoneChallenge,
      );
    }

    let user: {
      id: string;
      roles: Role[];
      driverProfile: { id: string; isVerified: boolean } | null;
    };
    try {
      user = await prisma.$transaction(async (tx) => {
        const existingPhoneUser = await tx.user.findUnique({
          where: { phone: pending.phoneNumber },
          select: {
            id: true,
            phoneVerifiedAt: true,
            _count: {
              select: {
                customerOrders: true,
                reviewsWritten: true,
                reviewsReceived: true,
              },
            },
            driverProfile: {
              select: { _count: { select: { activeOrders: true } } },
            },
            merchantProfile: {
              select: { _count: { select: { orders: true } } },
            },
          },
        });
        assertPhoneAccountCanRegister(existingPhoneUser);

        const existingEmailUser = await tx.user.findUnique({
          where: { email: pending.email },
          select: { id: true },
        });
        if (
          existingEmailUser &&
          existingEmailUser.id !== existingPhoneUser?.id
        ) {
          throw new ApiError(
            409,
            "ACCOUNT_EXISTS",
            "An account already exists for these details.",
          );
        }

        if (existingPhoneUser) {
          const hasRelatedActivity =
            existingPhoneUser._count.customerOrders > 0 ||
            existingPhoneUser._count.reviewsWritten > 0 ||
            existingPhoneUser._count.reviewsReceived > 0 ||
            (existingPhoneUser.driverProfile?._count.activeOrders ?? 0) > 0 ||
            (existingPhoneUser.merchantProfile?._count.orders ?? 0) > 0;
          if (hasRelatedActivity) {
            throw new ApiError(
              409,
              "ACCOUNT_RESTART_BLOCKED",
              "This unverified account has associated activity and cannot be restarted automatically.",
            );
          }
          await tx.user.delete({ where: { id: existingPhoneUser.id } });
        }

        const acceptedAt = new Date();
        const isMerchant = isMerchantPartnerRole(pending.role);
        const user = await tx.user.create({
          data: {
            accountId: createAccountId(
              isMerchantPartnerRole(pending.role) ? "business" : "individual",
            ),
            email: pending.email,
            phone: pending.phoneNumber,
            passwordHash: pending.passwordHash,
            firstName: pending.firstName,
            ...(pending.middleName ? { middleName: pending.middleName } : {}),
            lastName: pending.lastName,
            birthDate: new Date(`${pending.birthDate}T00:00:00.000Z`),
            roles: [registrationRoleMap[pending.role]],
            emailVerifiedAt: new Date(),
            phoneVerifiedAt: skipPhoneVerification ? null : new Date(),
            ...(skipPhoneVerification
              ? { phoneVerificationSkippedAt: new Date() }
              : {}),
            ...(!isMerchant
              ? {
                  driverProfile: {
                    create: {
                      partnerAgreementAcceptedAt: acceptedAt,
                      partnerAgreementVersion: PARTNER_AGREEMENT_VERSION,
                    },
                  },
                }
              : {}),
          },
          select: {
            id: true,
            accountId: true,
            roles: true,
            driverProfile: { select: { id: true, isVerified: true } },
          },
        });
        const agreementType = isMerchant
          ? "MERCHANT_SERVICE"
          : "INDEPENDENT_PARTNER";
        await tx.partnerAgreementAcceptance.create({
          data: {
            userId: user.id,
            type: agreementType,
            version: PARTNER_AGREEMENT_VERSION,
            acceptedAt,
            source: "MOBILE_APP",
            ipAddress: request.ip,
            ...(request.headers["user-agent"]
              ? { userAgent: request.headers["user-agent"].slice(0, 512) }
              : {}),
          },
        });
        await creditSignupVonixCoins(tx, user.id, acceptedAt);
        if (user.driverProfile) {
          await tx.$queryRaw<{ locked: boolean }[]>`
            WITH promo_lock AS MATERIALIZED (
              SELECT pg_advisory_xact_lock(hashtext('vonix-driver-launch-promo'))
            )
            SELECT TRUE AS locked FROM promo_lock
          `;
          const assignedCount = await tx.driverLaunchPromo.count();
          if (assignedCount < 100) {
            const slot = assignedCount + 1;
            const commissionFreeUntil = new Date(
              acceptedAt.getTime() + 15 * 24 * 60 * 60 * 1_000,
            );
            await tx.driverLaunchPromo.create({
              data: {
                driverProfileId: user.driverProfile.id,
                slot,
                registeredAt: acceptedAt,
                commissionFreeUntil,
              },
            });
            await tx.driverProfile.update({
              where: { id: user.driverProfile.id },
              data: { promoCommissionFreeUntil: commissionFreeUntil },
            });
          }
        }
        return user;
      });
    } catch (cause) {
      if (isUniqueConstraintViolation(cause)) {
        await redis.del(
          registrationKey(input.registrationId),
          registrationAttemptKey(input.registrationId),
          registrationResendKey(input.registrationId),
        );
        throw new ApiError(409, "ACCOUNT_EXISTS", "An account already exists for these details.");
      }
      throw cause;
    }

    const profile = user.driverProfile;
    const isMerchantRole = isMerchantPartnerRole(pending.role);
    if (!profile && !isMerchantRole) {
      throw new ApiError(500, "PARTNER_PROFILE_MISSING", "Could not create the driver application.");
    }
    const account = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { accountId: true },
    });
    await redis.del(
      registrationKey(input.registrationId),
      registrationAttemptKey(input.registrationId),
      registrationResendKey(input.registrationId),
    );
    await clearFailedAttempts(user.id);
    const session = await issuePartnerRefreshSession(user.id, reply, true);
    const accessToken = await reply.jwtSign(
      { sub: user.id, sid: session.sessionId, roles: user.roles },
      { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS },
    );
    return reply.code(201).send({
      accessToken,
      refreshToken: session.refreshToken,
      applicationId: profile?.id ?? user.id,
      accountId: account.accountId,
      verificationStatus: profile?.isVerified ? "approved" : "not_started",
    });
  });

  app.post("/otp/send", async (request) => {
    const input = phoneOtpSendSchema.parse(request.body);
    const phoneNumber = normalizePhone(input.phoneNumber);
    await consumeOtpRequestLimit(request.ip, `${input.appVariant}:${phoneNumber}`);
    const cooldown = await redis.set(
      phoneOtpResendKey(input.appVariant, phoneNumber),
      "1",
      "EX",
      60,
      "NX",
    );
    if (cooldown !== "OK") {
      throw new ApiError(429, "OTP_RESEND_WAIT", "Wait before requesting another code.");
    }

    const user = await prisma.user.findFirst({
      where: {
        phone: phoneNumber,
        OR: [
          { phoneVerifiedAt: { not: null } },
          { phoneVerificationSkippedAt: { not: null } },
        ],
      },
      select: { id: true },
    });
    const developmentCode = isDevelopmentPhoneOtpSandbox(phoneNumber)
      ? DEVELOPMENT_OTP_CODE
      : undefined;
    const code = developmentCode ?? createOtp();
    const challenge = { id: randomUUID(), hash: await hashSecret(code) };
    const key = phoneOtpKey(input.appVariant, phoneNumber);
    const saved = await redis.set(
      key,
      JSON.stringify(challenge),
      "EX",
      phoneOtpTtlSeconds,
    );
    if (saved !== "OK") {
      await redis.del(phoneOtpResendKey(input.appVariant, phoneNumber));
      throw new ApiError(503, "OTP_UNAVAILABLE", "Could not start phone verification.");
    }

    if (!user && !isSandboxOtpMode()) {
      await redis.del(key, phoneOtpResendKey(input.appVariant, phoneNumber));
      throw new ApiError(401, "INVALID_CREDENTIALS", "Phone or verification code is incorrect.");
    }
    try {
      await deliverPartnerPhoneOtp(phoneNumber, code);
    } catch (cause) {
      await redis.del(key, phoneOtpResendKey(input.appVariant, phoneNumber));
      request.log.error(
        { code: cause instanceof ApiError ? cause.code : undefined },
        "Partner sign-in phone OTP delivery failed.",
      );
      throw cause;
    }
    return {
      challengeId: challenge.id,
      expiresAt: new Date(Date.now() + phoneOtpTtlSeconds * 1000).toISOString(),
      provider: "delivery",
      ...(developmentCode ? { developmentCode } : {}),
    };
  });

  app.post("/otp/email/send", async (request) => {
    const input = emailOtpSendSchema.parse(request.body);
    const email = input.email;
    await consumeOtpRequestLimit(request.ip, `${input.appVariant}:${email}`);
    const cooldownKey = emailOtpResendKey(input.appVariant, email);
    const cooldown = await redis.set(cooldownKey, "1", "EX", 60, "NX");
    if (cooldown !== "OK") {
      throw new ApiError(429, "OTP_RESEND_WAIT", "Wait before requesting another code.");
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        roles: true,
        emailVerifiedAt: true,
        phoneVerifiedAt: true,
        phoneVerificationSkippedAt: true,
      },
    });
    const challengeId = randomUUID();
    const expiresAt = new Date(Date.now() + phoneOtpTtlSeconds * 1000).toISOString();
    if (
      user &&
      user.emailVerifiedAt &&
      (user.phoneVerifiedAt || user.phoneVerificationSkippedAt) &&
      roleMap[input.role].some((role) => user.roles.includes(role))
    ) {
      const code = createOtp();
      const challenge = {
        id: challengeId,
        hash: await hashSecret(code),
        userId: user.id,
        role: input.role,
      };
      const key = emailOtpKey(input.appVariant, email);
      const saved = await redis.set(
        key,
        JSON.stringify(challenge),
        "EX",
        phoneOtpTtlSeconds,
      );
      if (saved !== "OK") {
        await redis.del(cooldownKey);
        throw new ApiError(503, "OTP_UNAVAILABLE", "Could not start email verification.");
      }
      try {
        const developmentCode = await deliverOtp(email, "email", code);
        return {
          challengeId,
          expiresAt,
          provider: "delivery",
          ...(developmentCode ? { developmentCode } : {}),
        };
      } catch (cause) {
        await redis.del(key, cooldownKey);
        throw cause;
      }
    }

    return { challengeId, expiresAt, provider: "delivery" };
  });

  app.post("/otp/email/verify", async (request, reply) => {
    const input = emailOtpVerifySchema.parse(request.body);
    const email = input.email;
    const key = emailOtpKey(input.appVariant, email);
    const attemptsKey = emailOtpAttemptsKey(input.appVariant, email);
    const rawChallenge = await redis.get(key);
    let challenge: {
      id: string;
      hash: string;
      userId: string;
      role: typeof input.role;
    } | null = null;
    if (rawChallenge) {
      try {
        const parsed = z.object({
          id: z.uuid(),
          hash: z.string().min(20),
          userId: userIdSchema,
          role: partnerRegistrationRoleSchema,
        }).strict().safeParse(JSON.parse(rawChallenge));
        if (parsed.success) challenge = parsed.data;
      } catch {
        challenge = null;
      }
    }
    if (
      !challenge ||
      challenge.id !== input.challengeId ||
      challenge.role !== input.role
    ) {
      throw new ApiError(401, "INVALID_OTP", "Email or verification code is incorrect.");
    }

    const user = await prisma.user.findUnique({
      where: { id: challenge.userId },
      select: {
        id: true,
        roles: true,
        emailVerifiedAt: true,
        phoneVerifiedAt: true,
        phoneVerificationSkippedAt: true,
      },
    });
    if (
      !user ||
      !user.emailVerifiedAt ||
      !(user.phoneVerifiedAt || user.phoneVerificationSkippedAt) ||
      !roleMap[input.role].some((role) => user.roles.includes(role))
    ) {
      await redis.del(key, attemptsKey, emailOtpResendKey(input.appVariant, email));
      throw new ApiError(401, "INVALID_OTP", "Email or verification code is incorrect.");
    }
    await assertNotLocked(user.id);
    const attempts = await redis.incr(attemptsKey);
    if (attempts === 1) await redis.expire(attemptsKey, phoneOtpTtlSeconds);
    if (attempts > 5) {
      await redis.del(key, attemptsKey, emailOtpResendKey(input.appVariant, email));
      throw new ApiError(429, "OTP_ATTEMPTS_EXCEEDED", "Too many attempts. Request a new code.");
    }
    if (!(await verifySecret(challenge.hash, input.code))) {
      await recordFailedAttempt(user.id);
      throw new ApiError(401, "INVALID_OTP", "Email or verification code is incorrect.");
    }

    const partnerApplication = await resolvePartnerApplication(user.id, input.role);
    await redis.del(key, attemptsKey, emailOtpResendKey(input.appVariant, email));
    return issuePartnerSession(
      reply,
      user,
      partnerApplication.applicationId,
      partnerApplication.accountId,
      partnerApplication.verificationStatus,
    );
  });

  app.post("/otp/verify", async (request, reply) => {
    const input = phoneOtpVerifySchema.parse(request.body);
    const phoneNumber = normalizePhone(input.phoneNumber);
    if (input.firebaseIdToken) {
      // Firebase Phone Auth proof — $0 Spark tier, no SMS round-trip.
      const identity = await verifyFirebaseIdToken(input.firebaseIdToken);
      if (normalizePhone(identity.phone) !== phoneNumber) {
        throw new ApiError(401, "INVALID_OTP", "The verification code is invalid or expired.");
      }
      const firebaseUser = await prisma.user.findFirst({
        where: {
          phone: phoneNumber,
          OR: [
            { phoneVerifiedAt: { not: null } },
            { phoneVerificationSkippedAt: { not: null } },
          ],
        },
        select: {
          id: true,
          roles: true,
          suspendedAt: true,
          deactivatedAt: true,
          phoneVerifiedAt: true,
          phoneVerificationSkippedAt: true,
        },
      });
      if (
        !firebaseUser ||
        !roleMap[input.role].some((role) => firebaseUser.roles.includes(role))
      ) {
        throw new ApiError(401, "INVALID_OTP", "The verification code is invalid or expired.");
      }
      await assertNotLocked(firebaseUser.id);
      if (firebaseUser.deactivatedAt) throw accountDeactivatedError();
      if (firebaseUser.suspendedAt) {
        throw new ApiError(403, "ACCOUNT_SUSPENDED", "This account is suspended. Contact support.");
      }
      if (firebaseUser.phoneVerificationSkippedAt && !firebaseUser.phoneVerifiedAt) {
        await prisma.user.update({
          where: { id: firebaseUser.id },
          data: { phoneVerifiedAt: new Date(), phoneVerificationSkippedAt: null },
        });
      }
      const firebaseApplication = await resolvePartnerApplication(
        firebaseUser.id,
        input.role,
      );
      return issuePartnerSession(
        reply,
        firebaseUser,
        firebaseApplication.applicationId,
        firebaseApplication.accountId,
        firebaseApplication.verificationStatus,
      );
    }
    if (!input.challengeId || !input.code) {
      throw new ApiError(401, "INVALID_OTP", "The verification code is invalid or expired.");
    }
    const key = phoneOtpKey(input.appVariant, phoneNumber);
    const attemptsKey = phoneOtpAttemptsKey(input.appVariant, phoneNumber);
    const rawChallenge = await redis.get(key);
    let challenge: { id: string; hash: string } | null = null;
    if (rawChallenge) {
      try {
        const value: unknown = JSON.parse(rawChallenge);
        const parsed = z.object({
          id: z.uuid(),
          hash: z.string().min(20),
        }).strict().safeParse(value);
        if (parsed.success) challenge = parsed.data;
      } catch {
        challenge = null;
      }
    }

    if (
      !challenge ||
      challenge.id !== input.challengeId
    ) {
      const attempts = await redis.incr(attemptsKey);
      if (attempts === 1) await redis.expire(attemptsKey, phoneOtpTtlSeconds);
      if (attempts >= 5) {
        await redis.del(key, attemptsKey);
      }
      throw new ApiError(401, "INVALID_OTP", "The verification code is invalid or expired.");
    }
    const attempts = await redis.incr(attemptsKey);
    if (attempts === 1) await redis.expire(attemptsKey, phoneOtpTtlSeconds);
    if (attempts > 5) {
      await redis.del(key, attemptsKey);
      throw new ApiError(429, "OTP_ATTEMPTS_EXCEEDED", "Too many attempts. Request a new code.");
    }
    if (!(await verifySecret(challenge.hash, input.code))) {
      throw new ApiError(401, "INVALID_OTP", "The verification code is invalid or expired.");
    }

    const user = await prisma.user.findFirst({
      where: {
        phone: phoneNumber,
        OR: [
          { phoneVerifiedAt: { not: null } },
          { phoneVerificationSkippedAt: { not: null } },
        ],
      },
      select: {
        id: true,
        roles: true,
        suspendedAt: true,
        deactivatedAt: true,
        phoneVerifiedAt: true,
        phoneVerificationSkippedAt: true,
      },
    });
    if (!user || !roleMap[input.role].some((role) => user.roles.includes(role))) {
      await redis.del(key, attemptsKey, phoneOtpResendKey(input.appVariant, phoneNumber));
      throw new ApiError(401, "INVALID_OTP", "The verification code is invalid or expired.");
    }
    await assertNotLocked(user.id);
    if (user.deactivatedAt) throw accountDeactivatedError();
    if (user.suspendedAt) {
      throw new ApiError(403, "ACCOUNT_SUSPENDED", "This account is suspended. Contact support.");
    }
    if (user.phoneVerificationSkippedAt && !user.phoneVerifiedAt) {
      await prisma.user.update({
        where: { id: user.id },
        data: { phoneVerifiedAt: new Date(), phoneVerificationSkippedAt: null },
      });
    }

    const partnerApplication = await resolvePartnerApplication(user.id, input.role);

    await redis.del(key, attemptsKey, phoneOtpResendKey(input.appVariant, phoneNumber));
    return issuePartnerSession(
      reply,
      user,
      partnerApplication.applicationId,
      partnerApplication.accountId,
      partnerApplication.verificationStatus,
    );
  });

  /**
   * Password reset via Firebase Phone Auth — the client proves ownership of
   * the phone number with a Firebase ID token, then sets a new password.
   * All existing sessions are revoked.
   */
  app.post("/password/reset-phone", async (request) => {
    const input = passwordResetPhoneSchema.parse(request.body);
    await consumeOtpRequestLimit(
      request.ip,
      `partner:reset:${normalizeIdentifier(input.phoneNumber)}`,
    );
    const identity = await verifyFirebaseIdToken(input.firebaseIdToken);
    const phoneNumber = normalizePhone(identity.phone);
    if (phoneNumber !== normalizePhone(input.phoneNumber)) {
      throw new ApiError(401, "INVALID_OTP", "The verification code is invalid or expired.");
    }
    const partnerRoles: Role[] = Object.values(roleMap).flat();
    const user = await prisma.user.findFirst({
      where: { phone: phoneNumber },
      select: { id: true, roles: true },
    });
    if (!user || !user.roles.some((role) => partnerRoles.includes(role))) {
      throw new ApiError(
        404,
        "ACCOUNT_NOT_FOUND",
        "No partner account found with this phone number.",
      );
    }
    await assertNotLocked(user.id);
    const passwordHash = await hashSecret(input.newPassword);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
      }),
      prisma.refreshSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    return { success: true };
  });

  app.post("/login", async (request, reply) => {
    const input = partnerLoginSchema.parse(request.body);
    const ipKey = `auth:partner-login:ip:${request.ip}`;
    const ipAttempts = await redis.incr(ipKey);
    if (ipAttempts === 1) await redis.expire(ipKey, 15 * 60);
    if (ipAttempts > 20) {
      throw new ApiError(429, "LOGIN_RATE_LIMITED", "Try again later.");
    }

    const identifier = normalizeIdentifier(input.identifier);
    const user = await prisma.user.findFirst({
      where: { OR: [{ email: identifier }, { phone: identifier }] },
      select: {
        id: true,
        accountId: true,
        passwordHash: true,
        roles: true,
        email: true,
        phone: true,
        emailVerifiedAt: true,
        phoneVerifiedAt: true,
        phoneVerificationSkippedAt: true,
      },
    });
    if (!user) {
      throw new ApiError(401, "INVALID_CREDENTIALS", "Email/phone or password is incorrect.");
    }
    await assertNotLocked(user.id);
    if (!(await verifySecret(user.passwordHash, input.password))) {
      await recordFailedAttempt(user.id);
      throw new ApiError(401, "INVALID_CREDENTIALS", "Email/phone or password is incorrect.");
    }
    if (
      (user.email && !user.emailVerifiedAt) ||
      (user.phone && !user.phoneVerifiedAt && !user.phoneVerificationSkippedAt)
    ) {
      throw new ApiError(403, "ACCOUNT_NOT_VERIFIED", "Verify your registered email and phone before signing in.");
    }
    if (!roleMap[input.role].some((role) => user.roles.includes(role))) {
      throw new ApiError(403, "PARTNER_ROLE_MISMATCH", "This account is not registered for the selected partner role.");
    }

    const partnerApplication = await resolvePartnerApplication(user.id, input.role);

    await clearFailedAttempts(user.id);
    const session = await issuePartnerRefreshSession(user.id, reply, true);
    const accessToken = await reply.jwtSign(
      { sub: user.id, sid: session.sessionId, roles: user.roles },
      { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS },
    );

    return {
      accessToken,
      refreshToken: session.refreshToken,
      applicationId: partnerApplication.applicationId,
      accountId: partnerApplication.accountId,
      verificationStatus: partnerApplication.verificationStatus,
    };
  });

  app.post("/refresh", async (request, reply) => {
    const { refreshToken } = refreshSchema.parse(request.body);
    const [sessionId, secret, extra] = refreshToken.split(".");
    if (!sessionId || !secret || extra) {
      reply.clearCookie(env.REFRESH_COOKIE_NAME, refreshCookieOptions);
      throw new ApiError(401, "INVALID_REFRESH_TOKEN", "Sign in again.");
    }

    const session = await prisma.refreshSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        userId: true,
        tokenHash: true,
        expiresAt: true,
        revokedAt: true,
        user: { select: { roles: true, email: true } },
      },
    });
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      !(await verifySecret(session.tokenHash, secret))
    ) {
      reply.clearCookie(env.REFRESH_COOKIE_NAME, refreshCookieOptions);
      throw new ApiError(401, "INVALID_REFRESH_TOKEN", "Sign in again.");
    }

    const demoMode = env.NODE_ENV === "development" &&
      typeof session.user.email === "string" &&
      demoAccountEmailValues.includes(session.user.email);
    const nextSecret = createRefreshSecret();
    const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_SECONDS * 1000);
    const nextSession = await prisma.$transaction(async (tx) => {
      const revoked = await tx.refreshSession.updateMany({
        where: {
          id: session.id,
          userId: session.userId,
          tokenHash: session.tokenHash,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { revokedAt: new Date() },
      });
      if (revoked.count !== 1) {
        throw new ApiError(401, "INVALID_REFRESH_TOKEN", "Sign in again.");
      }
      return tx.refreshSession.create({
        data: {
          userId: session.userId,
          tokenHash: await hashSecret(nextSecret),
          expiresAt,
        },
        select: { id: true },
      });
    });
    const nextRefreshToken = `${nextSession.id}.${nextSecret}`;
    reply.setCookie(env.REFRESH_COOKIE_NAME, nextRefreshToken, {
      ...refreshCookieOptions,
      expires: expiresAt,
    });
    const accessToken = await reply.jwtSign(
      {
        sub: session.userId,
        sid: nextSession.id,
        roles: session.user.roles,
        ...(demoMode ? { demoMode: true } : {}),
      },
      { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS },
    );
    return {
      accessToken,
      refreshToken: nextRefreshToken,
      tokenType: "Bearer",
      expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
    };
  });

  app.post("/logout", async (request, reply) => {
    const { refreshToken } = refreshSchema.parse(request.body);
    const [sessionId, secret, extra] = refreshToken.split(".");
    if (sessionId && secret && !extra) {
      const session = await prisma.refreshSession.findUnique({
        where: { id: sessionId },
        select: { id: true, tokenHash: true },
      });
      if (session && await verifySecret(session.tokenHash, secret)) {
        await prisma.refreshSession.updateMany({
          where: { id: session.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
    }
    reply.clearCookie(env.REFRESH_COOKIE_NAME, refreshCookieOptions);
    return reply.code(204).send();
  });
}
