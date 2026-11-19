import sharp from "sharp";
import { ApiError } from "./errors.js";
import { verifyVonixPdf } from "./pdfSignature.js";

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

/* Zero-trust policy: verified raster images + Vonix-issued signed PDFs only.
   GIF and TXT are no longer accepted. */
const IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const ALLOWED_MIMES = new Set([...IMAGE_MIMES, "application/pdf"]);

/* Magic-byte signatures for every allowed type. Declared MIME must match. */
function sniffMime(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (
    buf.length >= 8 &&
    buf.readUInt32BE(0) === 0x89504e47 &&
    buf.readUInt32BE(4) === 0x0d0a1a0a
  )
    return "image/png";
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  )
    return "image/webp";
  if (
    buf.length >= 6 &&
    (buf.toString("ascii", 0, 6) === "GIF87a" || buf.toString("ascii", 0, 6) === "GIF89a")
  )
    return "image/gif";
  if (buf.length >= 5 && buf.toString("ascii", 0, 5) === "%PDF-") return "application/pdf";
  return null;
}

/* Binary / script signatures that must never pass, regardless of declared type. */
const EXECUTABLE_SIGNATURES: { test: (b: Buffer) => boolean; label: string }[] = [
  { test: (b) => b.length >= 2 && b[0] === 0x4d && b[1] === 0x5a, label: "PE executable" },
  { test: (b) => b.length >= 4 && b.readUInt32BE(0) === 0x7f454c46, label: "ELF executable" },
  {
    test: (b) =>
      b.length >= 4 &&
      [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xbebafeca].includes(
        b.readUInt32BE(0),
      ),
    label: "Mach-O binary",
  },
  { test: (b) => b.length >= 2 && b[0] === 0x23 && b[1] === 0x21, label: "shebang script" },
];

const HEAD_SCAN_BYTES = 8192;
const FORBIDDEN_HEAD_PATTERNS: [RegExp, string][] = [
  [/^\s*<\?php/i, "PHP tag"],
  [/^\s*<%/i, "ASP tag"],
  [/^\s*<script/i, "script tag"],
  [/^\s*<\s*!doctype\s+html/i, "HTML document"],
  [/^\s*<\s*html/i, "HTML document"],
  [/javascript\s*:/i, "javascript: URI"],
  [/data\s*:\s*text\/html/i, "data: HTML URI"],
];

function scanHeadForExecutables(buf: Buffer): string | null {
  const head = buf.subarray(0, Math.min(buf.length, HEAD_SCAN_BYTES));
  const headText = head.toString("latin1");
  for (const [re, label] of FORBIDDEN_HEAD_PATTERNS) {
    if (re.test(headText)) return label;
  }
  return null;
}

/* PDF active-content tokens — presence anywhere in the file = reject. */
const PDF_FORBIDDEN_TOKENS = [
  "/JavaScript",
  "/JS",
  "/OpenAction",
  "/AA",
  "/EmbeddedFile",
  "/Launch",
  "/RichMedia",
  "/XFA",
  "/SubmitForm",
];

function pdfHasActiveContent(buf: Buffer): boolean {
  const text = buf.toString("latin1");
  return PDF_FORBIDDEN_TOKENS.some((t) => text.includes(t));
}

async function reencodeImage(buf: Buffer, mime: string): Promise<Buffer> {
  const base = sharp(buf, { failOn: "warning", limitInputPixels: 50_000_000 });
  switch (mime) {
    case "image/jpeg":
      return base.rotate().jpeg({ quality: 90, mozjpeg: true }).toBuffer();
    case "image/png":
      return base.rotate().png({ compressionLevel: 9 }).toBuffer();
    case "image/webp":
      return base.rotate().webp({ quality: 90 }).toBuffer();
    default:
      throw new ApiError(415, "UNSUPPORTED_FILE_TYPE", "Unsupported image format.");
  }
}

export type InspectedUpload = {
  buffer: Buffer;
  mime: string;
  size: number;
};

/**
 * Deep-inspect an uploaded attachment: magic-byte MIME verification,
 * executable/polyglot rejection, image re-encode (EXIF/payload strip),
 * PDF active-content scan + Vonix HMAC signature verification.
 * Throws ApiError on any violation — callers must not persist the buffer.
 */
export async function inspectUpload(
  buffer: Buffer,
  declaredMime: string,
): Promise<InspectedUpload> {
  const mime = (declaredMime || "").toLowerCase();
  if (!ALLOWED_MIMES.has(mime)) {
    throw new ApiError(
      415,
      "UNSUPPORTED_FILE_TYPE",
      "Only JPG, PNG, WebP images and official Vonix PDFs are allowed.",
    );
  }

  for (const sig of EXECUTABLE_SIGNATURES) {
    if (sig.test(buffer)) {
      throw new ApiError(415, "MALICIOUS_FILE", `Rejected upload: ${sig.label} detected.`);
    }
  }
  const headHit = scanHeadForExecutables(buffer);
  if (headHit) {
    throw new ApiError(415, "MALICIOUS_FILE", `Rejected upload: ${headHit} detected.`);
  }

  const sniffed = sniffMime(buffer);
  if (!sniffed || sniffed !== mime) {
    throw new ApiError(
      415,
      "MIME_MISMATCH",
      "File content does not match its declared type. Upload rejected.",
    );
  }

  if (mime === "application/pdf") {
    if (pdfHasActiveContent(buffer)) {
      throw new ApiError(
        415,
        "MALICIOUS_FILE",
        "Rejected upload: PDF contains active content (scripts or embedded files).",
      );
    }
    if (!verifyVonixPdf(buffer)) {
      throw new ApiError(
        403,
        "UNVERIFIED_PDF_ORIGIN",
        "Only official Vonix-generated PDF receipts/documents are accepted.",
      );
    }
    return { buffer, mime, size: buffer.length };
  }

  if (IMAGE_MIMES.has(mime)) {
    try {
      const clean = await reencodeImage(buffer, mime);
      if (clean.length === 0 || clean.length > MAX_UPLOAD_BYTES) {
        throw new ApiError(413, "FILE_TOO_LARGE", "Processed file exceeds the size limit.");
      }
      return { buffer: clean, mime, size: clean.length };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(415, "INVALID_IMAGE", "Image could not be decoded and sanitized.");
    }
  }

  throw new ApiError(415, "UNSUPPORTED_FILE_TYPE", "Unsupported file type.");
}

/** Neutralize executable markup/URIs in chat text before persistence. */
export function sanitizeChatText(input: string): string {
  let s = input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  s = s.replace(
    /<\/?(script|iframe|object|embed|svg|math|link|meta|base|form|style|video|audio|source|template|noscript|xmp|noembed|noframes)[^>]*>/gi,
    "",
  );
  s = s.replace(/(javascript|vbscript|livescript|mocha)\s*:/gi, "[removed]:");
  s = s.replace(/data\s*:\s*text\/html/gi, "[removed]");
  return s.trim();
}
