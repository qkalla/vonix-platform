import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError } from "../src/errors.js";
import {
  createWhatsAppOtpService,
  normalizeWhatsAppPhone,
  WHATSAPP_OTP_COOLDOWN_SECONDS,
  WHATSAPP_OTP_TTL_SECONDS,
  type WhatsAppOtpCache,
} from "../src/whatsappOtp.js";
import type {
  WhatsAppAppSource,
  WhatsAppProviderName,
} from "../src/whatsapp.js";
import {
  sendWhatsAppMessage,
  sendGreenApiWhatsAppMessage,
  sendMetaWhatsAppTemplate,
  sendWithWhatsAppFallback,
  WhatsAppDeliveryError,
} from "../src/whatsapp.js";
import { env } from "../src/config.js";

class MemoryOtpCache implements WhatsAppOtpCache {
  private readonly values = new Map<string, string>();

  async get(key: string) {
    return this.values.get(key) ?? null;
  }

  async set(
    key: string,
    value: string,
    _ttlSeconds: number,
    onlyIfAbsent = false,
  ) {
    if (onlyIfAbsent && this.values.has(key)) return false;
    this.values.set(key, value);
    return true;
  }

  async delete(...keys: string[]) {
    keys.forEach((key) => this.values.delete(key));
  }

  async incrementWithExpiry(key: string, _ttlSeconds: number) {
    const next = Number(this.values.get(key) ?? "0") + 1;
    this.values.set(key, String(next));
    return next;
  }

  async compareAndDelete(key: string, expectedValue: string) {
    if (this.values.get(key) !== expectedValue) return false;
    this.values.delete(key);
    return true;
  }

  valuesForTest() {
    return [...this.values.values()];
  }
}

function createTestService(options?: {
  cache?: MemoryOtpCache;
  deliver?: (
    phoneNumber: string,
    appSource: WhatsAppAppSource,
    code: string,
  ) => Promise<WhatsAppProviderName>;
}) {
  const cache = options?.cache ?? new MemoryOtpCache();
  const delivered: {
    phoneNumber: string;
    appSource: WhatsAppAppSource;
    code: string;
  }[] = [];
  const service = createWhatsAppOtpService({
    cache,
    hash: async () => "fake-hash-with-enough-length",
    verify: async (hash, value) =>
      hash === "fake-hash-with-enough-length" && value === "042731",
    deliver: async (phoneNumber, appSource, code) => {
      delivered.push({ phoneNumber, appSource, code });
      return options?.deliver
        ? options.deliver(phoneNumber, appSource, code)
        : "baileys";
    },
    generateCode: () => "042731",
  });
  return { service, cache, delivered };
}

test("normalizes explicit international and Armenian national phone numbers", () => {
  assert.equal(normalizeWhatsAppPhone("+374 99 123 456"), "+37499123456");
  assert.equal(normalizeWhatsAppPhone("0037499123456"), "+37499123456");
  assert.equal(normalizeWhatsAppPhone("099-123-456"), "+37499123456");
  assert.equal(normalizeWhatsAppPhone("99123456"), "+37499123456");
  assert.throws(
    () => normalizeWhatsAppPhone("not a phone"),
    (error: unknown) =>
      error instanceof ApiError && error.code === "INVALID_PHONE",
  );
});

test("sends a hashed OTP with a 60-second cooldown and consumes it once", async () => {
  const { service, cache, delivered } = createTestService();
  const sent = await service.send("099123456", "business");

  assert.equal(sent.phoneNumber, "+37499123456");
  assert.equal(sent.provider, "baileys");
  assert.deepEqual(delivered, [
    {
      phoneNumber: "+37499123456",
      appSource: "business",
      code: "042731",
    },
  ]);
  assert.equal(WHATSAPP_OTP_COOLDOWN_SECONDS, 60);
  assert.equal(WHATSAPP_OTP_TTL_SECONDS, 300);
  assert.equal(
    cache.valuesForTest().some((value) => value.includes("042731")),
    false,
  );
  await assert.rejects(
    service.send("+37499123456", "vonix"),
    (error: unknown) =>
      error instanceof ApiError && error.code === "WHATSAPP_OTP_COOLDOWN",
  );

  assert.deepEqual(await service.verify("+37499123456", "042731"), {
    phoneNumber: "+37499123456",
    appSource: "business",
  });
  await assert.rejects(
    service.verify("+37499123456", "042731"),
    (error: unknown) =>
      error instanceof ApiError && error.code === "INVALID_OTP",
  );
});

test("clears the OTP and cooldown if WhatsApp delivery fails", async () => {
  let shouldFail = true;
  const { service, cache } = createTestService({
    cache: new MemoryOtpCache(),
    deliver: async () => {
      if (shouldFail) throw new Error("provider unavailable");
      return "meta";
    },
  });
  await assert.rejects(service.send("+37499123456", "vonix"));
  assert.deepEqual(cache.valuesForTest(), []);
  shouldFail = false;
  assert.equal((await service.send("+37499123456", "vonix")).provider, "meta");
});

test("expires the challenge after five incorrect verification attempts", async () => {
  const { service } = createTestService();
  await service.send("+37499123456", "vonix");

  for (let attempt = 1; attempt < 5; attempt += 1) {
    await assert.rejects(
      service.verify("+37499123456", "000000"),
      (error: unknown) =>
        error instanceof ApiError && error.code === "INVALID_OTP",
    );
  }
  await assert.rejects(
    service.verify("+37499123456", "000000"),
    (error: unknown) =>
      error instanceof ApiError &&
      error.code === "WHATSAPP_OTP_ATTEMPTS_EXCEEDED",
  );
  await assert.rejects(
    service.verify("+37499123456", "042731"),
    (error: unknown) =>
      error instanceof ApiError && error.code === "INVALID_OTP",
  );
});

test("sends a source-branded Meta Cloud API template with E.164 digits", async () => {
  let requestUrl = "";
  let requestInit: RequestInit | undefined;
  await sendMetaWhatsAppTemplate(
    "+37499123456",
    "business",
    "042731",
    {
      WHATSAPP_META_ACCESS_TOKEN: "test-cloud-api-token",
      WHATSAPP_META_PHONE_NUMBER_ID: "123456789",
      WHATSAPP_META_GRAPH_API_VERSION: "v23.0",
      WHATSAPP_META_BUSINESS_TEMPLATE: "vonix_business_auth_otp",
      WHATSAPP_META_VONIX_TEMPLATE: "vonix_auth_otp",
    },
    async (input, init) => {
      requestUrl = String(input);
      requestInit = init;
      return new Response(null, { status: 200 });
    },
  );

  assert.equal(
    requestUrl,
    "https://graph.facebook.com/v23.0/123456789/messages",
  );
  assert.equal(requestInit?.method, "POST");
  assert.equal(
    new Headers(requestInit?.headers).get("authorization"),
    "Bearer test-cloud-api-token",
  );
  assert.deepEqual(JSON.parse(String(requestInit?.body)), {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: "37499123456",
    type: "template",
    template: {
      name: "vonix_business_auth_otp",
      language: { code: "en" },
      components: [
        {
          type: "body",
          parameters: [
            { type: "text", text: "042731" },
          ],
        },
      ],
    },
  });
});

test("sends Vonix OTP to GREEN-API using the WhatsApp chat ID", async () => {
  let requestUrl = "";
  let requestInit: RequestInit | undefined;
  await sendGreenApiWhatsAppMessage(
    "+37499123456",
    "042731",
    {
      GREEN_API_URL: "https://7107.api.greenapi.com",
      GREEN_API_ID_INSTANCE: "710722787629",
      GREEN_API_TOKEN_INSTANCE: "test-instance-token",
    },
    async (input, init) => {
      requestUrl = String(input);
      requestInit = init;
      return Response.json({ idMessage: "message-id" });
    },
  );

  assert.equal(
    requestUrl,
    "https://7107.api.greenapi.com/waInstance710722787629/sendMessage/test-instance-token",
  );
  assert.equal(requestInit?.method, "POST");
  assert.deepEqual(JSON.parse(String(requestInit?.body)), {
    chatId: "37499123456@c.us",
    message:
      "[Vonix] Your verification code is: 042731. Valid for 5 minutes. Do not share this code.",
  });
});

test("prefers GREEN-API for configured Vonix WhatsApp OTP delivery", async () => {
  const previousId = env.GREEN_API_ID_INSTANCE;
  const previousToken = env.GREEN_API_TOKEN_INSTANCE;
  const previousFetch = globalThis.fetch;
  let requestUrl = "";
  env.GREEN_API_ID_INSTANCE = "710722787629";
  env.GREEN_API_TOKEN_INSTANCE = "test-instance-token";
  globalThis.fetch = async (input) => {
    requestUrl = String(input);
    return Response.json({ idMessage: "message-id" });
  };
  try {
    assert.equal(
      await sendWhatsAppMessage("+37499123456", "vonix", "042731"),
      "greenapi",
    );
    assert.equal(
      requestUrl,
      "https://7107.api.greenapi.com/waInstance710722787629/sendMessage/test-instance-token",
    );
  } finally {
    env.GREEN_API_ID_INSTANCE = previousId;
    env.GREEN_API_TOKEN_INSTANCE = previousToken;
    globalThis.fetch = previousFetch;
  }
});

test("does not expose GREEN-API error response bodies", async () => {
  await assert.rejects(
    sendGreenApiWhatsAppMessage(
      "+37499123456",
      "042731",
      {
        GREEN_API_URL: "https://7107.api.greenapi.com",
        GREEN_API_ID_INSTANCE: "710722787629",
        GREEN_API_TOKEN_INSTANCE: "test-instance-token",
      },
      async () =>
        new Response("sensitive provider error", {
          status: 401,
        }),
    ),
    (error: unknown) =>
      error instanceof Error &&
      error.message === "GREEN-API WhatsApp delivery failed." &&
      !error.message.includes("sensitive"),
  );
});

test("falls back to Meta when the Baileys session is unavailable", async () => {
  let metaAttempted = false;
  const provider = await sendWithWhatsAppFallback({
    baileysEnabled: true,
    metaConfigured: true,
    sendBaileys: async () => {
      throw new Error("session unavailable");
    },
    sendMeta: async () => {
      metaAttempted = true;
    },
  });
  assert.equal(provider, "meta");
  assert.equal(metaAttempted, true);
});

test("reports safe provider diagnostics when WhatsApp delivery fails", async () => {
  await assert.rejects(
    sendWithWhatsAppFallback({
      baileysEnabled: true,
      metaConfigured: true,
      sendBaileys: async () => {
        throw new Error("session unavailable");
      },
      sendMeta: () =>
        sendMetaWhatsAppTemplate(
          "+37499123456",
          "vonix",
          "042731",
          {
            WHATSAPP_META_ACCESS_TOKEN: "test-cloud-api-token",
            WHATSAPP_META_PHONE_NUMBER_ID: "123456789",
            WHATSAPP_META_GRAPH_API_VERSION: "v23.0",
            WHATSAPP_META_BUSINESS_TEMPLATE: "vonix_business_auth_otp",
            WHATSAPP_META_VONIX_TEMPLATE: "vonix_auth_otp",
          },
          async () => new Response(null, { status: 401 }),
        ),
    }),
    (error: unknown) =>
      error instanceof WhatsAppDeliveryError &&
      error.providerFailures.length === 2 &&
      error.providerFailures[0]?.provider === "baileys" &&
      error.providerFailures[1]?.provider === "meta" &&
      error.providerFailures[1]?.code === "http_error" &&
      error.providerFailures[1]?.status === 401 &&
      !error.message.includes("test-cloud-api-token"),
  );
});
