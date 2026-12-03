import { Platform } from "react-native";
import { File, Paths } from "expo-file-system";
import { requireOptionalNativeModule } from "expo-modules-core";
import { api } from "./api";
import { getAuthState, isExplicitlySignedOut } from "./authState";

const LANGUAGE_FILE = new File(Paths.document, "vonix-language.txt");

async function getStoredLanguage(): Promise<string> {
  try {
    if (!LANGUAGE_FILE.exists) return "en";
    const stored = await LANGUAGE_FILE.text();
    return ["en", "ru", "hy", "fr"].includes(stored) ? stored : "en";
  } catch {
    return "en";
  }
}

let registered = false;

export async function registerTripPushToken(): Promise<void> {
  if (Platform.OS !== "ios" || registered) return;
  const auth = getAuthState();
  if (auth.status !== "signedIn" || auth.isGuest || auth.deactivated || isExplicitlySignedOut()) {
    return;
  }
  try {
    if (!requireOptionalNativeModule("ExpoPushTokenManager")) return;
    const Notifications = await import("expo-notifications");
    const Constants = await import("expo-constants");
    const { status: existing } =
      await Notifications.getPermissionsAsync();
    let status = existing;
    if (status !== "granted") {
      const req = await Notifications.requestPermissionsAsync();
      status = req.status;
    }
    if (status !== "granted") return;
    const projectId =
      (Constants.default?.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)
        ?.eas?.projectId ??
      (Constants.default?.easConfig as { projectId?: string } | undefined)?.projectId;
    const token = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
    const value = typeof token === "string" ? token : token?.data;
    if (!value || !value.startsWith("ExponentPushToken")) return;
    const language = await getStoredLanguage().catch(() => "en");
    await api.post(
      "/routes/push-token",
      { token: value, language },
      { retryOnUnauthorized: false },
    );
    registered = true;
  } catch {
    // Push registration is best-effort; never block app startup.
  }
}
