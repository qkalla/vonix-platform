import assert from "node:assert/strict";
import { test } from "node:test";
import { sessionMetadataFromRequest, revokedSessionKey } from "../src/sessions.js";

test("derives device metadata from X-Device-* headers", () => {
  const meta = sessionMetadataFromRequest({
    headers: {
      "x-device-name": "iPhone 15 Pro",
      "x-device-model": "iPhone 15 Pro",
      "x-device-os": "ios 18.1",
      "x-app-version": "1.9.2",
      "user-agent": "Vonix/1.9.2 CFNetwork",
    },
    ip: "185.1.1.1",
  } as never);
  assert.equal(meta.deviceName, "iPhone 15 Pro");
  assert.equal(meta.deviceModel, "iPhone 15 Pro");
  assert.equal(meta.platform, "ios");
  assert.equal(meta.osVersion, "ios 18.1");
  assert.equal(meta.appVersion, "1.9.2");
  assert.equal(meta.ipAddress, "185.1.1.1");
});

test("falls back to web platform and nulls when headers are absent", () => {
  const meta = sessionMetadataFromRequest({
    headers: { "user-agent": "Mozilla/5.0" },
    ip: "127.0.0.1",
  } as never);
  assert.equal(meta.platform, "web");
  assert.equal(meta.deviceName, null);
  assert.equal(meta.appVersion, null);
});

test("revoked session key is namespaced per session id", () => {
  assert.equal(revokedSessionKey("abc123"), "revoked_session:abc123");
});
