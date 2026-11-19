import { randomInt } from "node:crypto";
import { z } from "zod";
import { ApiError } from "./errors.js";
import { hashOpaque, hashSecret, verifySecret } from "./security.js";
import type {
  WhatsAppAppSource,
  WhatsAppProviderName,
} from "./whatsapp.js";

export const WHATSAPP_OTP_TTL_SECONDS = 5 * 60;
export const WHATSAPP_OTP_COOLDOWN_SECONDS = 60;
const maxVerificationAttempts = 5;

const challengeSchema = z.object({
  codeHash: z.string().min(20),
  appSource: z.enum(["business", "vonix"]),
}).strict();

export interface WhatsAppOtpCache {
  get(key: string): Promise<string | null>;
  set(
    key: string,
    value: string,
    ttlSeconds: number,
    onlyIfAbsent?: boolean,
  ): Promise<boolean>;
  delete(...keys: string[]): Promise<void>;
  incrementWithExpiry(key: string, ttlSeconds: number): Promise<number>;
  compareAndDelete(key: string, expectedValue: string): Promise<boolean>;
}

export type WhatsAppOtpServiceDependencies = {
  cache: WhatsAppOtpCache;
  hash: (value: string) => Promise<string>;
  verify: (hash: string, value: string) => Promise<boolean>;
  deliver: (
    phoneNumber: string,
    appSource: WhatsAppAppSource,
    code: string,
  ) => Promise<WhatsAppProviderName>;
  generateCode: () => string;
};

export function normalizeWhatsAppPhone(phoneNumber: string): string {
  const compact = phoneNumber.trim().replace(/[\s().-]/g, "");
  let e164: string;

  if (/^\+[1-9]\d{7,14}$/.test(compact)) {
    e164 = compact;
  } else if (/^00[1-9]\d{7,14}$/.test(compact)) {
    e164 = `+${compact.slice(2)}`;
  } else if (/^374\d{8}$/.test(compact)) {
    e164 = `+${compact}`;
  } else if (/^0\d{8}$/.test(compact)) {
    e164 = `+374${compact.slice(1)}`;
  } else if (/^[1-9]\d{7}$/.test(compact)) {
    e164 = `+374${compact}`;
  } else if (/^[1-9]\d{7,14}$/.test(compact)) {
    e164 = `+${compact}`;
  } else {
    throw new ApiError(
      400,
      "INVALID_PHONE",
      "Enter a valid phone number in E.164 format, or an Armenian local number.",
    );
  }

  return e164;
}

export function createWhatsAppOtpService(
  dependencies: WhatsAppOtpServiceDependencies,
) {
  const otpKey = (phoneNumber: string) =>
    `auth:whatsapp:otp:${hashOpaque(phoneNumber)}`;
  const cooldownKey = (phoneNumber: string) =>
    `auth:whatsapp:cooldown:${hashOpaque(phoneNumber)}`;
  const attemptsKey = (phoneNumber: string) =>
    `auth:whatsapp:attempts:${hashOpaque(phoneNumber)}`;

  return {
    async send(phoneNumberInput: string, appSource: WhatsAppAppSource) {
      const phoneNumber = normalizeWhatsAppPhone(phoneNumberInput);
      const sentCooldown = await dependencies.cache.set(
        cooldownKey(phoneNumber),
        "1",
        WHATSAPP_OTP_COOLDOWN_SECONDS,
        true,
      );
      if (!sentCooldown) {
        throw new ApiError(
          429,
          "WHATSAPP_OTP_COOLDOWN",
          "Wait before requesting another verification code.",
        );
      }

      const code = dependencies.generateCode();
      if (!/^\d{6}$/.test(code)) {
        await dependencies.cache.delete(cooldownKey(phoneNumber));
        throw new Error("WhatsApp OTP generator returned an invalid code.");
      }

      let serializedChallenge: string | undefined;
      try {
        serializedChallenge = JSON.stringify({
          codeHash: await dependencies.hash(code),
          appSource,
        });
        const stored = await dependencies.cache.set(
          otpKey(phoneNumber),
          serializedChallenge,
          WHATSAPP_OTP_TTL_SECONDS,
        );
        if (!stored) {
          throw new ApiError(
            503,
            "WHATSAPP_OTP_STORAGE_UNAVAILABLE",
            "Could not store the verification request. Try again.",
          );
        }
        const provider = await dependencies.deliver(
          phoneNumber,
          appSource,
          code,
        );
        return { phoneNumber, provider };
      } catch (error) {
        await Promise.all([
          dependencies.cache.delete(cooldownKey(phoneNumber)),
          ...(serializedChallenge
            ? [
                dependencies.cache.compareAndDelete(
                  otpKey(phoneNumber),
                  serializedChallenge,
                ),
              ]
            : []),
        ]);
        throw error;
      }
    },

    async verify(phoneNumberInput: string, code: string) {
      const phoneNumber = normalizeWhatsAppPhone(phoneNumberInput);
      const key = otpKey(phoneNumber);
      const rawChallenge = await dependencies.cache.get(key);
      if (!rawChallenge) {
        throw new ApiError(
          400,
          "INVALID_OTP",
          "The verification code is invalid or expired.",
        );
      }

      let parsedValue: unknown;
      try {
        parsedValue = JSON.parse(rawChallenge);
      } catch {
        await dependencies.cache.compareAndDelete(key, rawChallenge);
        throw new ApiError(
          503,
          "WHATSAPP_OTP_STATE_INVALID",
          "The verification request is unavailable. Request a new code.",
        );
      }
      const challenge = challengeSchema.safeParse(parsedValue);
      if (!challenge.success) {
        await dependencies.cache.compareAndDelete(key, rawChallenge);
        throw new ApiError(
          503,
          "WHATSAPP_OTP_STATE_INVALID",
          "The verification request is unavailable. Request a new code.",
        );
      }

      if (!(await dependencies.verify(challenge.data.codeHash, code))) {
        const attempts = await dependencies.cache.incrementWithExpiry(
          attemptsKey(phoneNumber),
          WHATSAPP_OTP_TTL_SECONDS,
        );
        if (attempts >= maxVerificationAttempts) {
          await dependencies.cache.delete(key, attemptsKey(phoneNumber));
          throw new ApiError(
            429,
            "WHATSAPP_OTP_ATTEMPTS_EXCEEDED",
            "Too many incorrect verification codes. Request a new code.",
          );
        }
        throw new ApiError(
          400,
          "INVALID_OTP",
          "The verification code is invalid or expired.",
        );
      }

      // Compare-and-delete prevents two concurrent requests from consuming one code.
      if (!(await dependencies.cache.compareAndDelete(key, rawChallenge))) {
        throw new ApiError(
          400,
          "INVALID_OTP",
          "The verification code is invalid or expired.",
        );
      }
      await dependencies.cache.delete(attemptsKey(phoneNumber));
      return {
        phoneNumber,
        appSource: challenge.data.appSource,
      };
    },
  };
}

export const whatsAppOtpService = createWhatsAppOtpService({
  cache: {
    async get(key) {
      const { redis } = await import("./redis.js");
      return redis.get(key);
    },
    async set(key, value, ttlSeconds, onlyIfAbsent = false) {
      const { redis } = await import("./redis.js");
      const args = onlyIfAbsent
        ? [key, value, "EX", String(ttlSeconds), "NX"]
        : [key, value, "EX", String(ttlSeconds)];
      const result = await redis.call("SET", ...args);
      return result === "OK";
    },
    async delete(...keys) {
      if (keys.length === 0) return;
      const { redis } = await import("./redis.js");
      await redis.del(...keys);
    },
    async incrementWithExpiry(key, ttlSeconds) {
      const { redis } = await import("./redis.js");
      const result: unknown = await redis.eval(
        `
          local attempts = redis.call("INCR", KEYS[1])
          if attempts == 1 then
            redis.call("EXPIRE", KEYS[1], ARGV[1])
          end
          return attempts
        `,
        1,
        key,
        ttlSeconds,
      );
      if (typeof result !== "number") {
        throw new Error("Redis returned an invalid OTP attempt count.");
      }
      return result;
    },
    async compareAndDelete(key, expectedValue) {
      const { redis } = await import("./redis.js");
      const result: unknown = await redis.eval(
        `
          if redis.call("GET", KEYS[1]) == ARGV[1] then
            return redis.call("DEL", KEYS[1])
          end
          return 0
        `,
        1,
        key,
        expectedValue,
      );
      return result === 1;
    },
  },
  hash: hashSecret,
  verify: verifySecret,
  deliver: async (phoneNumber, appSource, code) => {
    const { sendWhatsAppMessage } = await import("./whatsapp.js");
    return sendWhatsAppMessage(phoneNumber, appSource, code);
  },
  generateCode: () => randomInt(0, 1_000_000).toString().padStart(6, "0"),
});
