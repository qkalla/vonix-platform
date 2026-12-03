import assert from "node:assert/strict";
import { test } from "node:test";
import { createHmac } from "node:crypto";
import {
  base32Decode,
  generateTotpSecret,
  totpAuthUri,
  verifyTotp,
} from "../src/totp.js";
import { isIpAllowed } from "../src/ipAllowlist.js";
import { seedCelebrationRows } from "../src/celebrations.js";

test("totp: generated secret round-trips through base32 and verifies", () => {
  const secret = generateTotpSecret();
  assert.match(secret, /^[A-Z2-7]+$/);
  assert.ok(base32Decode(secret).length > 0);
  const now = Date.now();
  // Reference HOTP implementation (RFC 4226) to mint a valid code.
  const key = base32Decode(secret);
  const counter = Math.floor(now / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", key).update(buf).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const code = String(
    (((digest[offset] ?? 0) & 0x7f) << 24) |
      (((digest[offset + 1] ?? 0) & 0xff) << 16) |
      (((digest[offset + 2] ?? 0) & 0xff) << 8) |
      ((digest[offset + 3] ?? 0) & 0xff),
  )
    .slice(-6)
    .padStart(6, "0");
  assert.equal(verifyTotp(secret, code, now), true);
  assert.equal(verifyTotp(secret, "000000", now - 40 * 365 * 86400e3), false);
  assert.equal(verifyTotp(secret, "abcdef", now), false);
  assert.equal(verifyTotp(secret, "12345", now), false);
  assert.equal(verifyTotp(secret, "1234567", now), false);
});

test("totp: auth uri contains secret and issuer", () => {
  const uri = totpAuthUri("JBSWY3DPEHPK3PXP", "admin@vonix.am");
  assert.ok(uri.startsWith("otpauth://totp/"));
  assert.ok(uri.includes("secret=JBSWY3DPEHPK3PXP"));
  assert.ok(uri.includes("Vonix%20Ops"));
});

test("ip allowlist: exact IP and CIDR matching", () => {
  assert.equal(isIpAllowed("10.0.0.5", ["10.0.0.5"]), true);
  assert.equal(isIpAllowed("10.0.0.6", ["10.0.0.5"]), false);
  assert.equal(isIpAllowed("10.0.0.77", ["10.0.0.0/24"]), true);
  assert.equal(isIpAllowed("10.0.1.1", ["10.0.0.0/24"]), false);
  assert.equal(isIpAllowed("192.168.1.10", ["192.168.1.0/24", "10.0.0.0/8"]), true);
  assert.equal(isIpAllowed("8.8.8.8", ["10.0.0.0/8"]), false);
  assert.equal(isIpAllowed("::ffff:10.0.0.5", ["10.0.0.0/24"]), true);
  assert.equal(isIpAllowed("10.0.0.5", []), false);
  assert.equal(isIpAllowed("10.0.0.5", ["garbage", "10.0.0.0/24"]), true);
});

test("celebration seeds: Armenia calendar dates resolve correctly", () => {
  const rows = seedCelebrationRows(new Date("2026-06-01T00:00:00Z"));
  const byKey = new Map(rows.map((r) => [r.key, r]));

  const ny = byKey.get("NEW_YEAR_2026");
  assert.ok(ny);
  // Armenia Dec 25 00:00 (+04) = Dec 24 20:00 UTC
  assert.equal(ny.startsAt, "2026-12-24T20:00:00.000Z");
  // Window ends Jan 7 inclusive → Jan 8 00:00+04 minus 1ms = Jan 7 19:59:59.999Z
  assert.equal(ny.endsAt, "2027-01-07T19:59:59.999Z");

  const womens = byKey.get("WOMENS_DAY_2026");
  assert.ok(womens);
  assert.equal(womens.startsAt, "2026-03-07T20:00:00.000Z"); // Mar 8 00:00+04

  const independence = byKey.get("INDEPENDENCE_DAY_2026");
  assert.ok(independence);
  assert.equal(independence.startsAt, "2026-09-20T20:00:00.000Z"); // Sep 21 00:00+04

  const bf = byKey.get("BLACK_FRIDAY_2026");
  assert.ok(bf);
  // Nov 27 → Nov 30 inclusive
  assert.equal(bf.startsAt, "2026-11-26T20:00:00.000Z");
  assert.equal(bf.endsAt, "2026-11-30T19:59:59.999Z");

  // Every row has valid window + recurring flag
  for (const row of rows) {
    assert.ok(new Date(row.startsAt) < new Date(row.endsAt), row.key);
    assert.equal(row.recursAnnually, true);
    assert.ok(row.particleStyle);
  }
});
