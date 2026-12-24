import { getApiAccessToken } from "@/services/api";
import { hydratePersistedState, store, syncActiveOrderState } from "@/store/store";
import { clearSignedOutSession } from "@/store/vonixSlices";
import { clearPassengerProfile } from "@/components/account/accountStorage";
import { clearAllDraftBaskets } from "@/services/draftBaskets";
import { saveActiveTripSnapshot } from "@/services/activeTripStorage";
import {
  getAuthState,
  initAuthState,
  isExplicitlySignedOut,
  isPersistedSignedOut,
  markSignedOut,
  refreshAuthState,
} from "@/services/authState";
import {
  ensureRemoteConfig,
  syncAppConfigFromBackend,
  syncPromotionsFromBackend,
} from "@/services/promotions";
import {
  FOOD_FLUENT_CATEGORIES,
  MARKET_FLUENT_CATEGORIES,
} from "@/constants/fluentCategories";
import { fetchActiveAnnouncements } from "@/services/announcements";
import { getCuratedRestaurants } from "@/services/foodOrders";
import { loadCachedOrigin } from "@/components/autoOrigin";
import * as Location from "expo-location";
import { reverseGeocodeClientFirst, cleanDescription } from "@/services/locationSearch";
import { setOrigin } from "@/store/vonixSlices";
import type { VonixPlace } from "@/type";
import { Asset } from "expo-asset";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import {
  getPartnerAccessToken,
  getPartnerApplicationId,
  getPartnerRole,
} from "@/services/partnerOnboarding";
import { fetchVerificationStatus } from "@/services/biometrics";

const STARTUP_HYDRATION_TIMEOUT_MS = 4_500;
const LOCATION_TIMEOUT_MS = 3_500;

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

function validPlace(value: unknown): value is VonixPlace {
  if (!value || typeof value !== "object") return false;
  const place = value as Partial<VonixPlace>;
  return (
    typeof place.description === "string" &&
    Boolean(place.description.trim()) &&
    typeof place.location?.lat === "number" &&
    Number.isFinite(place.location.lat) &&
    typeof place.location?.lng === "number" &&
    Number.isFinite(place.location.lng)
  );
}

/**
 * Hydrates a real device position only when permission is already granted.
 * The startup screen never triggers an OS permission prompt.
 */
async function resolveStartupLocation(): Promise<void> {
  const currentOrigin = store.getState().vonix.origin;
  if (validPlace(currentOrigin)) return;

  const cachedOrigin = await loadCachedOrigin();
  if (cachedOrigin) store.dispatch(setOrigin(cachedOrigin));

  const permission = await Location.getForegroundPermissionsAsync();
  if (!permission.granted) return;

  const lastKnown = await withTimeout(
    Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 }),
    LOCATION_TIMEOUT_MS,
  );
  const current = await withTimeout(
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
    LOCATION_TIMEOUT_MS,
  );
  const fix = current ?? lastKnown;
  if (!fix) return;

  const location = { lat: fix.coords.latitude, lng: fix.coords.longitude };
    const address = await withTimeout(
      reverseGeocodeClientFirst(location, "en"),
      LOCATION_TIMEOUT_MS,
    );
    const place: VonixPlace = {
      location,
      description:
        address && typeof address.description === "string"
          ? cleanDescription(address.description.trim())
          : "Your area",
    };
  store.dispatch(setOrigin(place));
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
 * Starts independent app hydration tasks while the launch video is visible.
 * All tasks are bounded by one global deadline so network or GPS failures
 * cannot hold the startup screen indefinitely.
 */
export async function whenAppReady(): Promise<void> {
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    deadlineTimer = setTimeout(resolve, STARTUP_HYDRATION_TIMEOUT_MS);
  });

  const persisted = withTimeout(hydratePersistedState(), STARTUP_HYDRATION_TIMEOUT_MS);
  const auth = (async () => {
    const signedOut = await isPersistedSignedOut().catch(() => false);
    if (signedOut) {
      await initAuthState().catch(() => undefined);
      return;
    }

    const token = await withTimeout(
      getApiAccessToken(),
      STARTUP_HYDRATION_TIMEOUT_MS,
    );
    await initAuthState().catch(() => undefined);
    if (token) await refreshAuthState().catch(() => undefined);

    // When no authenticated user exists, wipe every user-scoped persisted datum
    // so a previous account's profile, baskets, trip history, and active booking
    // can never leak into a guest / logged-out session.
    const postAuth = getAuthState();
    if (
      postAuth.status !== "signedIn" ||
      postAuth.isGuest ||
      postAuth.deactivated ||
      isExplicitlySignedOut()
    ) {
      store.dispatch(clearSignedOutSession());
      await saveActiveTripSnapshot(null);
      await clearPassengerProfile();
      await clearAllDraftBaskets();
    }
  })();
  const partnerAuth = IS_BUSINESS_APP
    ? Promise.all([
        getPartnerAccessToken(),
        getPartnerApplicationId(),
        getPartnerRole(),
      ]).then(async ([token, applicationId, role]) => {
        if (token && applicationId && role) {
          await fetchVerificationStatus().catch(() => undefined);
        }
      })
    : Promise.resolve();
  const location = withTimeout(resolveStartupLocation(), LOCATION_TIMEOUT_MS);
  const assets = withTimeout(preloadStartupAssets(), STARTUP_HYDRATION_TIMEOUT_MS);
  const promotions = withTimeout(
    Promise.all([
      ensureRemoteConfig(),
      syncAppConfigFromBackend(),
      syncPromotionsFromBackend(),
      fetchActiveAnnouncements("en"),
    ]).then(() => undefined),
    STARTUP_HYDRATION_TIMEOUT_MS,
  );
  const catalog = withTimeout(
    Promise.resolve()
      .then(() =>
        getCuratedRestaurants(
          "en",
          undefined,
          store.getState().vonix.origin?.location,
        ),
      )
      .then(() => undefined),
    STARTUP_HYDRATION_TIMEOUT_MS,
  );
  const orderSync = withTimeout(
    persisted.then(() => syncActiveOrderState()),
    STARTUP_HYDRATION_TIMEOUT_MS,
  );

  await Promise.race([
    Promise.allSettled([
      auth,
      partnerAuth,
      location,
      assets,
      promotions,
      catalog,
      orderSync,
    ]).then((results) => {
      for (const result of results) {
        if (result.status === "rejected") {
          console.warn(
            "A startup preload could not complete; live loading will continue after launch.",
            result.reason,
          );
        }
      }
    }),
    deadline,
  ]);
  if (deadlineTimer) clearTimeout(deadlineTimer);

  if (getAuthState().status === "loading") {
    markSignedOut();
  }
}
