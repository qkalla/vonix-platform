import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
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
] as const;

const USER_SECURE_KEYS = [
  "vonix.passenger.profile",
  "vonix.api.accessToken",
  "vonix.api.refreshToken",
] as const;
const USER_KEY_PREFIXES = ["vonix.locationSearch.query."] as const;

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
  await Promise.allSettled([...clearCallbacks].map((callback) => callback()));
}
