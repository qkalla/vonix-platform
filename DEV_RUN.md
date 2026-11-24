# Running Vonix Live on iPhone (Without Rebuilding Every Change)

## 1. Can Vonix run in Expo Go?

**No.** Vonix cannot run in Expo Go because the app includes custom native modules, native project directories, variant-specific bundle identifiers/entitlements, and Expo config plugins that are not part of the Expo Go runtime:

### Blocking native modules & config plugins (from `package.json`, `app.json`, `app.config.js`)
- **Custom native directories**: `ios/`, `ios-business/`, `android/`
- **Dev client**: `expo-dev-client` (custom development launcher)
- **Maps**: `@maplibre/maplibre-react-native` (native MapLibre GL rendering)
- **Firebase**: `@react-native-firebase/app`, `@react-native-firebase/auth` (`GoogleService-Info.plist` / `./firebase/GoogleService-Info.plist`)
- **Live Activities**: local native module `vonix-live-activities` (`file:./modules/vonix-live-activities`) + `./plugins/withVonixLiveActivities`
- **Hardware & platform native modules**: `expo-camera`, `expo-location`, `expo-secure-store` (with custom iOS Keychain Access Group entitlement), `expo-audio`, `expo-notifications`, `expo-updates`, `expo-gl`, `expo-haptics`, `expo-speech`, `expo-clipboard`, `expo-image-picker`, `expo-document-picker`, `@react-native-community/datetimepicker`, `react-native-reanimated`, `react-native-gesture-handler`, `react-native-screens`, `react-native-webview`
- **Dual app variants**: `VONIX_APP_VARIANT` switches bundle ID (`com.vonix.app` vs `com.vonix.business`), URL scheme (`vonix` vs `vonix-business`), icon, splash, and EAS project ID at native config time.

Because of these, you install a **Debug Dev Client** onto your iPhone **once**, and then iterate on all JS/TS/UI/asset changes live over Metro without running `xcodebuild` or `eas build`.

---

## 2. Runtime Environment Variables (Connecting Dev Client to Your Real Server)

In `config.ts`, `API_BASE_URL` and `WS_BASE_URL` are resolved as follows:
- **Standalone / Release builds (`!__DEV__`)**: Uses `EXPO_PUBLIC_API_BASE_URL` / `EXPO_PUBLIC_WS_BASE_URL` if valid HTTPS/WSS, otherwise falls back to the configured production origin.
- **Development / Metro (`__DEV__`)**: Reads `process.env.EXPO_PUBLIC_API_BASE_URL` and `process.env.EXPO_PUBLIC_WS_BASE_URL`. **If unset in `__DEV__`, `config.ts` defaults to `http://localhost:4000` / `ws://localhost:4000`** (rewritten to your Mac's LAN IP via `resolveDeviceLocalhost`).

To make your iPhone Dev Client talk to your real server instead of localhost, set these variable **names** in your local `.env.local` (or shell environment before starting Metro — never commit real values):

- `EXPO_PUBLIC_API_BASE_URL` — HTTPS base URL of your Vonix API server (without `/v1`)
- `EXPO_PUBLIC_WS_BASE_URL` — WSS base URL of your Vonix WebSocket server
- Optional OSRM overrides (already default to public OSRM if omitted): `EXPO_PUBLIC_OSRM_TAXI_URL`, `EXPO_PUBLIC_OSRM_MOPED_URL`, `EXPO_PUBLIC_OSRM_CARGO_URL`
- Optional support contact overrides: `EXPO_PUBLIC_SUPPORT_URL`, `EXPO_PUBLIC_SUPPORT_EMAIL`

> Expo automatically inlines `EXPO_PUBLIC_*` variables from `.env.local` when Metro bundles JS. Restart Metro with `--clear` (`npx expo start --dev-client -c`) if you change an `EXPO_PUBLIC_*` variable.

---

## 3. Exact Commands for Both Variants

### Step A — One-time Dev Client install on your iPhone (USB connected)

**Customer app (`com.vonix.app`):**
```zsh
VONIX_APP_VARIANT=vonix npx expo run:ios --device
```

**Vonix Business app (`com.vonix.business`):**
```zsh
VONIX_APP_VARIANT=business npx expo run:ios --device
```

*(You only repeat Step A if a native dependency or plugin changes — see `NATIVE_CHANGES.md`.)*

### Step B — Daily live preview with Metro (no native rebuild)

**Customer app (same Wi-Fi):**
```zsh
VONIX_APP_VARIANT=vonix npx expo start --dev-client
```

**Vonix Business app (same Wi-Fi, port 8083 so both can run if needed):**
```zsh
VONIX_APP_VARIANT=business npx expo start --dev-client --host lan --port 8083
```

### Step C — Same Wi-Fi vs `--tunnel`

- **Same Wi-Fi (recommended, fastest)**: Mac and iPhone must be on the same Wi-Fi network, and local network access must be allowed for Expo/Vonix on iOS (Settings -> Privacy & Security -> Local Network). Scan the QR code or tap the dev server inside the installed Dev Client.
- **Different networks or restrictive corporate/hotel Wi-Fi (`--tunnel`)**:
  ```zsh
  VONIX_APP_VARIANT=vonix npx expo start --dev-client --tunnel
  ```
  (or `VONIX_APP_VARIANT=business npx expo start --dev-client --tunnel --port 8083`). Tunnel routes Metro traffic over an ngrok/Expo relay when LAN discovery is blocked.

---

## 4. When Is a Native Rebuild Required?

A new `npx expo run:ios --device` is ONLY required when:
1. A package with native code is added, removed, or upgraded in `package.json`.
2. `app.json` / `app.config.js` native plugins, permissions, entitlements, bundle IDs, or splash/icon assets change.
3. Native files in `ios/`, `ios-business/`, `android/`, or `modules/` change.

All TypeScript, React Native JSX/styles, design tokens, screen layouts, i18n text, and bundled JS assets reload instantly over Metro (`r` to reload, Fast Refresh automatic). Check `NATIVE_CHANGES.md` before pulling updates.
