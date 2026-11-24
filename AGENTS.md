# Workspace Agent Instructions

## Locked App Identity and Native Configuration

Treat the Vonix Client app (`com.vonix.app`) and Vonix Business app (`com.vonix.business`) identity/configuration as read-only. Do not edit, regenerate, overwrite, or delete:

- `app.json` or `app.config.js` identity values, including app names, bundle identifiers, package IDs, icons, and splash screens
- Native identity configuration or assets under `ios/` and `android/`
- Icon and splash image assets used by either app

Before running any build, prebuild, sync, or generation command, confirm that it will not change these locked values or files. Do not run commands such as Expo prebuild when they may rewrite the native projects. If a requested feature would require changing a locked item, stop and ask for explicit direction rather than making the change.

## Optional Native Module Safety (Mobile)

Never use top-level static `import * as X from "expo-*"` for optional native
Expo modules in the mobile app — a missing native binding crashes the JS bundle
on dev clients built before the module was added. Always probe at runtime via
`requireOptionalNativeModule` from `expo-modules-core` and no-op when absent.
Reference implementations: `services/navigationVoice.ts` (expo-speech),
`services/haptics.ts` (expo-haptics). Core-required modules (secure-store,
location, file-system, constants) may keep static imports.

## Vonix engineering rules

Before changing the app, read [PROJECT_RULES.md](./PROJECT_RULES.md),
[SECURITY_CHECKLIST.md](./SECURITY_CHECKLIST.md), and
[SPEED_RULES.md](./SPEED_RULES.md). Preserve their brand, truthful-data,
security, performance, and release requirements. Do not edit the protected
native identity files or alter backend API contracts for frontend work.
