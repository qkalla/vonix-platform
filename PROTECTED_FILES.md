# Protected Files and Paths

These are read-only for the Vonix UI redesign (`ui-redesign`). Paths are repository-relative and include their complete descendants where a directory is named.

## Backend, APIs, state, and runtime behavior

- `backend/` — server, API routes, database/schema/migrations, cloud integrations, jobs, test fixtures, and backend functions
- `services/` — API clients, auth, persistence, dispatch, fares, booking, tracking, localization, and native integrations
- `store/` — Redux store, application state, and slices/reducers
- `hooks/` — application hooks, including hooks that call APIs or manage real-time tracking/routing
- `config.ts` — runtime and API configuration
- `.env`, `.env.*`, `backend/.env`, `backend/.env.*` — environment files, keys, tokens, credentials, and database configuration (never read, print, copy, or commit)
- `firebase/` and `GoogleService-Info.plist` — Firebase configuration and cloud functions
- `type.ts` — shared core data models/contracts
- `types/`, `models/`, `api/`, `functions/`, `cloud-functions/` — protected contract directories if present; do not create or alter them

## Locked App Identity & Native Configuration

- `app.json` and `app.config.js` — identity values (app names, bundle IDs `com.vonix.app` / `com.vonix.business`, package IDs, icons, splash screens)
- `ios/` — native iOS project for Vonix Client (`com.vonix.app`)
- `ios-business/` — native iOS project for Vonix Business (`com.vonix.business`)
- `android/` — native Android project
- Icon and splash image assets under `assets/`

## Vonix logo identity

- `assets/images/logo.jpg`
- `assets/images/logobuss.jpg`
- `components/VonixLogo.tsx` — existing logo drawing
- `components/HeaderLogo.tsx` — existing logo drawing

The logo may only be placed, positioned, or sized inside new layouts; never alter its artwork or drawing implementation.

## Carbonic, 3D assets, and rendering

- `assets/3d/` — all 3D files, textures, materials, model documentation, and image assets colocated with the models
- `components/ModelPreviewArtwork.tsx`
- `components/RideVehicleArtwork.tsx`
- `components/DeliveryVehicleArtwork.tsx`
- `components/FoodCategoryArtwork.tsx`
- `components/map/Smooth3DVehicleMarker.tsx`
- `services/expoWebGLRenderer.ts`
- `services/useWebGLFallback.ts`

3D/model files and render/viewer implementations must not be edited, re-exported, moved, renamed, or deleted. Only their parent screen layout and containers may be redesigned.

## Pre-existing worktree note

At the start of `ui-redesign` (branched from `main` at `c21498d`), the working tree already contained uncommitted changes in several protected paths (`services/`, `hooks/`, `store/`, `config.ts`, `assets/3d/`, `components/HeaderLogo.tsx`, `components/VonixLogo.tsx`, `components/FoodCategoryArtwork.tsx`, `components/map/Smooth3DVehicleMarker.tsx`, `AGENTS.md`, `package.json`, lockfiles). These pre-existing worktree changes are preserved untouched and are not modified or staged by `ui-redesign` task commits.
