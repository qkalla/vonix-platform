import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Stale-while-revalidate cache: reads return the last persisted value
 * immediately (with its age) while callers refresh in the background.
 * Values older than `ttlMs` are treated as stale but still returned —
 * callers decide whether to serve or refetch.
 */
export type SwrEntry<T> = {
  value: T;
  /** Epoch ms when the value was written. */
  storedAt: number;
  stale: boolean;
};

export async function swrRead<T>(
  key: string,
  ttlMs: number,
): Promise<SwrEntry<T> | null> {
  try {
    const serialized = await AsyncStorage.getItem(key);
    if (!serialized) return null;
    const parsed: unknown = JSON.parse(serialized);
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as { value?: unknown; storedAt?: unknown };
    if (typeof record.storedAt !== "number" || !Number.isFinite(record.storedAt)) {
      return null;
    }
    return {
      value: record.value as T,
      storedAt: record.storedAt,
      stale: Date.now() - record.storedAt > ttlMs,
    };
  } catch {
    return null;
  }
}

export async function swrWrite<T>(key: string, value: T): Promise<void> {
  try {
    await AsyncStorage.setItem(
      key,
      JSON.stringify({ value, storedAt: Date.now() }),
    );
  } catch {
    // Cache is best-effort.
  }
}
