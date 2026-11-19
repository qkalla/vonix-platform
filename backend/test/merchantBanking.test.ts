import assert from "node:assert/strict";
import { test } from "node:test";
import {
  decryptBankIban,
  encryptBankIban,
  normalizeAndValidateIban,
} from "../src/merchantBanking.js";

test("validates IBAN checksums and encrypts the persisted value", () => {
  const iban = normalizeAndValidateIban("de89 3704 0044 0532 0130 00");
  assert.equal(iban, "DE89370400440532013000");
  const encrypted = encryptBankIban(iban);
  assert.notEqual(encrypted, iban);
  assert.equal(decryptBankIban(encrypted), iban);
});

test("rejects IBANs with an invalid checksum", () => {
  assert.throws(() => normalizeAndValidateIban("DE89370400440532013001"));
});
