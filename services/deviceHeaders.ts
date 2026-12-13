import { Platform } from "react-native";
import Constants from "expo-constants";

/**
 * Device headers sent on login and refresh so the backend can populate the
 * Active Devices manager (device name/model/OS/app version). Single owner —
 * import from here instead of duplicating header-building logic.
 *
 * expo-device is intentionally NOT a dependency; platform + expo-constants
 * cover the same data for the OS/app version and a best-effort device label.
 */
export type DeviceHeaders = Record<string, string>;

export function getDeviceHeaders(): DeviceHeaders {
  const platform = Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web";
  const osVersion = String(Platform.Version ?? "").trim();
  const appVersion =
    typeof Constants.expoConfig?.version === "string" ? Constants.expoConfig.version : "";
  const deviceModel =
    (typeof Constants.deviceName === "string" && Constants.deviceName.trim()) ||
    (platform === "ios" ? "iPhone" : platform === "android" ? "Android device" : "Web browser");
  return {
    "X-Device-Name": deviceModel,
    "X-Device-Model": deviceModel,
    "X-Device-OS": osVersion ? `${platform} ${osVersion}` : platform,
    ...(appVersion ? { "X-App-Version": appVersion } : {}),
  };
}
