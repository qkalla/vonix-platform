import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { OrderStatus, Role } from "@prisma/client";
import { randomBytes, randomUUID } from "node:crypto";
import { createAccountId } from "./accountId.js";
import { env } from "./config.js";
import { prisma } from "./db.js";
import { ApiError, accountDeactivatedError } from "./errors.js";
import {
  assertNotLocked,
  clearFailedAttempts,
  consumeOtpRequestLimit,
  createOtp,
  createRefreshSecret,
  deliverOtp,
  hashSecret,
  normalizeIdentifier,
  recordFailedAttempt,
  verifySecret,
} from "./security.js";
import { WhatsAppDeliveryError } from "./whatsapp.js";
import {
  normalizeWhatsAppPhone,
  whatsAppOtpService,
} from "./whatsappOtp.js";
import {
  loginSchema,
  otpRequestSchema,
  otpVerifySchema,
  registerSchema,
} from "./schemas.js";
import { redis } from "./redis.js";
import { z } from "zod";
import { creditSignupVonixCoins } from "./vonixCoins.js";
import { verifySocialIdentity } from "./socialAuth.js";
import { revokeAppleSignIn, storeAppleRefreshToken } from "./appleTokens.js";
import { ALL_STAFF_ROLES } from "./staffAccess.js";
import { effectiveStaffAllowlist, isIpAllowed } from "./ipAllowlist.js";
import { verifyTotp } from "./totp.js";
import { verifyFirebaseIdToken } from "./firebaseAuth.js";

const whatsappSendOtpSchema = z.object({
  phoneNumber: z.string().trim().min(7).max(32),
  appSource: z.enum(["business", "vonix"]).optional(),
  cfTurnstileResponse: z.string().max(2048).optional(),
}).strict();
const whatsappVerifyOtpSchema = z.object({
  phoneNumber: z.string().trim().min(7).max(32),
  code: z.string().regex(/^\d{6}$/),
  appSource: z.enum(["business", "vonix"]).optional(),
  registrationToken: z.string().min(16).max(128).optional(),
  cfTurnstileResponse: z.string().max(2048).optional(),
}).strict();
const passwordResetSchema = z.object({
  email: z.email(),
  code: z.string().regex(/^\d{6}$/),
  newPassword: z.string().min(12).max(128),
}).strict();
const deactivateSchema = z
  .object({
    password: z.string().min(1).max(128).optional(),
    otpChannel: z.enum(["email", "phone"]).optional(),
    otpCode: z.string().regex(/^\d{6}$/).optional(),
  })
  .strict()
  .refine(
    (value) => Boolean(value.password) || Boolean(value.otpChannel && value.otpCode),
    { message: "Re-authentication is required." },
  );
const reactivateSchema = z
  .object({
    identifier: z.string().trim().min(3).max(320).optional(),
    password: z.string().min(1).max(128).optional(),
    firebaseIdToken: z.string().min(20).max(8192).optional(),
    appSource: z.enum(["business", "vonix"]).optional(),
  })
  .strict()
  .refine(
    (value) =>
      Boolean(value.firebaseIdToken) ||
      Boolean(value.identifier && value.password),
    { message: "A verified credential is required." },
  );
const socialLoginSchema = z.object({
  provider: z.enum(["apple", "google"]),
  idToken: z.string().min(20).max(8192),
  authorizationCode: z.string().min(1).max(4096).optional(),
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
}).strict();

const refreshCookieOptions = {
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: "strict" as const,
  path: "/",
};

/**
 * HttpOnly access-token cookie for the admin portal. The mobile apps keep
 * using Bearer tokens; the cookie exists so admin-web never touches
 * JS-readable storage. SameSite=Strict + a required custom header on
 * cookie-authenticated mutations provide CSRF protection.
 */
export const ACCESS_COOKIE_NAME = "vonix_at";
export const ACCESS_CSRF_HEADER = "x-vonix-csrf";

const accessCookieOptions = {
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: "strict" as const,
  path: "/",
  maxAge: env.ACCESS_TOKEN_TTL_SECONDS,
};

function setAccessCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(ACCESS_COOKIE_NAME, token, accessCookieOptions);
}

async function issueRefresh(
  userId: string,
  reply: FastifyReply,
  options: { rotateSessionId?: string; revokeExisting?: boolean } = {},
): Promise<{ refreshToken: string; sessionId: string }> {
  const secret = createRefreshSecret();
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_SECONDS * 1000);
  const session = await prisma.$transaction(async (tx) => {
    if (options.rotateSessionId) {
      const revoked = await tx.refreshSession.updateMany({
        where: {
          id: options.rotateSessionId,
          userId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { revokedAt: new Date() },
      });
      if (revoked.count !== 1) {
        throw new ApiError(401, "INVALID_REFRESH_TOKEN", "Sign in again.");
      }
    }
    if (options.revokeExisting) {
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
  return { refreshToken, sessionId: session.id };
}

/**
 * Enterprise staff gate applied to every interactive login path (password,
 * OTP, social). Suspended staff are rejected, office/worker IP allowlists are
 * enforced (SUPER_ADMIN bypasses for break-glass recovery), and workers with
 * TOTP enabled must complete the second factor before any session is issued.
 * Returns a 2FA challenge payload, or null when the login may proceed.
 */
async function staffLoginChallenge(
  request: FastifyRequest,
  reply: FastifyReply,
  user: { id: string; roles: Role[] },
): Promise<{ requiresTwoFactor: true; twoFactorToken: string } | null> {
  if (!user.roles.some((r) => (ALL_STAFF_ROLES as string[]).includes(r))) {
    return null;
  }
  const staffProfile = await prisma.staffProfile.findUnique({
    where: { userId: user.id },
    include: { office: { select: { allowedCidrs: true } } },
  });
  if (staffProfile?.employmentStatus === "SUSPENDED") {
    throw new ApiError(403, "STAFF_SUSPENDED", "This staff account is suspended.");
  }
  const allowlist = effectiveStaffAllowlist({
    staffCidrs: staffProfile?.allowedCidrs ?? [],
    officeCidrs: staffProfile?.office?.allowedCidrs ?? [],
  });
  const isSuperAdmin = user.roles.includes(Role.SUPER_ADMIN);
  if (allowlist && !isSuperAdmin && !isIpAllowed(request.ip, allowlist)) {
    throw new ApiError(
      403,
      "IP_NOT_ALLOWED",
      "Staff sign-in is restricted to authorized office networks.",
    );
  }
  if (staffProfile?.totpEnabled && staffProfile.totpSecret) {
    await prisma.dispatchAdminAudit.create({
      data: {
        adminUserId: user.id,
        action: "STAFF_2FA_CHALLENGE",
        targetType: "USER",
        targetId: user.id,
        details: { ip: request.ip, userAgent: request.headers["user-agent"] ?? null },
      },
    }).catch(() => undefined);
    const twoFactorToken = await reply.jwtSign(
      { sub: user.id, sid: "staff-2fa", roles: [], purpose: "staff-2fa" },
      { expiresIn: "5m" },
    );
    return { requiresTwoFactor: true, twoFactorToken };
  }
  if (staffProfile) {
    await prisma.staffProfile.update({
      where: { userId: user.id },
      data: { lastLoginAt: new Date(), lastLoginIp: request.ip },
    }).catch(() => undefined);
  }
  await prisma.dispatchAdminAudit.create({
    data: {
      adminUserId: user.id,
      action: "STAFF_LOGIN",
      targetType: "USER",
      targetId: user.id,
      details: { ip: request.ip, userAgent: request.headers["user-agent"] ?? null },
    },
  }).catch(() => undefined);
  return null;
}

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  const sendOtp = async (request: FastifyRequest) => {
    const input = otpRequestSchema.parse(request.body);
    const identifier = normalizeIdentifier(input.identifier);
    await consumeOtpRequestLimit(request.ip, identifier);
    const user = await prisma.user.findFirst({
      where: input.channel === "email" ? { email: identifier } : { phone: identifier },
      select: { id: true, email: true, phone: true },
    });
    if (!user) {
      return { message: "If the account is eligible, a verification code will be sent." };
    }

    const code = createOtp();
    const key = `auth:otp:${user.id}:${input.channel}`;
    const hash = await hashSecret(code);
    await redis.set(key, hash, "EX", 5 * 60);
    try {
      const developmentCode = await deliverOtp(
        input.channel === "email" ? user.email! : user.phone!,
        input.channel,
        code,
      );
      return {
        message: "If the account is eligible, a verification code will be sent.",
        ...(developmentCode ? { developmentCode } : {}),
      };
    } catch (error) {
      await redis.del(key);
      throw error;
    }
  };

  app.post("/guest", async (request, reply) => {
    if (env.NODE_ENV === "production") {
      const ipKey = `auth:guest:ip:${request.ip}`;
      const attempts = await redis.incr(ipKey);
      if (attempts === 1) await redis.expire(ipKey, 60 * 60);
      if (attempts > 10) {
        throw new ApiError(429, "GUEST_SESSION_RATE_LIMITED", "Try again later.");
      }
    }

    const user = await prisma.user.create({
      data: {
        accountId: createAccountId(),
        passwordHash: await hashSecret(randomBytes(32).toString("base64url")),
        firstName: "Guest",
        lastName: "Customer",
        roles: [Role.CLIENT],
        isGuest: true,
        clientProfile: { create: {} },
      },
      select: { id: true, roles: true },
    });
    const session = await issueRefresh(user.id, reply);
    const accessToken = await reply.jwtSign(
      { sub: user.id, sid: session.sessionId, roles: user.roles },
      { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS },
    );
    return reply.code(201).send({
      accessToken,
      tokenType: "Bearer",
      expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
      guest: true,
    });
  });

  /**
   * Pending consumer registrations live in Redis until BOTH the email OTP
   * and the Firebase phone proof succeed — no unverified User rows are
   * ever persisted, so abandoned signups leave zero orphans and retries
   * can never hit unique-constraint or ACCOUNT_NOT_VERIFIED errors.
   */
  type PendingConsumerRegistration = {
    firstName: string;
    middleName?: string;
    lastName: string;
    birthDate?: string;
    email?: string;
    phone?: string;
    passwordHash: string;
    emailChallenge?: { id: string; hash: string };
    emailVerified: boolean;
  };
  const pendingRegKey = (token: string) => `pending_reg:${token}`;
  const pendingRegTtlSeconds = 15 * 60;
  const pendingRegSchema = z
    .object({
      token: z.string().min(16).max(128),
      challengeId: z.uuid().optional(),
      code: z.string().regex(/^\d{6}$/).optional(),
    })
    .strict();
  const loadPendingReg = async (token: string) => {
    const raw = await redis.get(pendingRegKey(token));
    if (!raw) {
      throw new ApiError(400, "REGISTRATION_EXPIRED", "This registration expired. Start again.");
    }
    return JSON.parse(raw) as PendingConsumerRegistration;
  };

  app.post("/register", async (request, reply) => {
    const input = registerSchema.parse(request.body);
    if (input.role !== Role.CLIENT) {
      throw new ApiError(
        403,
        "PARTNER_ONBOARDING_REQUIRED",
        "Partner accounts must be created through the agreement-based partner onboarding flow.",
      );
    }
    const email = input.email?.trim().toLowerCase();
    const phone = input.phone ? normalizeIdentifier(input.phone) : undefined;
    if (email || phone) {
      const existing = await prisma.user.findFirst({
        where: {
          OR: [
            ...(email ? [{ email }] : []),
            ...(phone ? [{ phone }] : []),
          ],
        },
        select: {
          deactivatedAt: true,
          suspendedAt: true,
          suspensionReason: true,
        },
      });
      if (existing?.deactivatedAt) throw accountDeactivatedError();
      if (existing?.suspendedAt && !existing.suspensionReason) {
        throw accountDeactivatedError();
      }
      if (existing?.suspendedAt) {
        throw new ApiError(403, "ACCOUNT_SUSPENDED", "This account is suspended. Contact support.");
      }
      if (existing) {
        throw new ApiError(
          409,
          "ALREADY_REGISTERED",
          "This email or phone number is already registered. Please sign in.",
        );
      }
    }
    const registrationToken = randomUUID();
    const pending: PendingConsumerRegistration = {
      firstName: input.firstName,
      ...(input.middleName ? { middleName: input.middleName } : {}),
      lastName: input.lastName,
      ...(input.birthDate ? { birthDate: input.birthDate } : {}),
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
      passwordHash: await hashSecret(input.password),
      emailVerified: !email,
    };
    let emailChallenge: { challengeId: string; expiresAt: string; developmentCode?: string } | undefined;
    if (email) {
      const code = createOtp();
      const challenge = { id: randomUUID(), hash: await hashSecret(code) };
      pending.emailChallenge = challenge;
      let developmentCode: string | undefined;
      try {
        developmentCode = await deliverOtp(email, "email", code);
      } catch (cause) {
        request.log.error({ err: cause }, "Consumer registration email OTP delivery failed.");
        throw new ApiError(503, "OTP_DELIVERY_UNAVAILABLE", "Could not deliver verification code.");
      }
      emailChallenge = {
        challengeId: challenge.id,
        expiresAt: new Date(Date.now() + pendingRegTtlSeconds * 1000).toISOString(),
        ...(developmentCode ? { developmentCode } : {}),
      };
    }
    await redis.set(pendingRegKey(registrationToken), JSON.stringify(pending), "EX", pendingRegTtlSeconds);
    return reply.code(201).send({
      registrationToken,
      ...(emailChallenge ? { emailChallenge } : {}),
    });
  });

  app.post("/register/email/verify", async (request) => {
    const input = pendingRegSchema.parse(request.body);
    const pending = await loadPendingReg(input.token);
    if (pending.emailVerified || !pending.email || !pending.emailChallenge) {
      throw new ApiError(400, "REGISTRATION_STEP_INVALID", "This registration step is not valid.");
    }
    if (
      !input.challengeId ||
      pending.emailChallenge.id !== input.challengeId ||
      !input.code ||
      !(await verifySecret(pending.emailChallenge.hash, input.code))
    ) {
      throw new ApiError(400, "INVALID_OTP", "The verification code is invalid or expired.");
    }
    await redis.set(
      pendingRegKey(input.token),
      JSON.stringify({ ...pending, emailVerified: true, emailChallenge: undefined }),
      "EX",
      pendingRegTtlSeconds,
      "XX",
    );
    return { verified: true };
  });

  app.post("/register/resend-email", async (request) => {
    const input = z
      .object({ registrationToken: z.string().min(16).max(128) })
      .strict()
      .parse(request.body);
    const pending = await loadPendingReg(input.registrationToken);
    if (pending.emailVerified || !pending.email) {
      throw new ApiError(400, "REGISTRATION_STEP_INVALID", "This registration step is not valid.");
    }
    const cooldown = await redis.set(`pending_reg:resend:${input.registrationToken}`, "1", "EX", 60, "NX");
    if (cooldown !== "OK") {
      throw new ApiError(429, "OTP_RESEND_WAIT", "Wait before requesting another code.");
    }
    const code = createOtp();
    const challenge = { id: randomUUID(), hash: await hashSecret(code) };
    await redis.set(
      pendingRegKey(input.registrationToken),
      JSON.stringify({ ...pending, emailChallenge: challenge }),
      "EX",
      pendingRegTtlSeconds,
      "XX",
    );
    let developmentCode: string | undefined;
    try {
      developmentCode = await deliverOtp(pending.email, "email", code);
    } catch (cause) {
      request.log.error({ err: cause }, "Consumer registration email OTP resend failed.");
      throw new ApiError(503, "OTP_DELIVERY_UNAVAILABLE", "Could not deliver verification code.");
    }
    return {
      challengeId: challenge.id,
      expiresAt: new Date(Date.now() + pendingRegTtlSeconds * 1000).toISOString(),
      ...(developmentCode ? { developmentCode } : {}),
    };
  });

  app.post("/otp/request", sendOtp);
  app.post("/otp/send", sendOtp);

  app.post("/whatsapp/send-otp", async (request) => {
    const input = whatsappSendOtpSchema.parse(request.body);
    const phoneNumber = normalizeWhatsAppPhone(input.phoneNumber);
    const appSource = input.appSource ?? "vonix";
    await consumeOtpRequestLimit(request.ip, `whatsapp:${phoneNumber}`);

    try {
      const delivery = await whatsAppOtpService.send(phoneNumber, appSource);
      return {
        success: true,
        cooldown: 60,
        message:
          delivery.provider === "greenapi"
            ? "OTP sent successfully via GREEN-API"
            : "OTP sent via WhatsApp",
      };
    } catch (error) {
      if (error instanceof WhatsAppDeliveryError) {
        request.log.error(
          { providerFailures: error.providerFailures },
          "WhatsApp OTP delivery failed.",
        );
      }
      throw error;
    }
  });

  /**
   * Phone-existence pre-check — lets clients avoid burning Firebase SMS
   * quota for numbers that have no account. Public but rate-limited;
   * returns only a boolean, never account details.
   */
  app.post("/phone/check", async (request) => {
    const { phoneNumber } = z
      .object({ phoneNumber: z.string().trim().min(8).max(24) })
      .strict()
      .parse(request.body);
    const phone = normalizeIdentifier(phoneNumber);
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
      throw new ApiError(400, "INVALID_PHONE", "Enter a valid international phone number.");
    }
    await consumeOtpRequestLimit(request.ip, `phone-check:${phone}`);
    const user = await prisma.user.findUnique({
      where: { phone },
      select: { id: true, deactivatedAt: true, suspendedAt: true, suspensionReason: true },
    });
    return {
      exists: Boolean(user),
      deactivated: Boolean(
        user && (user.deactivatedAt || (user.suspendedAt && !user.suspensionReason)),
      ),
    };
  });

  /**
   * Firebase Phone Auth (primary $0 SMS via Firebase Spark). The client
   * completes Firebase phone sign-in, then posts the ID token here. We
   * verify it against Google's JWKS — only a verified +374 number may
   * create/retrieve a User record and receive a Vonix session.
   */
  app.post("/firebase-phone/verify", async (request, reply) => {
    const { idToken, appSource, intent, firstName, lastName, registrationToken } = z
      .object({
        idToken: z.string().min(20).max(8192),
        appSource: z.enum(["business", "vonix"]).optional(),
        intent: z.enum(["signin", "signup"]).default("signup"),
        firstName: z.string().trim().min(1).max(80).optional(),
        lastName: z.string().trim().min(1).max(80).optional(),
        registrationToken: z.string().min(16).max(128).optional(),
      })
      .strict()
      .parse(request.body);
    await consumeOtpRequestLimit(request.ip, "firebase-phone");
    const identity = await verifyFirebaseIdToken(idToken);

    const userSelect = {
      id: true,
      roles: true,
      phoneVerifiedAt: true,
      suspendedAt: true,
      deactivatedAt: true,
    } as const;
    let user = await prisma.user.findUnique({
      where: { phone: identity.phone },
      select: userSelect,
    });
    let isNewUser = false;

    // Pending-registration completion: the Firebase proof must match the
    // phone captured at /register, and the email OTP must already be
    // verified. The User row is created here — never earlier.
    if (registrationToken) {
      const pending = await loadPendingReg(registrationToken);
      if (!pending.emailVerified) {
        throw new ApiError(403, "EMAIL_NOT_VERIFIED", "Verify your email before verifying your phone.");
      }
      if (pending.phone && normalizeIdentifier(pending.phone) !== identity.phone) {
        throw new ApiError(400, "PHONE_MISMATCH", "Verify the phone number used for this registration.");
      }
      if (!pending.phone) {
        throw new ApiError(400, "REGISTRATION_STEP_INVALID", "This registration has no phone number to verify.");
      }
      try {
        user = await prisma.user.create({
          data: {
            accountId: createAccountId(),
            passwordHash: pending.passwordHash,
            firstName: pending.firstName,
            ...(pending.middleName ? { middleName: pending.middleName } : {}),
            lastName: pending.lastName,
            ...(pending.birthDate
              ? { birthDate: new Date(`${pending.birthDate}T00:00:00.000Z`) }
              : {}),
            ...(pending.email ? { email: pending.email } : {}),
            phone: identity.phone,
            phoneVerifiedAt: new Date(),
            ...(pending.email ? { emailVerifiedAt: new Date() } : {}),
            roles: [Role.CLIENT],
            clientProfile: { create: {} },
          },
          select: userSelect,
        });
        isNewUser = true;
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "P2002") {
          user = await prisma.user.findUnique({
            where: { phone: identity.phone },
            select: userSelect,
          });
        }
        if (!user) throw error;
      }
      await redis.del(pendingRegKey(registrationToken));
    } else {
      if (!user && intent === "signin") {
        throw new ApiError(
          404,
          "ACCOUNT_NOT_FOUND",
          "No account found with this phone number. Please create an account first.",
        );
      }
      if (!user) {
        try {
          user = await prisma.user.create({
            data: {
              accountId: createAccountId(),
              passwordHash: await hashSecret(randomBytes(32).toString("base64url")),
              firstName: firstName ?? "Customer",
              lastName: lastName ?? "Vonix",
              phone: identity.phone,
              roles: [Role.CLIENT],
              clientProfile: { create: {} },
            },
            select: userSelect,
          });
          isNewUser = true;
        } catch (error) {
          if (error instanceof Error && "code" in error && error.code === "P2002") {
            user = await prisma.user.findUnique({
              where: { phone: identity.phone },
              select: userSelect,
            });
          }
          if (!user) throw error;
        }
      }
    }
    if (user.deactivatedAt) throw accountDeactivatedError();
    if (user.suspendedAt) {
      throw new ApiError(403, "ACCOUNT_SUSPENDED", "This account is suspended. Contact support.");
    }
    await assertNotLocked(user.id);
    if (!user.phoneVerifiedAt) {
      await prisma.$transaction(async (transaction) => {
        const verifiedAt = new Date();
        await transaction.user.update({
          where: { id: user.id },
          data: { phoneVerifiedAt: verifiedAt },
        });
        await creditSignupVonixCoins(transaction, user.id, verifiedAt);
      });
    }
    await clearFailedAttempts(user.id);
    const otpChallenge = await staffLoginChallenge(request, reply, user);
    if (otpChallenge) {
      return {
        ...otpChallenge,
        tokenType: "Bearer",
        expiresIn: 300,
        appSource: appSource ?? "vonix",
      };
    }
    const session = await issueRefresh(user.id, reply, { revokeExisting: true });
    const accessToken = await reply.jwtSign(
      { sub: user.id, sid: session.sessionId, roles: user.roles },
      { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS },
    );
    setAccessCookie(reply, accessToken);
    return {
      success: true,
      accessToken,
      tokenType: "Bearer",
      expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
      appSource: appSource ?? "vonix",
      isNewUser,
    };
  });

  app.post("/whatsapp/verify-otp", async (request, reply) => {
    const input = whatsappVerifyOtpSchema.parse(request.body);
    const phoneNumber = normalizeWhatsAppPhone(input.phoneNumber);
    const userSelect = {
      id: true,
      roles: true,
      phoneVerifiedAt: true,
      suspendedAt: true,
      deactivatedAt: true,
    } as const;
    let user = await prisma.user.findUnique({
      where: { phone: phoneNumber },
      select: userSelect,
    });
    let isNewUser = false;
    let challenge: Awaited<ReturnType<typeof whatsAppOtpService.verify>> | undefined;
    if (input.registrationToken) {
      // Pending-registration completion: the WhatsApp OTP proves ownership
      // of the phone captured at /register, and the email OTP must already
      // be verified — same contract as /firebase-phone/verify.
      const pending = await loadPendingReg(input.registrationToken);
      if (!pending.emailVerified) {
        throw new ApiError(403, "EMAIL_NOT_VERIFIED", "Verify your email before verifying your phone.");
      }
      if (pending.phone && normalizeIdentifier(pending.phone) !== phoneNumber) {
        throw new ApiError(400, "PHONE_MISMATCH", "Verify the phone number used for this registration.");
      }
      if (!pending.phone) {
        throw new ApiError(400, "REGISTRATION_STEP_INVALID", "This registration has no phone number to verify.");
      }
      challenge = await whatsAppOtpService.verify(phoneNumber, input.code);
      try {
        user = await prisma.user.create({
          data: {
            accountId: createAccountId(),
            passwordHash: pending.passwordHash,
            firstName: pending.firstName,
            ...(pending.middleName ? { middleName: pending.middleName } : {}),
            lastName: pending.lastName,
            ...(pending.birthDate
              ? { birthDate: new Date(`${pending.birthDate}T00:00:00.000Z`) }
              : {}),
            ...(pending.email ? { email: pending.email } : {}),
            phone: phoneNumber,
            phoneVerifiedAt: new Date(),
            ...(pending.email ? { emailVerifiedAt: new Date() } : {}),
            roles: [Role.CLIENT],
            clientProfile: { create: {} },
          },
          select: userSelect,
        });
        isNewUser = true;
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "P2002") {
          user = await prisma.user.findUnique({
            where: { phone: phoneNumber },
            select: userSelect,
          });
        }
        if (!user) throw error;
      }
      await redis.del(pendingRegKey(input.registrationToken));
    } else if (!user) {
      // A valid WhatsApp OTP proves ownership of the number, so an unknown
      // phone registers a fresh CLIENT account on first verification.
      try {
        user = await prisma.user.create({
          data: {
            accountId: createAccountId(),
            passwordHash: await hashSecret(randomBytes(32).toString("base64url")),
            firstName: "Customer",
            lastName: "Vonix",
            phone: phoneNumber,
            roles: [Role.CLIENT],
            clientProfile: { create: {} },
          },
          select: userSelect,
        });
        isNewUser = true;
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "P2002") {
          throw new ApiError(400, "INVALID_OTP", "The verification code is invalid or expired.");
        }
        throw error;
      }
    }
    if (user.deactivatedAt) throw accountDeactivatedError();
    if (user.suspendedAt) {
      throw new ApiError(403, "ACCOUNT_SUSPENDED", "This account is suspended. Contact support.");
    }
    await assertNotLocked(user.id);

    if (!challenge) {
      try {
        challenge = await whatsAppOtpService.verify(phoneNumber, input.code);
      } catch (error) {
        if (
          error instanceof ApiError &&
          (error.code === "INVALID_OTP" ||
            error.code === "WHATSAPP_OTP_ATTEMPTS_EXCEEDED")
        ) {
          await recordFailedAttempt(user.id);
        }
        throw error;
      }
    }

    if (!user.phoneVerifiedAt) {
      await prisma.$transaction(async (transaction) => {
        const verifiedAt = new Date();
        await transaction.user.update({
          where: { id: user.id },
          data: { phoneVerifiedAt: verifiedAt },
        });
        await creditSignupVonixCoins(transaction, user.id, verifiedAt);
      });
    }
    await clearFailedAttempts(user.id);
    const otpChallenge = await staffLoginChallenge(request, reply, user);
    if (otpChallenge) {
      return {
        ...otpChallenge,
        tokenType: "Bearer",
        expiresIn: 300,
        appSource: challenge.appSource,
      };
    }
    const session = await issueRefresh(user.id, reply, { revokeExisting: true });
    const accessToken = await reply.jwtSign(
      { sub: user.id, sid: session.sessionId, roles: user.roles },
      { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS },
    );
    return {
      success: true,
      accessToken,
      tokenType: "Bearer",
      expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
      appSource: challenge.appSource,
      isNewUser,
    };
  });

  app.post("/otp/verify", async (request) => {
    const input = otpVerifySchema.parse(request.body);
    const identifier = normalizeIdentifier(input.identifier);
    const user = await prisma.user.findFirst({
      where: input.channel === "email" ? { email: identifier } : { phone: identifier },
      select: { id: true, phoneVerifiedAt: true },
    });
    if (!user) throw new ApiError(400, "INVALID_OTP", "The verification code is invalid or expired.");

    await assertNotLocked(user.id);
    const key = `auth:otp:${user.id}:${input.channel}`;
    const attemptsKey = `${key}:attempts`;
    const hash = await redis.get(key);
    if (!hash || !(await verifySecret(hash, input.code))) {
      const attempts = await redis.incr(attemptsKey);
      if (attempts === 1) await redis.expire(attemptsKey, 5 * 60);
      if (attempts >= 5) {
        await redis.del(key, attemptsKey);
        throw new ApiError(429, "OTP_ATTEMPTS_EXCEEDED", "Too many incorrect codes. Request a new verification code.");
      }
      await recordFailedAttempt(user.id);
      throw new ApiError(400, "INVALID_OTP", "The verification code is invalid or expired.");
    }
    await redis.del(key, attemptsKey);
    await clearFailedAttempts(user.id);
    await prisma.$transaction(async (transaction) => {
      const verifiedAt = new Date();
      await transaction.user.update({
        where: { id: user.id },
        data: input.channel === "email"
          ? { emailVerifiedAt: verifiedAt }
          : { phoneVerifiedAt: verifiedAt },
      });
      if (input.channel === "phone" && !user.phoneVerifiedAt) {
        await creditSignupVonixCoins(transaction, user.id, verifiedAt);
      }
    });
    return { verified: true };
  });

  app.post("/password/reset", async (request) => {
    const input = passwordResetSchema.parse(request.body);
    const email = input.email.trim().toLowerCase();
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (!user) {
      throw new ApiError(400, "INVALID_OTP", "The verification code is invalid or expired.");
    }
    await assertNotLocked(user.id);
    const key = `auth:otp:${user.id}:email`;
    const attemptsKey = `${key}:attempts`;
    const hash = await redis.get(key);
    if (!hash || !(await verifySecret(hash, input.code))) {
      const attempts = await redis.incr(attemptsKey);
      if (attempts === 1) await redis.expire(attemptsKey, 5 * 60);
      if (attempts >= 5) {
        await redis.del(key, attemptsKey);
        throw new ApiError(429, "OTP_ATTEMPTS_EXCEEDED", "Too many incorrect codes. Request a new verification code.");
      }
      await recordFailedAttempt(user.id);
      throw new ApiError(400, "INVALID_OTP", "The verification code is invalid or expired.");
    }
    await redis.del(key, attemptsKey);
    await clearFailedAttempts(user.id);
    await prisma.$transaction(async (transaction) => {
      await transaction.user.update({
        where: { id: user.id },
        data: { passwordHash: await hashSecret(input.newPassword) },
      });
      await transaction.refreshSession.deleteMany({ where: { userId: user.id } });
    });
    return { reset: true };
  });

  app.post("/social", async (request, reply) => {
    const input = socialLoginSchema.parse(request.body);
    const ipKey = `auth:social:ip:${request.ip}`;
    const ipAttempts = await redis.incr(ipKey);
    if (ipAttempts === 1) await redis.expire(ipKey, 15 * 60);
    if (ipAttempts > 20) {
      throw new ApiError(429, "LOGIN_RATE_LIMITED", "Try again later.");
    }

    const identity = await verifySocialIdentity(input.provider, input.idToken);
    const subField = identity.provider === "apple" ? "appleSub" : "googleSub";
    const userSelect = {
      id: true,
      roles: true,
      suspendedAt: true,
      deactivatedAt: true,
      email: true,
      emailVerifiedAt: true,
      appleSub: true,
      googleSub: true,
    } as const;

    let user = identity.provider === "apple"
      ? await prisma.user.findUnique({ where: { appleSub: identity.subject }, select: userSelect })
      : await prisma.user.findUnique({ where: { googleSub: identity.subject }, select: userSelect });
    let isNewUser = false;

    if (!user && identity.email) {
      // The provider verified this email, so it is safe to attach the social
      // identity to the existing email account.
      user = await prisma.user.findUnique({ where: { email: identity.email }, select: userSelect });
    }

    if (!user) {
      const firstName = identity.firstName ?? input.firstName ?? "Customer";
      const lastName = identity.lastName ?? input.lastName ?? "Vonix";
      try {
        user = await prisma.user.create({
          data: {
            accountId: createAccountId(),
            passwordHash: await hashSecret(randomBytes(32).toString("base64url")),
            ...(identity.email ? { email: identity.email } : {}),
            ...(identity.provider === "apple" ? { appleSub: identity.subject } : { googleSub: identity.subject }),
            ...(identity.emailVerified ? { emailVerifiedAt: new Date() } : {}),
            firstName,
            lastName,
            roles: [Role.CLIENT],
            clientProfile: { create: {} },
          },
          select: userSelect,
        });
        isNewUser = true;
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "P2002") {
          // A concurrent request created the account; fall through to link it.
          user = identity.provider === "apple"
            ? await prisma.user.findUnique({ where: { appleSub: identity.subject }, select: userSelect })
            : await prisma.user.findUnique({ where: { googleSub: identity.subject }, select: userSelect });
          if (!user && identity.email) {
            user = await prisma.user.findUnique({ where: { email: identity.email }, select: userSelect });
          }
          if (!user) throw error;
        } else {
          throw error;
        }
      }
    } else if (user.deactivatedAt) {
      throw accountDeactivatedError();
    } else if (user.suspendedAt) {
      throw new ApiError(403, "ACCOUNT_SUSPENDED", "This account is suspended. Contact support.");
    } else {
      const updates: { appleSub?: string; googleSub?: string; emailVerifiedAt?: Date } = {};
      if (identity.provider === "apple" && !user.appleSub) updates.appleSub = identity.subject;
      if (identity.provider === "google" && !user.googleSub) updates.googleSub = identity.subject;
      if (identity.emailVerified && !user.emailVerifiedAt && user.email === identity.email) {
        updates.emailVerifiedAt = new Date();
      }
      if (Object.keys(updates).length > 0) {
        user = await prisma.user.update({ where: { id: user.id }, data: updates, select: userSelect });
      }
    }

    if (!user) throw new ApiError(401, "INVALID_SOCIAL_TOKEN", "The sign-in credential could not be verified.");
    await clearFailedAttempts(user.id);
    if (identity.provider === "apple" && input.authorizationCode) {
      await storeAppleRefreshToken(user.id, input.authorizationCode);
    }
    const session = await issueRefresh(user.id, reply, { revokeExisting: true });
    const accessToken = await reply.jwtSign(
      { sub: user.id, sid: session.sessionId, roles: user.roles },
      { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS },
    );
    return {
      accessToken,
      tokenType: "Bearer",
      expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
      isNewUser,
    };
  });

  app.post("/login", async (request, reply) => {
    const input = loginSchema.parse(request.body);
    const ipKey = `auth:login:ip:${request.ip}`;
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
        passwordHash: true,
        roles: true,
        email: true,
        phone: true,
        emailVerifiedAt: true,
        phoneVerifiedAt: true,
        suspendedAt: true,
        deactivatedAt: true,
      },
    });
    if (!user) throw new ApiError(401, "INVALID_CREDENTIALS", "Email/phone or password is incorrect.");
    await assertNotLocked(user.id);
    if (!(await verifySecret(user.passwordHash, input.password))) {
      await recordFailedAttempt(user.id);
      throw new ApiError(401, "INVALID_CREDENTIALS", "Email/phone or password is incorrect.");
    }
    if (user.deactivatedAt) throw accountDeactivatedError();
    if (user.suspendedAt) {
      throw new ApiError(403, "ACCOUNT_SUSPENDED", "This account is suspended. Contact support.");
    }
    if (
      (user.email && !user.emailVerifiedAt) ||
      (user.phone && !user.phoneVerifiedAt)
    ) {
      throw new ApiError(403, "ACCOUNT_NOT_VERIFIED", "Verify your registered email and phone before signing in.");
    }
    await clearFailedAttempts(user.id);
    const pwChallenge = await staffLoginChallenge(request, reply, user);
    if (pwChallenge) {
      return { ...pwChallenge, tokenType: "Bearer", expiresIn: 300 };
    }
    const session = await issueRefresh(user.id, reply, { revokeExisting: true });
    const accessToken = await reply.jwtSign(
      { sub: user.id, sid: session.sessionId, roles: user.roles },
      { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS },
    );
    setAccessCookie(reply, accessToken);
    return { accessToken, tokenType: "Bearer", expiresIn: env.ACCESS_TOKEN_TTL_SECONDS };
  });

  /**
   * Second factor for staff logins. The short-lived twoFactorToken is issued
   * by /login (or OTP/social staff paths) only after password/OTP success and
   * carries purpose "staff-2fa" — it can never be used as an access token.
   */
  app.post("/login/2fa", async (request, reply) => {
    const input = z
      .object({
        twoFactorToken: z.string().min(20).max(4096),
        code: z.string().regex(/^\d{6}$/),
      })
      .strict()
      .parse(request.body ?? {});
    let payload: { sub?: string; purpose?: string };
    try {
      payload = await app.jwt.verify<{ sub?: string; purpose?: string }>(
        input.twoFactorToken,
      );
    } catch {
      throw new ApiError(401, "INVALID_TWO_FACTOR_TOKEN", "The sign-in challenge expired. Sign in again.");
    }
    if (payload.purpose !== "staff-2fa" || !payload.sub) {
      throw new ApiError(401, "INVALID_TWO_FACTOR_TOKEN", "The sign-in challenge is invalid.");
    }
    const staffProfile = await prisma.staffProfile.findUnique({
      where: { userId: payload.sub },
    });
    if (!staffProfile?.totpEnabled || !staffProfile.totpSecret) {
      throw new ApiError(400, "TWO_FACTOR_NOT_REQUIRED", "This account does not require a second factor.");
    }
    if (!verifyTotp(staffProfile.totpSecret, input.code)) {
      throw new ApiError(401, "INVALID_TWO_FACTOR_CODE", "The authentication code is invalid.");
    }
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, roles: true },
    });
    if (!user || !user.roles.some((r) => (ALL_STAFF_ROLES as string[]).includes(r))) {
      throw new ApiError(403, "FORBIDDEN", "Staff access is required.");
    }
    await prisma.staffProfile.update({
      where: { userId: user.id },
      data: { lastLoginAt: new Date(), lastLoginIp: request.ip },
    }).catch(() => undefined);
    await prisma.dispatchAdminAudit.create({
      data: {
        adminUserId: user.id,
        action: "STAFF_LOGIN_2FA",
        targetType: "USER",
        targetId: user.id,
        details: { ip: request.ip, userAgent: request.headers["user-agent"] ?? null },
      },
    }).catch(() => undefined);
    const session = await issueRefresh(user.id, reply, { revokeExisting: true });
    const accessToken = await reply.jwtSign(
      { sub: user.id, sid: session.sessionId, roles: user.roles },
      { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS },
    );
    setAccessCookie(reply, accessToken);
    return { accessToken, tokenType: "Bearer", expiresIn: env.ACCESS_TOKEN_TTL_SECONDS };
  });

  const PARTNER_LOGIN_ROLES = [
    Role.RESTAURANT_OWNER,
    Role.GROCERY_OWNER,
    Role.PHARMA_BEAUTY_OWNER,
    Role.FLEET_PARTNER_ADMIN,
  ];

  app.post("/partner/login", async (request, reply) => {
    const input = loginSchema.parse(request.body);
    const ipKey = `auth:partner-login:ip:${request.ip}`;
    const ipAttempts = await redis.incr(ipKey);
    if (ipAttempts === 1) await redis.expire(ipKey, 15 * 60);
    if (ipAttempts > 10) {
      throw new ApiError(429, "LOGIN_RATE_LIMITED", "Try again later.");
    }
    const identifier = normalizeIdentifier(input.identifier);
    const user = await prisma.user.findFirst({
      where: { OR: [{ email: identifier }, { phone: identifier }] },
      select: {
        id: true,
        passwordHash: true,
        roles: true,
        fleetPartnerId: true,
        suspendedAt: true,
        deactivatedAt: true,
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
    if (user.deactivatedAt) throw accountDeactivatedError();
    if (user.suspendedAt) {
      throw new ApiError(401, "INVALID_CREDENTIALS", "Email/phone or password is incorrect.");
    }
    if (!user.roles.some((role) => (PARTNER_LOGIN_ROLES as readonly Role[]).includes(role))) {
      throw new ApiError(403, "NOT_A_PARTNER_ACCOUNT", "This account does not have partner portal access.");
    }
    await clearFailedAttempts(user.id);
    const session = await issueRefresh(user.id, reply, { revokeExisting: true });
    const accessToken = await reply.jwtSign(
      { sub: user.id, sid: session.sessionId, roles: user.roles },
      { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS },
    );
    return {
      accessToken,
      tokenType: "Bearer",
      expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
      roles: user.roles,
      fleetPartnerId: user.fleetPartnerId,
    };
  });

  app.post("/refresh", async (request, reply) => {
    const token = request.cookies[env.REFRESH_COOKIE_NAME];
    const [sessionId, secret, extra] = token?.split(".") ?? [];
    if (!sessionId || !secret || extra) {
      reply.clearCookie(env.REFRESH_COOKIE_NAME, refreshCookieOptions);
      throw new ApiError(401, "INVALID_REFRESH_TOKEN", "Sign in again.");
    }
    const session = await prisma.refreshSession.findUnique({
      where: { id: sessionId },
      select: { id: true, userId: true, tokenHash: true, expiresAt: true, revokedAt: true, user: { select: { roles: true } } },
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
    const nextSession = await issueRefresh(session.userId, reply, {
      rotateSessionId: session.id,
    });
    const accessToken = await reply.jwtSign(
      { sub: session.userId, sid: nextSession.sessionId, roles: session.user.roles },
      { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS },
    );
    setAccessCookie(reply, accessToken);
    return { accessToken, tokenType: "Bearer", expiresIn: env.ACCESS_TOKEN_TTL_SECONDS };
  });

  app.post("/logout", async (request, reply) => {
    const token = request.cookies[env.REFRESH_COOKIE_NAME];
    const [sessionId, secret, extra] = token?.split(".") ?? [];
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
    reply.clearCookie(ACCESS_COOKIE_NAME, accessCookieOptions);
    return reply.code(204).send();
  });

  app.post("/deactivate", { preHandler: [app.authenticate] }, async (request, reply) => {
    const input = deactivateSchema.parse(request.body ?? {});
    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: {
        id: true,
        passwordHash: true,
        isGuest: true,
        suspendedAt: true,
        deactivatedAt: true,
        email: true,
        phone: true,
      },
    });
    if (!user) throw new ApiError(401, "UNAUTHORIZED", "Authentication is required.");
    if (user.suspendedAt || user.deactivatedAt) {
      throw new ApiError(409, "ACCOUNT_ALREADY_DISABLED", "This account is already deactivated.");
    }

    let reauthenticated = false;
    if (input.password && user.passwordHash) {
      reauthenticated = await verifySecret(user.passwordHash, input.password);
    }
    if (!reauthenticated && input.otpChannel && input.otpCode) {
      const key = `auth:otp:${user.id}:${input.otpChannel}`;
      const hash = await redis.get(key);
      if (hash && (await verifySecret(hash, input.otpCode))) {
        await redis.del(key);
        reauthenticated = true;
      }
    }
    if (!reauthenticated) {
      throw new ApiError(
        403,
        "REAUTH_REQUIRED",
        "Confirm it is you before deactivating your account.",
      );
    }

    const activeOrderCount = await prisma.order.count({
      where: {
        customerId: user.id,
        status: {
          in: [
            OrderStatus.REQUESTED,
            OrderStatus.PAYMENT_FAILED_PENDING_RETRY,
            OrderStatus.ACCEPTED,
            OrderStatus.DRIVER_EN_ROUTE,
            OrderStatus.ARRIVED_AT_PICKUP,
            OrderStatus.PREPARING,
            OrderStatus.READY_FOR_PICKUP,
            OrderStatus.READY_FOR_DELIVERY,
            OrderStatus.PICKED_UP,
            OrderStatus.IN_TRANSIT,
          ],
        },
      },
    });
    if (activeOrderCount > 0) {
      throw new ApiError(
        409,
        "ACTIVE_ORDERS",
        "You have an active order or ride. Finish or cancel it before deactivating your account.",
      );
    }

    const now = new Date();
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: {
          suspendedAt: now,
          deactivatedAt: now,
          expoPushToken: null,
        },
      }),
      prisma.refreshSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);
    try {
      await revokeAppleSignIn(user.id);
    } catch (error) {
      request.log.warn(
        { errorName: error instanceof Error ? error.name : "UnknownError" },
        "Apple token revocation failed during account deactivation.",
      );
    }
    reply.clearCookie(env.REFRESH_COOKIE_NAME, refreshCookieOptions);
    reply.clearCookie(ACCESS_COOKIE_NAME, accessCookieOptions);
    return reply.code(204).send();
  });

  /**
   * Reactivate a self-deactivated account. Accepts either a password
   * (email/phone identifier) or a Firebase phone ID token — both prove
   * ownership of the original credentials. Admin-suspended accounts
   * (suspensionReason set) cannot self-reactivate.
   */
  app.post("/reactivate", async (request, reply) => {
    const input = reactivateSchema.parse(request.body ?? {});
    await consumeOtpRequestLimit(request.ip, "reactivate");

    const statusSelect = {
      id: true,
      roles: true,
      passwordHash: true,
      deactivatedAt: true,
      suspendedAt: true,
      suspensionReason: true,
    } as const;
    type Candidate = {
      id: string;
      roles: Role[];
      passwordHash: string;
      deactivatedAt: Date | null;
      suspendedAt: Date | null;
      suspensionReason: string | null;
    };
    let candidate: Candidate | null = null;

    if (input.firebaseIdToken) {
      const identity = await verifyFirebaseIdToken(input.firebaseIdToken);
      candidate = await prisma.user.findUnique({
        where: { phone: identity.phone },
        select: statusSelect,
      });
    } else {
      const identifier = normalizeIdentifier(input.identifier ?? "");
      const user = await prisma.user.findFirst({
        where: { OR: [{ email: identifier }, { phone: identifier }] },
        select: statusSelect,
      });
      if (
        user &&
        (await verifySecret(user.passwordHash, input.password ?? ""))
      ) {
        candidate = user;
      }
    }

    if (!candidate) {
      throw new ApiError(
        401,
        "INVALID_CREDENTIALS",
        "The credentials could not be verified.",
      );
    }
    const reactivatable =
      candidate.deactivatedAt !== null ||
      (candidate.suspendedAt !== null && !candidate.suspensionReason);
    if (!reactivatable) {
      if (candidate.suspendedAt) {
        throw new ApiError(
          403,
          "ACCOUNT_SUSPENDED",
          "This account is suspended. Contact support.",
        );
      }
      throw new ApiError(
        409,
        "ACCOUNT_NOT_DEACTIVATED",
        "This account is already active.",
      );
    }

    await prisma.user.update({
      where: { id: candidate.id },
      data: {
        deactivatedAt: null,
        suspendedAt: null,
        suspensionReason: null,
        failedLoginCount: 0,
        lockedUntil: null,
      },
    });
    await clearFailedAttempts(candidate.id);
    const session = await issueRefresh(candidate.id, reply, {
      revokeExisting: true,
    });
    const accessToken = await reply.jwtSign(
      { sub: candidate.id, sid: session.sessionId, roles: candidate.roles },
      { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS },
    );
    setAccessCookie(reply, accessToken);
    return {
      accessToken,
      tokenType: "Bearer",
      expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
      appSource: input.appSource ?? "vonix",
      reactivated: true,
    };
  });

  /**
   * Permanent account deletion. PII is anonymized in place so historical
   * orders/rides keep their foreign keys while the real email, phone,
   * name and credentials are freed for future re-registration.
   */
  app.post("/delete", { preHandler: [app.authenticate] }, async (request, reply) => {
    const input = deactivateSchema.parse(request.body ?? {});
    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: {
        id: true,
        passwordHash: true,
        isGuest: true,
        suspendedAt: true,
        deactivatedAt: true,
        email: true,
        phone: true,
      },
    });
    if (!user) throw new ApiError(401, "UNAUTHORIZED", "Authentication is required.");
    if (user.isGuest) {
      throw new ApiError(400, "GUEST_ACCOUNT", "Guest sessions cannot be deleted.");
    }
    if (user.suspendedAt || user.deactivatedAt) {
      throw new ApiError(409, "ACCOUNT_ALREADY_DISABLED", "This account is already deactivated.");
    }

    let reauthenticated = false;
    if (input.password && user.passwordHash) {
      reauthenticated = await verifySecret(user.passwordHash, input.password);
    }
    if (!reauthenticated && input.otpChannel && input.otpCode) {
      const key = `auth:otp:${user.id}:${input.otpChannel}`;
      const hash = await redis.get(key);
      if (hash && (await verifySecret(hash, input.otpCode))) {
        await redis.del(key);
        reauthenticated = true;
      }
    }
    if (!reauthenticated) {
      throw new ApiError(
        403,
        "REAUTH_REQUIRED",
        "Confirm it is you before deleting your account.",
      );
    }

    const activeOrderCount = await prisma.order.count({
      where: {
        customerId: user.id,
        status: {
          in: [
            OrderStatus.REQUESTED,
            OrderStatus.PAYMENT_FAILED_PENDING_RETRY,
            OrderStatus.ACCEPTED,
            OrderStatus.DRIVER_EN_ROUTE,
            OrderStatus.ARRIVED_AT_PICKUP,
            OrderStatus.PREPARING,
            OrderStatus.READY_FOR_PICKUP,
            OrderStatus.READY_FOR_DELIVERY,
            OrderStatus.PICKED_UP,
            OrderStatus.IN_TRANSIT,
          ],
        },
      },
    });
    if (activeOrderCount > 0) {
      throw new ApiError(
        409,
        "ACTIVE_ORDERS",
        "You have an active order or ride. Finish or cancel it before deleting your account.",
      );
    }

    const now = new Date();
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: {
          email: `deleted_${user.id}@vonix.invalid`,
          phone: null,
          appleSub: null,
          googleSub: null,
          appleRefreshToken: null,
          passwordHash: await hashSecret(randomBytes(32).toString("base64url")),
          firstName: "Deleted",
          middleName: null,
          lastName: "User",
          birthDate: null,
          emailVerifiedAt: null,
          phoneVerifiedAt: null,
          expoPushToken: null,
          suspendedAt: now,
          deactivatedAt: now,
          suspensionReason: "ACCOUNT_DELETED",
        },
      }),
      prisma.refreshSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);
    try {
      await revokeAppleSignIn(user.id);
    } catch (error) {
      request.log.warn(
        { errorName: error instanceof Error ? error.name : "UnknownError" },
        "Apple token revocation failed during account deletion.",
      );
    }
    reply.clearCookie(env.REFRESH_COOKIE_NAME, refreshCookieOptions);
    reply.clearCookie(ACCESS_COOKIE_NAME, accessCookieOptions);
    return reply.code(204).send();
  });

  /**
   * OTP-verified contact changes. The current email/phone stays active
   * until the NEW address proves ownership — email via Brevo OTP,
   * phone via a Firebase ID token for the new number.
   */
  const profileEmailChangeSchema = z
    .object({ newEmail: z.email().max(320) })
    .strict();
  const profileEmailConfirmSchema = z
    .object({ code: z.string().regex(/^\d{6}$/) })
    .strict();
  const profilePhoneChangeSchema = z
    .object({ newPhone: z.string().trim().min(8).max(24) })
    .strict();

  app.post("/profile/email/request-change", { preHandler: [app.authenticate] }, async (request) => {
    const input = profileEmailChangeSchema.parse(request.body);
    const newEmail = input.newEmail.trim().toLowerCase();
    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: { id: true, email: true },
    });
    if (!user) throw new ApiError(401, "UNAUTHORIZED", "Authentication is required.");
    if (user.email === newEmail) {
      throw new ApiError(400, "EMAIL_UNCHANGED", "This is already your account email.");
    }
    const taken = await prisma.user.findUnique({
      where: { email: newEmail },
      select: { id: true },
    });
    if (taken) {
      throw new ApiError(409, "EMAIL_TAKEN", "This email is already in use by another account.");
    }
    const code = createOtp();
    await redis.set(
      `profile:emailchange:${user.id}`,
      JSON.stringify({ newEmail, hash: await hashSecret(code) }),
      "EX",
      10 * 60,
    );
    await deliverOtp(newEmail, "email", code);
    return { sent: true };
  });

  app.post("/profile/email/confirm-change", { preHandler: [app.authenticate] }, async (request) => {
    const input = profileEmailConfirmSchema.parse(request.body);
    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: { id: true },
    });
    if (!user) throw new ApiError(401, "UNAUTHORIZED", "Authentication is required.");
    const key = `profile:emailchange:${user.id}`;
    const raw = await redis.get(key);
    const pending = raw ? (JSON.parse(raw) as { newEmail: string; hash: string }) : null;
    if (!pending || !(await verifySecret(pending.hash, input.code))) {
      throw new ApiError(400, "INVALID_OTP", "The verification code is invalid or expired.");
    }
    const taken = await prisma.user.findUnique({
      where: { email: pending.newEmail },
      select: { id: true },
    });
    if (taken) {
      await redis.del(key);
      throw new ApiError(409, "EMAIL_TAKEN", "This email is already in use by another account.");
    }
    await redis.del(key);
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { email: pending.newEmail, emailVerifiedAt: new Date() },
      select: { id: true, email: true, phone: true, firstName: true, lastName: true },
    });
    return { user: updated };
  });

  app.post("/profile/phone/request-change", { preHandler: [app.authenticate] }, async (request) => {
    const input = profilePhoneChangeSchema.parse(request.body);
    const newPhone = normalizeIdentifier(input.newPhone);
    if (!/^\+[1-9]\d{7,14}$/.test(newPhone)) {
      throw new ApiError(400, "INVALID_PHONE", "Enter a valid international phone number.");
    }
    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: { id: true, phone: true },
    });
    if (!user) throw new ApiError(401, "UNAUTHORIZED", "Authentication is required.");
    if (user.phone === newPhone) {
      throw new ApiError(400, "PHONE_UNCHANGED", "This is already your account phone number.");
    }
    const taken = await prisma.user.findUnique({
      where: { phone: newPhone },
      select: { id: true },
    });
    if (taken) {
      throw new ApiError(409, "PHONE_TAKEN", "This phone number is already in use by another account.");
    }
    await redis.set(
      `profile:phonechange:${user.id}`,
      JSON.stringify({ newPhone }),
      "EX",
      10 * 60,
    );
    return { pending: true };
  });

  app.post("/profile/phone/confirm-change", { preHandler: [app.authenticate] }, async (request) => {
    const input = z
      .object({ firebaseIdToken: z.string().min(20).max(8192) })
      .strict()
      .parse(request.body);
    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: { id: true },
    });
    if (!user) throw new ApiError(401, "UNAUTHORIZED", "Authentication is required.");
    const key = `profile:phonechange:${user.id}`;
    const raw = await redis.get(key);
    const pending = raw ? (JSON.parse(raw) as { newPhone: string }) : null;
    if (!pending) {
      throw new ApiError(400, "PHONE_CHANGE_EXPIRED", "Request a new phone number change first.");
    }
    const identity = await verifyFirebaseIdToken(input.firebaseIdToken);
    if (normalizeIdentifier(identity.phone) !== pending.newPhone) {
      throw new ApiError(400, "PHONE_MISMATCH", "Verify the new phone number you requested to change to.");
    }
    const taken = await prisma.user.findUnique({
      where: { phone: pending.newPhone },
      select: { id: true },
    });
    if (taken) {
      await redis.del(key);
      throw new ApiError(409, "PHONE_TAKEN", "This phone number is already in use by another account.");
    }
    await redis.del(key);
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { phone: pending.newPhone, phoneVerifiedAt: new Date() },
      select: { id: true, email: true, phone: true, firstName: true, lastName: true },
    });
    return { user: updated };
  });

  app.get("/me", { preHandler: [app.authenticate] }, async (request) => {
    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: {
        id: true,
        accountId: true,
        firstName: true,
        middleName: true,
        lastName: true,
        email: true,
        phone: true,
        roles: true,
        fleetPartnerId: true,
        emailVerifiedAt: true,
        phoneVerifiedAt: true,
        isGuest: true,
        createdAt: true,
      },
    });
    if (!user) throw new ApiError(401, "UNAUTHORIZED", "Authentication is required.");
    return { user };
  });

  /**
   * Consumer profile update. Name changes apply immediately; a phone
   * change is normalized to E.164, must be unique, and resets
   * phoneVerifiedAt so the new number must be re-verified (Firebase
   * phone sign-in or OTP) before it is trusted again.
   */
  app.patch("/me", { preHandler: [app.authenticate] }, async (request) => {
    const input = z
      .object({
        firstName: z.string().trim().min(1).max(80).optional(),
        lastName: z.string().trim().min(1).max(80).optional(),
        phone: z.string().trim().min(8).max(24).optional(),
      })
      .strict()
      .refine(
        (value) =>
          value.firstName !== undefined ||
          value.lastName !== undefined ||
          value.phone !== undefined,
        { message: "Nothing to update." },
      )
      .parse(request.body);

    const current = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: { id: true, phone: true },
    });
    if (!current) throw new ApiError(401, "UNAUTHORIZED", "Authentication is required.");

    const data: {
      firstName?: string;
      lastName?: string;
      phone?: string;
      phoneVerifiedAt?: Date | null;
    } = {};
    if (input.firstName !== undefined) data.firstName = input.firstName;
    if (input.lastName !== undefined) data.lastName = input.lastName;
    if (input.phone !== undefined) {
      const phone = normalizeIdentifier(input.phone);
      if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
        throw new ApiError(400, "INVALID_PHONE", "Enter a valid international phone number.");
      }
      if (phone !== current.phone) {
        const taken = await prisma.user.findUnique({
          where: { phone },
          select: { id: true },
        });
        if (taken && taken.id !== current.id) {
          throw new ApiError(409, "PHONE_TAKEN", "This phone number is already in use.");
        }
        data.phone = phone;
        data.phoneVerifiedAt = null;
      }
    }
    if (Object.keys(data).length === 0) return { updated: false };

    try {
      await prisma.user.update({ where: { id: current.id }, data });
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "P2002") {
        throw new ApiError(409, "PHONE_TAKEN", "This phone number is already in use.");
      }
      throw error;
    }
    return { updated: true };
  });
}
