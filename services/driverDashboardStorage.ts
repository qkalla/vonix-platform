import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  parseDriverDashboardSnapshot,
  type DriverDashboardData,
} from "@/services/driverApi";

const STORAGE_KEY = "vonix.driver.dashboard";
const MAX_CACHE_AGE_MS = 24 * 60 * 60 * 1_000;

export async function loadDriverDashboardSnapshot(): Promise<DriverDashboardData | null> {
  const serialized = await AsyncStorage.getItem(STORAGE_KEY);
  if (!serialized) return null;
  const value: unknown = JSON.parse(serialized);
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Stored driver dashboard has an invalid format.");
  }
  const cache = value as { savedAt?: unknown; dashboard?: unknown };
  if (
    typeof cache.savedAt !== "string" ||
    !Number.isFinite(Date.parse(cache.savedAt)) ||
    Date.now() - Date.parse(cache.savedAt) > MAX_CACHE_AGE_MS
  ) {
    return null;
  }
  return parseDriverDashboardSnapshot(cache.dashboard);
}

export async function saveDriverDashboardSnapshot(
  dashboard: DriverDashboardData,
): Promise<void> {
  await AsyncStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ savedAt: new Date().toISOString(), dashboard }),
  );
}
