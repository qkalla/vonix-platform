import { getApps } from "@react-native-firebase/app";
// Imported for its module-registration side effect so the RNFBAuth native
// turbomodule is available to the app without invoking any auth API.
import "@react-native-firebase/auth";
import { reportError } from "./errorHandler";

/**
 * Verifies Firebase availability from JS without ever throwing.
 *
 * Native `FirebaseApp.configure()` already runs in `AppDelegate.swift` and
 * reads `GoogleService-Info.plist`. If that plist is missing, delayed, or
 * malformed, the native configure is the only place that can fail; the JS
 * side below is deliberately defensive so a missing/delayed native config can
 * never abort the JS bridge or the launch sequence. We deliberately do NOT
 * synthesize `initializeApp()` options here, because fabricated credentials
 * that mismatch the plist could crash the native module.
 */
export async function initializeFirebaseSafely(): Promise<void> {
  try {
    // `getApps()` is synchronous and never touches native.
    const appCount = getApps().length;
    if (appCount === 0) {
      console.info(
        "Firebase is configured natively via GoogleService-Info.plist (FirebaseApp.configure in AppDelegate); no JS app instance to initialize.",
      );
    }
  } catch (cause) {
    reportError(cause, "Firebase initialization");
  }
}
