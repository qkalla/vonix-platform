import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import * as FileSystem from "expo-file-system/legacy";
import { clearApiAccessToken } from "@/services/api";

const USER_ASYNC_KEYS = [
  "vonix.auth.cache",
  "vonix.pendingIntent.v1",
  "vonix.food.draftBaskets.v1",
  "vonix.passenger.profile",
  "vonix.passenger.notificationPreferences",
  "vonix.passenger.trustedContact",
  "vonix.passenger.trustedContactsList",
  "vonix.passenger.autoShareTrips",
  "vonix.passenger.savedPlaces",
  "vonix.passenger.activeTrip",
  "vonix.passenger.activeRides.v1",
  "vonix.passenger.tripHistory",
  "vonix.passenger.recentPlaces",
  "vonix.passenger.habits.v1",
  "vonix.passenger.lastOrigin",
  "vonix.pendingRideReviews.v1",
  "vonix.paymentMethod",
  // Driver workspace state (same device can host driver + passenger roles).
  "vonix.driver.accessToken",
  "vonix.driver.refreshToken",
  "vonix.driver.activeTrip",
  "vonix.driver.dashboard",
  "vonix.driver.trackingQueue",
  // Partner workspace state (Vonix Business role data).
  "vonix.partner.accessToken",
  "vonix.partner.refreshToken",
  "vonix.partner.accountId",
  "vonix.partner.applicationId",
  "vonix.partner.role",
  "vonix.partner.verificationStatus",
  // Per-account promo attribution & claim ledgers.
  "vonix.claimedPromo.v1",
  "vonix.lastCampaignClick.v1",
  "vonix.business.demo.session",
  "vonix.business.demo.state",
] as const;

const USER_SECURE_KEYS = [
  "vonix.passenger.profile",
  "vonix.api.accessToken",
  "vonix.api.refreshToken",
  "vonix.driver.accessToken",
  "vonix.driver.refreshToken",
  "vonix.partner.accessToken",
  "vonix.partner.refreshToken",
] as const;
const USER_KEY_PREFIXES = [
  "vonix.locationSearch.query.",
  "vonix.food.",
] as const;

const clearCallbacks = new Set<() => Promise<void> | void>();

export function registerUserDataClear(callback: () => Promise<void> | void): void {
  clearCallbacks.add(callback);
}

export async function clearAllUserData(): Promise<void> {
  await Promise.allSettled([
    clearApiAccessToken(),
    AsyncStorage.multiRemove([...USER_ASYNC_KEYS]),
    ...USER_SECURE_KEYS.map((key) =>
      SecureStore.deleteItemAsync(key).catch(() => undefined),
    ),
  ]);
  try {
    const keys = await AsyncStorage.getAllKeys();
    const prefixed = keys.filter((key) =>
      USER_KEY_PREFIXES.some((prefix) => key.startsWith(prefix)),
    );
    if (prefixed.length) await AsyncStorage.multiRemove(prefixed);
  } catch {
    // best-effort
  }
  // On-disk storefront/menu cache — wiped so the next account never sees
  // the previous account's cached catalog state.
  try {
    const dir = `${FileSystem.documentDirectory ?? ""}vonix-food-cache`;
    const info = await FileSystem.getInfoAsync(dir);
    if (info.exists) await FileSystem.deleteAsync(dir, { idempotent: true });
  } catch {
    // best-effort
  }
  await Promise.allSettled([...clearCallbacks].map((callback) => callback()));
}
