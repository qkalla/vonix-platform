import { File } from "expo-file-system";
import { getApiBaseUrl } from "@/config";
import {
  getPartnerAccessToken,
  partnerAuthenticatedFetch,
} from "@/services/partnerOnboarding";

export type EnhancedMenuPhoto = {
  imageUrl: string;
  width: number;
  height: number;
  backgroundRemoved: boolean;
  studioLightingApplied: boolean;
};

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Photo enhancement service returned an invalid result.");
  }
  return value as Record<string, unknown>;
}

export async function enhanceMenuPhoto(photoUri: string): Promise<EnhancedMenuPhoto> {
  if (!photoUri) throw new Error("Capture a dish photo before enhancing it.");
  const token = await getPartnerAccessToken();
  if (!token) throw new Error("Sign in as a restaurant partner to enhance menu photos.");

  const form = new FormData();
  form.append("photo", new File(photoUri));
  form.append("preset", "vonix-food-studio-v1");
  form.append("frame", "squircle-22");

  const response = await partnerAuthenticatedFetch(
    `${getApiBaseUrl("Menu photo enhancement")}/v1/restaurant/menu/photos/enhance`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    },
  );
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message =
      typeof body === "object" &&
      body !== null &&
      "message" in body &&
      typeof body.message === "string"
        ? body.message
        : `Photo enhancement returned ${response.status}.`;
    throw new Error(message);
  }

  const result = record(await response.json());
  let image: URL;
  try {
    image = new URL(String(result.imageUrl));
  } catch {
    throw new Error("Photo enhancement service returned an invalid image URL.");
  }
  if (
    image.protocol !== "https:" ||
    !Number.isInteger(result.width) ||
    (result.width as number) < 1 ||
    !Number.isInteger(result.height) ||
    (result.height as number) < 1 ||
    typeof result.backgroundRemoved !== "boolean" ||
    typeof result.studioLightingApplied !== "boolean"
  ) {
    throw new Error("Photo enhancement service returned invalid image metadata.");
  }
  return {
    imageUrl: image.toString(),
    width: result.width as number,
    height: result.height as number,
    backgroundRemoved: result.backgroundRemoved,
    studioLightingApplied: result.studioLightingApplied,
  };
}
