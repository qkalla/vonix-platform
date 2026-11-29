# Native Changes Log

Tracks any change that requires reinstalling the iOS/Android debug dev client (`npx expo run:ios --device`).

## Status on `ui-redesign`

- **No native rebuild required.** All `ui-redesign` phases (Phases 0–7) keep existing native dependencies, config plugins, `app.json`, `app.config.js`, `ios/`, `ios-business/`, `android/`, and `modules/` untouched.
- Existing installed dev clients work with Metro live reload (`DEV_RUN.md`).

## Home splash entrance (Phase 3)

- No native rebuild required. The splash → Home entrance uses React Native `Animated` (already in the runtime) and the existing `expo-splash-screen` → `SplashScreen.hideAsync()` call in `app/_layout.tsx`, now notifying `components/ui/useSplashEntrance.ts`. No package was added, no plugin, entitlement or native project file changed.
