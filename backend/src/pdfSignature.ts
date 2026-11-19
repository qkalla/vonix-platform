import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { env } from "./config.js";

/**
 * Vonix-issued PDF fingerprinting.
 *
 * Any PDF Vonix generates (trip receipts, invoices, settlement statements)
 * must be passed through `signVonixPdf()` before delivery. The signature is
 * an HMAC-SHA256 over the PDF bytes, appended after %%EOF as an inert PDF
 * comment line — invisible when rendered, trivially verifiable, and covered
 * by the same bytes it authenticates.
 */

const MARKER = "% Vonix-Signature: ";
const SIGNATURE_HEX_LENGTH = 64;
const TAIL_SCAN_BYTES = 4096;

function signingSecret(): Buffer {
  const raw =
    env.VONIX_PDF_SIGNING_SECRET?.trim() ||
    `vonix-pdf-sign:${env.JWT_ACCESS_SECRET}`;
  return createHash("sha256").update(raw).digest();
}

function hmacFor(payload: Buffer): string {
  return createHmac("sha256", signingSecret()).update(payload).digest("hex");
}

/** Append the hidden Vonix fingerprint to a generated PDF. */
export function signVonixPdf(pdf: Buffer): Buffer {
  const signature = hmacFor(pdf);
  return Buffer.concat([pdf, Buffer.from(`\n${MARKER}${signature}\n`, "utf8")]);
}

/**
 * Verify a PDF carries a valid Vonix signature.
 * Returns true only when the trailing fingerprint matches an HMAC of the
 * exact preceding bytes.
 */
export function verifyVonixPdf(pdf: Buffer): boolean {
  if (pdf.length < TAIL_SCAN_BYTES + MARKER.length + SIGNATURE_HEX_LENGTH) {
    // Small files: signature may still fit — scan the whole tail anyway.
  }
  const tailStart = Math.max(0, pdf.length - TAIL_SCAN_BYTES);
  const tail = pdf.subarray(tailStart).toString("latin1");
  const idx = tail.lastIndexOf(MARKER);
  if (idx === -1) return false;
  const after = tail.slice(idx + MARKER.length);
  const sig = after.slice(0, SIGNATURE_HEX_LENGTH);
  if (!/^[0-9a-f]{64}$/.test(sig)) return false;

  // Signed payload = everything before the "\n% Vonix-Signature:" line.
  const markerAbs = tailStart + idx;
  // Walk back over the newline preceding the marker.
  let payloadEnd = markerAbs;
  if (payloadEnd > 0 && pdf[payloadEnd - 1] === 0x0a) payloadEnd -= 1;
  const payload = pdf.subarray(0, payloadEnd);
  const expected = hmacFor(payload);
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}
