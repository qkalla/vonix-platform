# DEV_RUN.md

## 1. Native modules & config plugins used by the project

The **Vonix** monorepo (client & business) pulls in the following native‑module dependencies (these require native code and therefore cannot be run in plain Expo Go):

| Module | Reason it blocks Expo Go |
|--------|---------------------------|
| `@react-native-firebase/app` | Firebase native SDK (iOS/Android) – requires native linking |
| `@react-native-firebase/auth` | Firebase Auth native SDK – requires native linking |
| `@maplibre/maplibre-react-native` | MapLibre native view – requires native code |
| `expo-camera` (with custom permissions) | Uses native camera APIs |
| `expo-location` | Uses native location services |
| `expo-secure-store` | Native keychain / Keystore wrapper |
| `expo-build-properties` (iOS deploymentTarget, useFrameworks) | Build‑time plugin that modifies native Xcode project |

**Conclusion:** The app **cannot run fully in Expo Go** because it depends on the above native modules. To get a live preview you must use the **Expo Development Client** (`expo-dev-client`) which is already set up in the project.

## 2. Runtime configuration – how the API base URL is chosen

The codebase uses the standard Expo public env‑var convention (`EXPO_PUBLIC_…`). The only public variable referenced for API endpoints is:

- `EXPO_PUBLIC_API_BASE_URL`

It is accessed via `process.env.EXPO_PUBLIC_API_BASE_URL` (e.g. inside `services/api.ts`). No secret values are stored in the repo. The value is injected at **build/start time**; changing it after a binary is built requires a rebuild.

**What you must set locally** in a `.env` file (or export in your shell) before running the dev client:
```bash
EXPO_PUBLIC_API_BASE_URL=https://api.your-prod.com   # or your staging URL
```
*Do not commit this file – it is already in `.gitignore`.*

Other environment variables used for development (e.g. `EXPO_PUBLIC_SENTRY_DSN`) follow the same pattern but are not required for the UI to load.

## 3. Development workflow for both app variants

### 3.1 One‑time installation of the custom dev client on your iPhone
```bash
# Install the Customer (Vonix) variant
VONIX_APP_VARIANT=vonix npx expo run:ios --device   # iOS
# or for Android
VONIX_APP_VARIANT=vonix npx expo run:android --device   # Android

# Install the Business (Vonix Business) variant
VONIX_APP_VARIANT=business npx expo run:ios --device   # iOS
# or Android
VONIX_APP_VARIANT=business npx expo run:android --device   # Android
```
These commands compile a *development client* that includes the native modules listed above. After the first successful install you can reuse the same binary for subsequent live updates.

### 3.2 Live‑reload workflow
```bash
# 1. Choose the variant you want to work on (default is customer)
export VONIX_APP_VARIANT=vonix   # or "business"

# 2. Ensure the env var for the API base is set (as shown in step 2)
export EXPO_PUBLIC_API_BASE_URL=https://api.your-dev.com

# 3. Start the Metro bundler with the appropriate connection mode
#   – "lan" works when the phone and computer are on the same Wi‑Fi.
#   – "tunnel" works behind NATs or when on different networks.
npx expo start --dev-client --host lan   # or "--host tunnel"
```
Your iPhone (with the dev client installed) will automatically receive JS bundle updates over the network—**no native rebuild is needed** for UI‑only changes.

### 3.3 When a native rebuild *is* required
If you add a new native dependency, change a native configuration, or modify `app.json` / `app.config.js`, you must repeat the appropriate `expo run:*` command from **3.1** to rebuild the dev client. Keep track of such events in `NATIVE_CHANGES.md` (see below).

## 4. NATIVE_CHANGES.md – tracking required native rebuilds
The file is created/updated automatically (see `NATIVE_CHANGES.md`). Add a new entry whenever you:
- Add a new native library (e.g. `react-native-image-picker`).
- Change a config plugin that touches the native projects.
- Modify `app.json`, `app.config.js`, or any `ios/` / `android/` native resources.
- Update the list of supported locales (affects native resources for RTL).

**Example entry:**
```
- 2026-11-25: Added `expo-image-picker` for profile photo upload – requires `npx expo run:ios` and `npx expo run:android`.
```

---
*All commands above **do not** modify protected files (identity, bundle IDs, logos, native assets) and respect the project rules.*
