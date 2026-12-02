# NATIVE_CHANGES — Part A

## modules/vonix-live-activities (local Expo module)
- `ios/VonixLiveActivitiesModule.swift`: added `AsyncFunction("endAll")` — iterates `Activity<VonixOrderActivityAttributes>.activities` and ends each with `.cancelled` state + `.immediate` dismissal (iOS 16.2+ guard).
- `index.ts`: added `endAll(): Promise<void>` to `NativeLiveActivities` type and exported `endAllLiveActivities()` (no-ops when module absent).

### Manual steps
1. `cd ios && pod install` (only needed if the module is consumed as a pod; the module is JS-side `requireOptionalNativeModule`, so a normal EAS/Xcode rebuild picks up the Swift change automatically).
2. Rebuild the app (EAS build or `npx expo run:ios`) — no new capabilities, entitlements, or Info.plist keys were added.
3. No App Group / widget changes in Part A (widget snapshot clearing is Part D).
