import AsyncStorage from "@react-native-async-storage/async-storage";

const STORAGE_KEY = "vonix.pendingIntent.v1";
export const PENDING_INTENT_TTL_MS = 30 * 60 * 1000;

export type PendingIntentType = "checkout" | "ride" | "orders" | "savedPlace" | "promo" | "review";

export type PendingIntent = {
  type: PendingIntentType;
  returnTo: string;
  context?: string;
  userId?: string;
  nonce: string;
  createdAt: number;
};

function isPendingIntent(value: unknown): value is PendingIntent {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.type === "string" &&
    typeof record.returnTo === "string" &&
    typeof record.nonce === "string" &&
    typeof record.createdAt === "number" &&
    (record.userId === undefined || typeof record.userId === "string")
  );
}

export async function savePendingIntent(
  intent: Omit<PendingIntent, "nonce" | "createdAt">,
): Promise<void> {
  const payload: PendingIntent = {
    ...intent,
    nonce:
      typeof globalThis.crypto?.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    createdAt: Date.now(),
  };
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

export async function peekPendingIntent(): Promise<PendingIntent | null> {
  const serialized = await AsyncStorage.getItem(STORAGE_KEY);
  if (!serialized) return null;
  try {
    const parsed: unknown = JSON.parse(serialized);
    if (!isPendingIntent(parsed)) return null;
    if (Date.now() - parsed.createdAt > PENDING_INTENT_TTL_MS) {
      await AsyncStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function consumePendingIntent(): Promise<PendingIntent | null> {
  const intent = await peekPendingIntent();
  await AsyncStorage.removeItem(STORAGE_KEY);
  return intent;
}

export async function consumePendingIntentForUser(
  currentUserId: string | null | undefined,
): Promise<PendingIntent | null> {
  const intent = await consumePendingIntent();
  if (!intent) return null;
  if (intent.userId && (!currentUserId || intent.userId !== currentUserId)) {
    return null;
  }
  return intent;
}

export async function clearPendingIntent(): Promise<void> {
  await AsyncStorage.removeItem(STORAGE_KEY);
}
