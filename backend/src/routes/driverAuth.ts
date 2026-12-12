import { Role, VehicleType, VerificationStatus } from "@prisma/client";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createAccountId } from "../accountId.js";
import { env } from "../config.js";
import { prisma } from "../db.js";
import { ApiError, accountDeactivatedError } from "../errors.js";
import { redis } from "../redis.js";
import { verifyFirebaseIdToken } from "../firebaseAuth.js";
import { sessionMetadataFromRequest } from "../sessions.js";
import {
  assertNotLocked,
  clearFailedAttempts,
  consumeOtpRequestLimit,
  createOtp,
  createRefreshSecret,
  deliverOtp,
  DEVELOPMENT_OTP_CODE,
  hashOpaque,
  hashSecret,
  isDevelopmentPhoneOtpSandbox,
  normalizeIdentifier,
  verifySecret,
} from "../security.js";

const OTP_TTL_SECONDS = 5 * 60;
const otpKey = (phoneNumber: string) =>
  `driver:phone-otp:${hashOpaque(phoneNumber)}`;
const otpChallengeKey = (challengeId: string) =>
  `driver:phone-otp:cid:${challengeId}`;
const otpAttemptsKey = (phoneNumber: string) =>
  `driver:phone-otp:attempts:${hashOpaque(phoneNumber)}`;
const otpResendKey = (phoneNumber: string) =>
  `driver:phone-otp:resend:${hashOpaque(phoneNumber)}`;

const otpRequestSchema = z
  .object({ phoneNumber: z.string().trim().min(8).max(24) })
  .strict();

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

const otpVerifySchema = z
  .object({
    challengeId: z.uuid().optional(),
    code: z.string().regex(/^\d{6}$/).optional(),
    phoneNumber: z.string().trim().min(8).max(24).optional(),
    firebaseIdToken: z.string().min(20).max(8192).optional(),
  })
  .strict();

const onboardingSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    phoneNumber: z.string().trim().min(8).max(24),
    serviceInterest: z.enum(["taxi", "moped", "cargo"]),
  })
  .strict();

const SERVICE_ROLES = {
  taxi: { role: Role.RIDE_DRIVER, vehicleType: VehicleType.CAR },
  moped: { role: Role.MOPED_COURIER, vehicleType: VehicleType.MOPED },
  cargo: { role: Role.CARGO_DRIVER, vehicleType: VehicleType.VAN },
} as const;

function normalizePhone(value: string): string {
  const normalized = normalizeIdentifier(value);
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
    throw new ApiError(400, "INVALID_PHONE", "Enter a valid international phone number.");
  }
  return normalized;
}

async function issueDriverSession(
  reply: FastifyReply,
  user: { id: string; roles: Role[] },
  request?: FastifyRequest,
) {
  await clearFailedAttempts(user.id);
  const secret = createRefreshSecret();
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_SECONDS * 1000);
  const meta = request ? sessionMetadataFromRequest(request) : null;
  const session = await prisma.refreshSession.create({
    data: {
      userId: user.id,
      tokenHash: await hashSecret(secret),
      expiresAt,
      ...(meta?.deviceName ? { deviceName: meta.deviceName } : {}),
      ...(meta?.deviceModel ? { deviceModel: meta.deviceModel } : {}),
      ...(meta?.platform ? { platform: meta.platform } : {}),
      ...(meta?.osVersion ? { osVersion: meta.osVersion } : {}),
      ...(meta?.appVersion ? { appVersion: meta.appVersion } : {}),
      ...(meta?.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta?.locationLabel ? { locationLabel: meta.locationLabel } : {}),
    },
    select: { id: true },
  });
  const refreshToken = `${session.id}.${secret}`;
  const accessToken = await reply.jwtSign(
    { sub: user.id, sid: session.id, roles: user.roles },
    { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS },
  );
  return { accessToken, refreshToken };
}

/**
 * Driver auth endpoints consumed by the Vonix Business driver sign-in flow
 * (/v1/driver/auth/otp/*). Public — OTP proof is the credential.
 */
export async function driverAuthRoutes(app: FastifyInstance): Promise<void> {
  app.post("/otp/request", async (request) => {
    const input = otpRequestSchema.parse(request.body);
    const phoneNumber = normalizePhone(input.phoneNumber);
    await consumeOtpRequestLimit(request.ip, `driver:${phoneNumber}`);
    const cooldown = await redis.set(
      otpResendKey(phoneNumber),
      "1",
      "EX",
      60,
      "NX",
    );
    if (cooldown !== "OK") {
      throw new ApiError(429, "OTP_RESEND_WAIT", "Wait before requesting another code.");
    }

    const user = await prisma.user.findFirst({
      where: { phone: phoneNumber },
      select: { id: true },
    });
    if (!user) {
      await redis.del(otpResendKey(phoneNumber));
      throw new ApiError(401, "INVALID_CREDENTIALS", "Phone or verification code is incorrect.");
    }

    const sandbox = isDevelopmentPhoneOtpSandbox(phoneNumber);
    const code = sandbox ? DEVELOPMENT_OTP_CODE : createOtp();
    const challenge = {
      id: randomUUID(),
      hash: await hashSecret(code),
    };
    const key = otpKey(phoneNumber);
    const saved = await redis.set(key, JSON.stringify(challenge), "EX", OTP_TTL_SECONDS);
    if (saved !== "OK") {
      await redis.del(otpResendKey(phoneNumber));
      throw new ApiError(503, "OTP_UNAVAILABLE", "Could not start phone verification.");
    }
    await redis.set(otpChallengeKey(challenge.id), phoneNumber, "EX", OTP_TTL_SECONDS);
    // Production phone verification is Firebase Phone Auth on the client
    // ($0 Spark tier); only dev/test/sandbox flows deliver a code.
    if (env.NODE_ENV !== "production" || sandbox) {
      try {
        await deliverOtp(phoneNumber, "phone", code);
      } catch (cause) {
        await redis.del(key, otpChallengeKey(challenge.id), otpResendKey(phoneNumber));
        request.log.error(
          { code: cause instanceof ApiError ? cause.code : undefined },
          "Driver OTP delivery failed.",
        );
        throw cause;
      }
    }
    return {
      challengeId: challenge.id,
      expiresAt: new Date(Date.now() + OTP_TTL_SECONDS * 1000).toISOString(),
      provider: env.NODE_ENV === "production" && !sandbox ? "firebase" : "delivery",
      ...(sandbox ? { developmentCode: code } : {}),
    };
  });

  app.post("/otp/verify", async (request, reply) => {
    const input = otpVerifySchema.parse(request.body);
    if (input.firebaseIdToken) {
      // Firebase Phone Auth proof — the verified token must carry the same
      // E.164 number the client claims.
      if (!input.phoneNumber) {
        throw new ApiError(401, "INVALID_OTP", "The verification code is invalid or expired.");
      }
      const identity = await verifyFirebaseIdToken(input.firebaseIdToken);
      const firebasePhone = normalizePhone(identity.phone);
      if (firebasePhone !== normalizePhone(input.phoneNumber)) {
        throw new ApiError(401, "INVALID_OTP", "The verification code is invalid or expired.");
      }
      const firebaseUser = await prisma.user.findFirst({
        where: { phone: firebasePhone },
        select: { id: true, roles: true, phoneVerifiedAt: true, suspendedAt: true, deactivatedAt: true },
      });
      if (!firebaseUser) {
        throw new ApiError(401, "INVALID_CREDENTIALS", "Phone or verification code is incorrect.");
      }
      await assertNotLocked(firebaseUser.id);
      if (firebaseUser.deactivatedAt) throw accountDeactivatedError();
      if (firebaseUser.suspendedAt) {
        throw new ApiError(403, "ACCOUNT_SUSPENDED", "This account is suspended. Contact support.");
      }
      if (!firebaseUser.phoneVerifiedAt) {
        await prisma.user.update({
          where: { id: firebaseUser.id },
          data: { phoneVerifiedAt: new Date() },
        });
      }
      return issueDriverSession(reply, firebaseUser, request);
    }
    if (!input.challengeId || !input.code) {
      throw new ApiError(401, "INVALID_OTP", "The verification code is invalid or expired.");
    }
    const phoneNumber = await redis.get(otpChallengeKey(input.challengeId));
    if (!phoneNumber) {
      throw new ApiError(401, "INVALID_OTP", "The verification code is invalid or expired.");
    }
    const key = otpKey(phoneNumber);
    const rawChallenge = await redis.get(key);
    let challenge: { id: string; hash: string } | null = null;
    if (rawChallenge) {
      try {
        const parsed = z
          .object({ id: z.uuid(), hash: z.string().min(20) })
          .strict()
          .safeParse(JSON.parse(rawChallenge));
        if (parsed.success) challenge = parsed.data;
      } catch {
        challenge = null;
      }
    }
    if (!challenge || challenge.id !== input.challengeId) {
      throw new ApiError(401, "INVALID_OTP", "The verification code is invalid or expired.");
    }
    const attemptsKey = otpAttemptsKey(phoneNumber);
    const attempts = await redis.incr(attemptsKey);
    if (attempts === 1) await redis.expire(attemptsKey, OTP_TTL_SECONDS);
    if (attempts > 5) {
      await redis.del(key, otpChallengeKey(input.challengeId), attemptsKey);
      throw new ApiError(429, "OTP_ATTEMPTS_EXCEEDED", "Too many attempts. Request a new code.");
    }
    if (!(await verifySecret(challenge.hash, input.code))) {
      throw new ApiError(401, "INVALID_OTP", "The verification code is invalid or expired.");
    }

    const user = await prisma.user.findFirst({
      where: { phone: phoneNumber },
      select: { id: true, roles: true, phoneVerifiedAt: true, suspendedAt: true, deactivatedAt: true },
    });
    if (!user) {
      throw new ApiError(401, "INVALID_CREDENTIALS", "Phone or verification code is incorrect.");
    }
    await assertNotLocked(user.id);
    if (user.deactivatedAt) throw accountDeactivatedError();
    if (user.suspendedAt) {
      throw new ApiError(403, "ACCOUNT_SUSPENDED", "This account is suspended. Contact support.");
    }
    if (!user.phoneVerifiedAt) {
      await prisma.user.update({
        where: { id: user.id },
        data: { phoneVerifiedAt: new Date() },
      });
    }
    await redis.del(key, otpChallengeKey(input.challengeId), attemptsKey, otpResendKey(phoneNumber));
    return issueDriverSession(reply, user, request);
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
      `driver:reset:${normalizeIdentifier(input.phoneNumber)}`,
    );
    const identity = await verifyFirebaseIdToken(input.firebaseIdToken);
    const phoneNumber = normalizePhone(identity.phone);
    if (phoneNumber !== normalizePhone(input.phoneNumber)) {
      throw new ApiError(401, "INVALID_OTP", "The verification code is invalid or expired.");
    }
    const driverRoles: Role[] = [
      Role.RIDE_DRIVER,
      Role.MOPED_COURIER,
      Role.CARGO_DRIVER,
    ];
    const user = await prisma.user.findFirst({
      where: { phone: phoneNumber },
      select: { id: true, roles: true },
    });
    if (!user || !user.roles.some((role) => driverRoles.includes(role))) {
      throw new ApiError(
        404,
        "ACCOUNT_NOT_FOUND",
        "No driver account found with this phone number.",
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
}

/** POST /v1/driver/onboarding — driver application intake. */
export async function driverOnboardingRoutes(app: FastifyInstance): Promise<void> {
  app.post("/onboarding", async (request) => {
    const input = onboardingSchema.parse(request.body);
    const phoneNumber = normalizePhone(input.phoneNumber);
    await consumeOtpRequestLimit(request.ip, `driver-onboard:${phoneNumber}`);
    const mapping = SERVICE_ROLES[input.serviceInterest];
    const nameParts = input.name.trim().split(/\s+/);
    const firstName = nameParts[0] ?? input.name.trim();
    const lastName = nameParts.slice(1).join(" ") || "-";

    const existing = await prisma.user.findFirst({
      where: { phone: phoneNumber },
      select: { id: true },
    });
    let driverProfileId: string;
    if (existing) {
      const profile = await prisma.driverProfile.upsert({
        where: { userId: existing.id },
        update: {},
        create: {
          userId: existing.id,
          vehicleType: mapping.vehicleType,
          verificationStatus: VerificationStatus.PENDING_REVIEW,
        },
        select: { id: true },
      });
      driverProfileId = profile.id;
    } else {
      const user = await prisma.user.create({
        data: {
          accountId: createAccountId(),
          phone: phoneNumber,
          passwordHash: await hashSecret(randomUUID()),
          firstName,
          lastName,
          roles: [mapping.role],
        },
        select: { id: true },
      });
      const profile = await prisma.driverProfile.create({
        data: {
          userId: user.id,
          vehicleType: mapping.vehicleType,
          verificationStatus: VerificationStatus.PENDING_REVIEW,
        },
        select: { id: true },
      });
      driverProfileId = profile.id;
    }
    return { applicationId: driverProfileId, status: "received" as const };
  });
}
