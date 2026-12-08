import { requireOptionalNativeModule } from "expo-modules-core";

type ImagePickerModule = typeof import("expo-image-picker");

const imagePickerNativeModule = requireOptionalNativeModule(
  "ExponentImagePicker",
);

export async function loadImagePicker(): Promise<ImagePickerModule | null> {
  if (!imagePickerNativeModule) return null;
  return import("expo-image-picker");
}
