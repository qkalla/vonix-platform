import { api, getApiAccessToken } from "@/services/api";
import { hydratePersistedState, syncActiveOrderState } from "@/store/store";
import { initAuthState, isPersistedSignedOut } from "@/services/authState";
import { ensureRemoteConfig } from "@/services/promotions";
import {
  FOOD_FLUENT_CATEGORIES,
  MARKET_FLUENT_CATEGORIES,
} from "@/constants/fluentCategories";
import { Asset } from "expo-asset";

const SESSION_PROBE_TIMEOUT_MS = 3_500;
const CONFIG_PREFETCH_TIMEOUT_MS = 4_000;
const ASSET_PRELOAD_TIMEOUT_MS = 5_000;

let resolveDestinationContent: (() => void) | null = null;
let resolveDestinationLayout: (() => void) | null = null;
const destinationContentPromise = new Promise<void>((resolve) => {
  resolveDestinationContent = resolve;
});
const destinationLayoutPromise = new Promise<void>((resolve) => {
  resolveDestinationLayout = resolve;
});

/**
 * Called by the resolved destination screen (consumer Home, booking map,
 * partner entry, or an auth entry) once its initial content has loaded.
 */
export function markDestinationReady(): void {
  resolveDestinationContent?.();
}

/**
 * Called when the navigation host completes its first layout pass behind
 * the opaque splash overlay.
 */
export function markDestinationLayout(): void {
  resolveDestinationLayout?.();
}

/**
 * Splash completion requires BOTH: the destination screen finished loading
 * its initial content AND the navigation tree completed a layout pass.
 */
export function whenDestinationReady(): Promise<void> {
  return Promise.all([destinationContentPromise, destinationLayoutPromise]).then(
    () => undefined,
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}

/**
 * Decodes every critical visual asset into memory before the splash lifts:
 * the Fluent 3D category sets, ride/service artwork, and both brand logos —
 * so no category icon or service image pops in after the home screen shows.
 */
function preloadStartupAssets(): Promise<unknown> {
  const sources = [
    ...FOOD_FLUENT_CATEGORIES.map((c) => c.icon),
    ...MARKET_FLUENT_CATEGORIES.map((c) => c.icon),
    require("@/assets/images/LOGOVONIX.jpeg"),
    require("@/assets/images/business-logo-light.png"),
    require("@/assets/images/business-logo-dark.png"),
    require("@/assets/3d/ride_electric.png"),
    require("@/assets/3d/ride_start.png"),
    require("@/assets/3d/ride_business.png"),
    require("@/assets/3d/ride_comfort.png"),
    require("@/assets/3d/ride_fusion.png"),
    require("@/assets/3d/ride_multiplace.png"),
    require("@/assets/3d/delivery_moped.png"),
    require("@/assets/3d/food_pizza.png"),
    require("@/assets/3d/food_ramen.png"),
    require("@/assets/3d/pickup_box.png"),
    require("@/assets/3d/destination_flag.png"),
    require("@/assets/3d/cargo_medium_truck.png"),
    require("@/assets/3d/cargo_transit.png"),
    require("@/assets/3d/cargo_xl_van_cutout.png"),
  ];
  return Asset.loadAsync(sources).catch(() => undefined);
}

/**
 * Resolves when the app is genuinely ready to leave the splash: critical
 * images decoded, persisted trip state hydrated, the stored session token
 * readable, and — for signed-in users — the session verified against the
 * backend plus initial config/promo data prefetched. Every step is bounded
 * so a dead network can never trap the user on the splash screen.
 */
export async function whenAppReady(): Promise<void> {
  const persisted = hydratePersistedState();
  const signedOut = await isPersistedSignedOut().catch(() => false);
  const token = signedOut
    ? null
    : await withTimeout(
        getApiAccessToken().catch(() => null),
        SESSION_PROBE_TIMEOUT_MS,
      );
  const probe = token
    ? withTimeout(
        api
          .get<unknown>("/auth/me", {
            authenticated: true,
            retryOnUnauthorized: false,
          })
          .catch(() => null),
        SESSION_PROBE_TIMEOUT_MS,
      )
    : Promise.resolve(null);
  const authInit = withTimeout(initAuthState(), SESSION_PROBE_TIMEOUT_MS * 2);
  // After persisted state hydrates, reconcile the cached active trip with
  // the backend and sweep orphaned Live Activities — bounded so a dead
  // network can never delay the splash.
  const orderSync = withTimeout(
    persisted.then(() => syncActiveOrderState()).catch(() => undefined),
    SESSION_PROBE_TIMEOUT_MS * 2,
  );
  const configPrefetch = withTimeout(
    ensureRemoteConfig().catch(() => undefined),
    CONFIG_PREFETCH_TIMEOUT_MS,
  );
  const assetPreload = withTimeout(preloadStartupAssets(), ASSET_PRELOAD_TIMEOUT_MS);
  await Promise.allSettled([
    persisted,
    probe,
    authInit,
    orderSync,
    configPrefetch,
    assetPreload,
  ]);
}
