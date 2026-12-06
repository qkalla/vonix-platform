import AsyncStorage from "@react-native-async-storage/async-storage";

const CLAIMED_PROMO_KEY = "vonix.claimedPromo.v1";

export type ClaimedPromoState = {
  code: string;
  vertical: "all" | "restaurants" | "magasins" | "delivery" | "ride" | "cargo";
  claimedAt: number;
};

const listeners = new Set<(promo: ClaimedPromoState | null) => void>();
let cachedPromo: ClaimedPromoState | null = null;

export function subscribeClaimedPromo(
  listener: (promo: ClaimedPromoState | null) => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function setClaimedPromo(
  code: string,
  vertical: ClaimedPromoState["vertical"] = "all",
): Promise<ClaimedPromoState | null> {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return null;
  const next: ClaimedPromoState = {
    code: normalized,
    vertical,
    claimedAt: Date.now(),
  };
  cachedPromo = next;
  await AsyncStorage.setItem(CLAIMED_PROMO_KEY, JSON.stringify(next)).catch(
    () => undefined,
  );
  listeners.forEach((fn) => fn(next));
  return next;
}

export async function getClaimedPromo(
  vertical?: ClaimedPromoState["vertical"],
): Promise<ClaimedPromoState | null> {
  if (!cachedPromo) {
    try {
      const raw = await AsyncStorage.getItem(CLAIMED_PROMO_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ClaimedPromoState>;
        if (typeof parsed.code === "string" && parsed.code.trim()) {
          cachedPromo = {
            code: parsed.code.trim().toUpperCase(),
            vertical: parsed.vertical ?? "all",
            claimedAt:
              typeof parsed.claimedAt === "number"
                ? parsed.claimedAt
                : Date.now(),
          };
        }
      }
    } catch {
      cachedPromo = null;
    }
  }
  if (!cachedPromo) return null;
  // Expire claimed pill after 24 hours so stale codes don't linger indefinitely
  if (Date.now() - cachedPromo.claimedAt > 24 * 60 * 60 * 1000) {
    await clearClaimedPromo();
    return null;
  }
  if (
    vertical &&
    cachedPromo.vertical !== "all" &&
    cachedPromo.vertical !== vertical
  ) {
    return null;
  }
  return cachedPromo;
}

export async function clearClaimedPromo(): Promise<void> {
  cachedPromo = null;
  await AsyncStorage.removeItem(CLAIMED_PROMO_KEY).catch(() => undefined);
  listeners.forEach((fn) => fn(null));
}
