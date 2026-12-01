import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { clearApiAccessToken, getApiInstallId } from "@/services/api";

const PASSENGER_PROFILE_KEY = "vonix.passenger.profile";
const NOTIFICATION_SETTINGS_KEY = "vonix.passenger.notificationPreferences";
const TRUSTED_CONTACT_KEY = "vonix.passenger.trustedContact";
const TRUSTED_CONTACTS_LIST_KEY = "vonix.passenger.trustedContactsList";
const SAFETY_SHARE_KEY = "vonix.passenger.autoShareTrips";

export type PassengerProfile = {
  name: string;
  phone: string;
  avatarUri?: string;
  avatarEmoji?: string;
  publicId?: string;
  rating?: number;
};

export type NotificationPreferences = {
  tripUpdates: boolean;
  offers: boolean;
};

export type TrustedContact = {
  id: string;
  name: string;
  phone: string;
};

export async function loadPassengerProfile(): Promise<PassengerProfile | null> {
  let serialized: string | null = null;
  try {
    serialized = await SecureStore.getItemAsync(PASSENGER_PROFILE_KEY);
  } catch {
    serialized = await AsyncStorage.getItem(PASSENGER_PROFILE_KEY);
  }
  if (!serialized) return null;
  try {
    const parsed = JSON.parse(serialized) as Partial<PassengerProfile>;
    return {
      name: typeof parsed.name === "string" ? parsed.name : "",
      phone: typeof parsed.phone === "string" ? parsed.phone : "",
      avatarUri: typeof parsed.avatarUri === "string" ? parsed.avatarUri : undefined,
      avatarEmoji: typeof parsed.avatarEmoji === "string" ? parsed.avatarEmoji : undefined,
      publicId: typeof parsed.publicId === "string" ? parsed.publicId : undefined,
      rating: typeof parsed.rating === "number" && Number.isFinite(parsed.rating) ? parsed.rating : undefined,
    };
  } catch {
    return null;
  }
}

export async function savePassengerProfile(profile: PassengerProfile): Promise<void> {
  const payload = JSON.stringify(profile);
  try {
    await SecureStore.setItemAsync(PASSENGER_PROFILE_KEY, payload);
  } catch {
    await AsyncStorage.setItem(PASSENGER_PROFILE_KEY, payload);
  }
}

export async function clearPassengerProfile(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(PASSENGER_PROFILE_KEY);
  } catch {
    // ignore
  }
  await AsyncStorage.removeItem(PASSENGER_PROFILE_KEY);
}

export async function getPublicVonixTag(profile?: PassengerProfile | null): Promise<string> {
  if (profile?.publicId) return profile.publicId;
  try {
    const installId = await getApiInstallId();
    const compact = installId.replace(/[^a-zA-Z0-9]/gu, "").slice(0, 6).toUpperCase();
    return compact ? `VNX-${compact}` : "VNX";
  } catch {
    return "VNX";
  }
}

export async function loadNotificationPreferences(): Promise<NotificationPreferences> {
  const serialized = await AsyncStorage.getItem(NOTIFICATION_SETTINGS_KEY);
  if (!serialized) return { tripUpdates: true, offers: false };
  try {
    const parsed = JSON.parse(serialized) as Partial<NotificationPreferences>;
    return {
      tripUpdates: typeof parsed.tripUpdates === "boolean" ? parsed.tripUpdates : true,
      offers: typeof parsed.offers === "boolean" ? parsed.offers : false,
    };
  } catch {
    return { tripUpdates: true, offers: false };
  }
}

export async function saveNotificationPreferences(
  prefs: NotificationPreferences,
): Promise<void> {
  await AsyncStorage.setItem(NOTIFICATION_SETTINGS_KEY, JSON.stringify(prefs));
}

export async function loadTrustedContacts(): Promise<TrustedContact[]> {
  const listRaw = await AsyncStorage.getItem(TRUSTED_CONTACTS_LIST_KEY);
  if (listRaw) {
    try {
      const parsed = JSON.parse(listRaw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is TrustedContact =>
            typeof item === "object" &&
            item !== null &&
            typeof (item as TrustedContact).id === "string" &&
            typeof (item as TrustedContact).name === "string" &&
            typeof (item as TrustedContact).phone === "string",
        );
      }
    } catch {
      // fall through
    }
  }
  const legacySingle = await AsyncStorage.getItem(TRUSTED_CONTACT_KEY);
  if (legacySingle) {
    return [{ id: "primary", name: "Emergency contact", phone: legacySingle }];
  }
  return [];
}

export async function saveTrustedContacts(contacts: TrustedContact[]): Promise<void> {
  await AsyncStorage.setItem(TRUSTED_CONTACTS_LIST_KEY, JSON.stringify(contacts));
  if (contacts[0]?.phone) {
    await AsyncStorage.setItem(TRUSTED_CONTACT_KEY, contacts[0].phone);
  } else {
    await AsyncStorage.removeItem(TRUSTED_CONTACT_KEY);
  }
}

export async function loadAutoShareTrips(): Promise<boolean> {
  const value = await AsyncStorage.getItem(SAFETY_SHARE_KEY);
  return value === "true";
}

export async function saveAutoShareTrips(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(SAFETY_SHARE_KEY, enabled ? "true" : "false");
}

export async function copyToClipboardSafe(text: string): Promise<boolean> {
  try {
    const mod = (await import("expo-clipboard")) as {
      setStringAsync?: (value: string) => Promise<boolean>;
    };
    if (typeof mod.setStringAsync === "function") {
      await mod.setStringAsync(text);
      return true;
    }
  } catch {
    // clipboard module unavailable on older dev client
  }
  return false;
}

export async function clearCustomerSessionAndLocalData(clearAllDeviceData = false): Promise<void> {
  await clearApiAccessToken();
  await clearPassengerProfile();
  if (clearAllDeviceData) {
    await Promise.allSettled([
      AsyncStorage.removeItem(NOTIFICATION_SETTINGS_KEY),
      AsyncStorage.removeItem(TRUSTED_CONTACT_KEY),
      AsyncStorage.removeItem(TRUSTED_CONTACTS_LIST_KEY),
      AsyncStorage.removeItem(SAFETY_SHARE_KEY),
      AsyncStorage.removeItem("vonix.passenger.savedPlaces"),
    ]);
  }
}
