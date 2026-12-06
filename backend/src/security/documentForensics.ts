import { createHash } from "node:crypto";

/**
 * Document forensics for KYC submissions (ID, license, techpassport, selfie,
 * business registration). Pure functions over the uploaded bytes plus
 * client-supplied perceptual hashes — no image decode dependency.
 *
 * Checks:
 *  - Container validation (JPEG/PNG/WebP/PDF magic bytes)
 *  - Editor/AI-generator signature scan over metadata segments
 *  - JPEG quantization-table heuristic for recompression/edit traces
 *  - Armenian TIN (HVHH, 8 digits) and license-plate format validation
 *  - Duplicate detection via SHA-256 and pHash Hamming distance
 */

export type DocumentKind =
  | "id"
  | "passport"
  | "license"
  | "techpassport"
  | "selfie"
  | "business_doc";

export type ForensicFlag =
  | "UNSUPPORTED_FORMAT"
  | "EDITOR_SIGNATURE"
  | "AI_GENERATED_SIGNATURE"
  | "RECOMPRESSED_OR_EDITED"
  | "INVALID_TIN"
  | "INVALID_PLATE"
  | "DUPLICATE_SHA256"
  | "DUPLICATE_PHASH";

export type ForensicResult = {
  sha256: string;
  format: "jpeg" | "png" | "webp" | "pdf" | "unknown";
  flags: ForensicFlag[];
  riskScore: number;
  tinValid: boolean | null;
  plateValid: boolean | null;
};

const EDITOR_SIGNATURES: { flag: ForensicFlag; needles: string[] }[] = [
  {
    flag: "EDITOR_SIGNATURE",
    needles: [
      "photoshop",
      "adobe photoshop",
      "gimp",
      "adobe illustrator",
      "adobe lightroom",
      "pixlr",
      "fotor",
      "canva",
      "affinity photo",
      "paint.net",
      "exiftool",
    ],
  },
  {
    flag: "AI_GENERATED_SIGNATURE",
    needles: [
      "c2pa",
      "contentauth",
      "adobe firefly",
      "midjourney",
      "stable diffusion",
      "dall-e",
      "dalle",
      "generative",
      "ai-generated",
      "aigc",
    ],
  },
];

function asciiScan(buffer: Buffer): string {
  // Metadata/tool signatures live in ASCII segments near the head and tail.
  const head = buffer.subarray(0, Math.min(buffer.length, 128 * 1024));
  const tail = buffer.subarray(Math.max(0, buffer.length - 32 * 1024));
  return Buffer.concat([head, tail]).toString("latin1").toLowerCase();
}

export function detectFormat(buffer: Buffer): ForensicResult["format"] {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpeg";
  }
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "png";
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP") {
    return "webp";
  }
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString("latin1") === "%PDF-") {
    return "pdf";
  }
  return "unknown";
}

/**
 * JPEG quantization-table heuristic. Parses DQT markers and averages the
 * luminance table; typical camera captures land q75–q95 (avg ≲ 20). Values
 * above ~34 indicate aggressive recompression typical of screenshot/edit
 * pipelines. Not a proof — contributes to riskScore only.
 */
export function jpegQuantizationAnomaly(buffer: Buffer): boolean {
  if (detectFormat(buffer) !== "jpeg") return false;
  const sums: number[] = [];
  let i = 2;
  while (i + 4 < buffer.length && sums.length < 2) {
    if (buffer[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = buffer[i + 1];
    if (marker === 0xda || marker === 0xd9) break; // SOS / EOI
    const length = buffer.readUInt16BE(i + 2);
    if (marker === 0xdb && length >= 67) {
      let offset = i + 4;
      for (let table = 0; table < 2 && offset + 129 <= buffer.length; table += 1) {
        const precisionAndId = buffer[offset] ?? 0;
        const is16Bit = (precisionAndId >> 4) === 1;
        offset += 1;
        const values: number[] = [];
        for (let v = 0; v < 64; v += 1) {
          values.push(is16Bit ? buffer.readUInt16BE(offset + v * 2) : (buffer[offset + v] ?? 0));
        }
        offset += is16Bit ? 128 : 64;
        const avg = values.reduce((a, b) => a + b, 0) / 64;
        // First table is luminance.
        if (table === 0) sums.push(avg);
      }
      i += 2 + length;
    } else {
      i += 2 + length;
    }
  }
  const luminanceAvg = sums[0];
  return luminanceAvg !== undefined && luminanceAvg > 34;
}

/** Armenian TIN (ՀՎՀՀ): exactly 8 digits. */
export function isValidArmenianTin(tin: string): boolean {
  return /^\d{8}$/.test(tin.trim());
}

/**
 * Armenian vehicle plate formats:
 *  - Current: two letters + four digits, e.g. "AB1234" / "ԱԲ1234" handled
 *    client-side; server accepts Latin-transliterated form.
 *  - Legacy Soviet-style numeric-prefixed variants are also accepted.
 */
export function isValidArmenianPlate(plate: string): boolean {
  const p = plate.trim().toUpperCase().replace(/[\s-]+/g, "");
  return /^[A-Z]{2}\d{4}$/.test(p) || /^\d{4}[A-Z]{2}$/.test(p) || /^[A-Z]\d{5}$/.test(p);
}

export function sha256Hex(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

/** Hamming distance between two hex perceptual hashes. */
export function phashDistance(a: string, b: string): number | null {
  const na = parseInt(a, 16);
  const nb = parseInt(b, 16);
  if (!Number.isFinite(na) || !Number.isFinite(nb) || a.length !== b.length) return null;
  let x = na ^ nb;
  let distance = 0;
  while (x) {
    distance += x & 1;
    x >>= 1;
  }
  return distance;
}

const FLAG_WEIGHT: Record<ForensicFlag, number> = {
  UNSUPPORTED_FORMAT: 40,
  EDITOR_SIGNATURE: 35,
  AI_GENERATED_SIGNATURE: 50,
  RECOMPRESSED_OR_EDITED: 15,
  INVALID_TIN: 25,
  INVALID_PLATE: 25,
  DUPLICATE_SHA256: 60,
  DUPLICATE_PHASH: 45,
};

export function analyzeDocumentBuffer(input: {
  buffer: Buffer;
  tin?: string;
  plateNumber?: string;
  duplicateSha256?: boolean;
  duplicatePhash?: boolean;
}): ForensicResult {
  const flags: ForensicFlag[] = [];
  const format = detectFormat(input.buffer);
  if (format === "unknown") flags.push("UNSUPPORTED_FORMAT");

  const text = asciiScan(input.buffer);
  for (const { flag, needles } of EDITOR_SIGNATURES) {
    if (needles.some((needle) => text.includes(needle))) flags.push(flag);
  }
  if (jpegQuantizationAnomaly(input.buffer)) {
    flags.push("RECOMPRESSED_OR_EDITED");
  }

  const tinValid = input.tin !== undefined ? isValidArmenianTin(input.tin) : null;
  if (tinValid === false) flags.push("INVALID_TIN");
  const plateValid =
    input.plateNumber !== undefined ? isValidArmenianPlate(input.plateNumber) : null;
  if (plateValid === false) flags.push("INVALID_PLATE");

  if (input.duplicateSha256) flags.push("DUPLICATE_SHA256");
  if (input.duplicatePhash) flags.push("DUPLICATE_PHASH");

  const riskScore = Math.min(
    100,
    flags.reduce((total, flag) => total + FLAG_WEIGHT[flag], 0),
  );
  return {
    sha256: sha256Hex(input.buffer),
    format,
    flags: [...new Set(flags)],
    riskScore,
    tinValid,
    plateValid,
  };
}
