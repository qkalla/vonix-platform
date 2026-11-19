import { requireOptionalNativeModule } from "expo-modules-core";

// Optional native module — probed at runtime so JS-only dev clients and web
// never crash on a missing native binding.
type HapticsModule = typeof import("expo-haptics");
const Haptics = requireOptionalNativeModule<HapticsModule>("ExpoHaptics");

const IMPACT_STYLES = {
  Light: 0,
  Medium: 1,
  Heavy: 2,
  Soft: 3,
  Rigid: 4,
} as const;

export const ImpactFeedbackStyle = IMPACT_STYLES;
export type ImpactFeedbackStyle = (typeof IMPACT_STYLES)[keyof typeof IMPACT_STYLES];

export function selectionHaptic(): void {
  if (!Haptics) return;
  void Haptics.selectionAsync().catch((cause: unknown) => {
    console.warn("Selection haptic is unavailable.", cause);
  });
}

export function impactHaptic(
  style: ImpactFeedbackStyle = IMPACT_STYLES.Light,
): void {
  if (!Haptics) return;
  void Haptics.impactAsync(style as never).catch((cause: unknown) => {
    console.warn("Impact haptic is unavailable.", cause);
  });
}

export function successHaptic(): void {
  if (!Haptics) return;
  void Haptics.notificationAsync(0 as never).catch((cause: unknown) => {
    console.warn("Success haptic is unavailable.", cause);
  });
}
