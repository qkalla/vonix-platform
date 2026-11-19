import assert from "node:assert/strict";
import test from "node:test";
import {
  NikitaMobileSmsService,
  normalizeArmenianPhone,
} from "../src/smsProvider.js";

test("normalizeArmenianPhone accepts common Armenian national and international forms", () => {
  assert.equal(normalizeArmenianPhone("+374 99 123 456"), "+37499123456");
  assert.equal(normalizeArmenianPhone("099-123-456"), "+37499123456");
  assert.equal(normalizeArmenianPhone("37499123456"), "+37499123456");
});

test("normalizeArmenianPhone rejects numbers outside Armenia or malformed national numbers", () => {
  assert.throws(() => normalizeArmenianPhone("+1 202 555 0100"));
  assert.throws(() => normalizeArmenianPhone("09912345"));
});

test("Nikita Mobile sends an authenticated JSON OTP request", async () => {
  let requestUrl = "";
  let requestInit: RequestInit | undefined;
  const provider = new NikitaMobileSmsService({
    apiUrl: "https://sms.example.am/v1/messages",
    apiKey: "test-api-key",
    sender: "Vonix",
    development: false,
    fetcher: async (input, init) => {
      requestUrl = String(input);
      requestInit = init;
      return new Response(null, { status: 202 });
    },
  });

  await provider.sendOtp("099123456", "123456");

  assert.equal(requestUrl, "https://sms.example.am/v1/messages");
  assert.equal(requestInit?.method, "POST");
  const headers = new Headers(requestInit?.headers);
  assert.equal(headers.get("authorization"), "Bearer test-api-key");
  assert.equal(headers.get("content-type"), "application/json");
  assert.deepEqual(JSON.parse(String(requestInit?.body)), {
    phone: "+37499123456",
    sender: "Vonix",
    message: "Your Vonix verification code is: 123456",
  });
});

test("Nikita Mobile uses a masked development mock when provider credentials are absent", async () => {
  const logEntries: { message: string; context: Record<string, string> }[] = [];
  const provider = new NikitaMobileSmsService({
    sender: "Vonix",
    development: true,
    log: (message, context) => logEntries.push({ message, context }),
  });

  await provider.sendOtp("+37499123456", "123456");

  assert.equal(logEntries.length, 1);
  assert.equal(logEntries[0]?.context.phone, "+37499••••56");
  assert.equal(logEntries[0]?.context.code, "123456");
});
