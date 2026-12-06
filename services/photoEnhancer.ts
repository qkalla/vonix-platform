import { enhanceStudioPhoto } from "@/services/media";

export type EnhancedMenuPhoto = {
  imageUrl: string;
  width: number;
  height: number;
  backgroundRemoved: boolean;
  studioLightingApplied: boolean;
};

/**
 * Real server-side studio processing (background removal + #F8FAFC card)
 * via POST /v1/media/studio-photo — shared by restaurant dishes and shop
 * products.
 */
export async function enhanceMenuPhoto(photoUri: string): Promise<EnhancedMenuPhoto> {
  if (!photoUri) throw new Error("Capture a dish photo before enhancing it.");
  const result = await enhanceStudioPhoto(photoUri);
  const image = new URL(result.imageUrl);
  if (image.protocol !== "https:") {
    throw new Error("Photo enhancement service returned an invalid image URL.");
  }
  return {
    imageUrl: image.toString(),
    width: result.width,
    height: result.height,
    backgroundRemoved: result.backgroundRemoved,
    studioLightingApplied: result.studioLightingApplied,
  };
}
