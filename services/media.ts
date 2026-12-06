import { File } from "expo-file-system";
import { getApiBaseUrl } from "@/config";
import {
  getPartnerAccessToken,
  partnerAuthenticatedFetch,
} from "@/services/partnerOnboarding";

export type MediaUploadKind = "logo" | "banner" | "menu";

export type PresignedUpload = {
  uploadUrl: string;
  publicUrl: string;
  key: string;
  expiresIn: number;
};

export type StudioPhotoResult = {
  imageUrl: string;
  width: number;
  height: number;
  backgroundRemoved: boolean;
  studioLightingApplied: boolean;
};

async function mediaRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getPartnerAccessToken();
  if (!token) throw new Error("Sign in as a merchant partner to continue.");
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return partnerAuthenticatedFetch(`${getApiBaseUrl("Merchant media")}${path}`, {
    ...init,
    headers,
  });
}

async function readError(response: Response, fallback: string): Promise<Error> {
  const body: unknown = await response.json().catch(() => null);
  const message =
    typeof body === "object" &&
    body !== null &&
    "message" in body &&
    typeof body.message === "string"
      ? body.message
      : typeof body === "object" &&
          body !== null &&
          "error" in body &&
          typeof body.error === "object" &&
          body.error !== null &&
          "message" in body.error &&
          typeof body.error.message === "string"
        ? body.error.message
        : fallback;
  return new Error(message);
}

/**
 * Full merchant media pipeline: ask the backend for a presigned R2 upload,
 * then PUT the local file straight to cloud storage and return the permanent
 * public URL (never a temporary file:// path).
 */
export async function uploadMerchantMedia(input: {
  kind: MediaUploadKind;
  fileUri: string;
  fileName: string;
  contentType: string;
}): Promise<string> {
  const presign = await mediaRequest("/v1/media/upload-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      kind: input.kind,
      fileName: input.fileName,
      contentType: input.contentType,
    }),
  });
  if (!presign.ok) {
    throw await readError(presign, `Media upload request failed (${presign.status}).`);
  }
  const upload = (await presign.json()) as PresignedUpload;

  const file = new File(input.fileUri);
  // Plain fetch: the presigned URL carries its own credentials — attaching
  // the partner Bearer token would break the R2 signature.
  const put = await fetch(upload.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": input.contentType },
    body: file,
  });
  if (!put.ok) {
    throw new Error(`Media upload to storage failed (${put.status}).`);
  }
  return upload.publicUrl;
}

function contentTypeForUri(uri: string): string {
  const lower = uri.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

/** Upload a picked logo/banner/menu image and return its permanent URL. */
export async function uploadMerchantImage(input: {
  kind: MediaUploadKind;
  fileUri: string;
}): Promise<string> {
  const fileName = input.fileUri.split("/").pop() ?? `upload-${Date.now()}`;
  return uploadMerchantMedia({
    kind: input.kind,
    fileUri: input.fileUri,
    fileName,
    contentType: contentTypeForUri(input.fileUri),
  });
}

/**
 * Real server-side studio processing: background removal + #F8FAFC card.
 * Used for both restaurant dish photos and shop product photos.
 */
export async function enhanceStudioPhoto(photoUri: string): Promise<StudioPhotoResult> {
  if (!photoUri) throw new Error("Capture a photo before enhancing it.");
  const form = new FormData();
  form.append("photo", new File(photoUri));

  const response = await mediaRequest("/v1/media/studio-photo", {
    method: "POST",
    body: form,
  });
  if (!response.ok) {
    throw await readError(response, `Studio photo processing returned ${response.status}.`);
  }
  const result = (await response.json()) as Partial<StudioPhotoResult>;
  if (typeof result.imageUrl !== "string" || !result.imageUrl) {
    throw new Error("Studio photo processing returned an invalid result.");
  }
  return {
    imageUrl: result.imageUrl,
    width: typeof result.width === "number" ? result.width : 0,
    height: typeof result.height === "number" ? result.height : 0,
    backgroundRemoved: result.backgroundRemoved === true,
    studioLightingApplied: result.studioLightingApplied === true,
  };
}
