import { useRouter } from "expo-router";
import { AppText as Text, Dialog, PrimaryButton } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import type { CameraRef } from "@maplibre/maplibre-react-native";
import * as Location from "expo-location";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, RefreshControl, ScrollView, StyleSheet, Switch, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenHeader } from "@/components/ScreenHeader";
import { BusinessDemoBanner } from "@/components/BusinessDemoBanner";
import { PartnerDashboardLinks } from "@/components/PartnerDashboardLinks";
import { PartnerAccessGate } from "@/components/PartnerAccessGate";
import { Smooth3DVehicleMarker } from "@/components/map/Smooth3DVehicleMarker";
import { NavigationArrowMarker } from "@/components/map/NavigationArrowMarker";
import { VonixMap } from "@/components/map/VonixMap";
import { VonixRoute } from "@/components/map/VonixRoute";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import {
  distanceToRouteMeters,
  getNavigationProgress,
  requestOSRMRoute,
  type OSRMRoute,
} from "@/services/mapRouting";
import { useAppTheme } from "@/services/theme";
import type { Coordinate } from "@/type";
import {
  DriverApiError,
  sendMopedLocationOverTrackingSocket,
  sendDriverLocation,
  stopMopedTrackingSocket,
  verifyDriverStorePickup,
} from "@/services/driverApi";
import { bearingBetween, destinationPoint } from "@/services/vehicleMotion";
import {
  acceptMopedDelivery,
  advanceMopedDelivery,
  CourierApiError,
  fetchMopedCourierDashboard,
  setMopedCourierAvailability,
  submitMopedCourierApplication,
  type CourierDelivery,
  type CourierDeliveryStatus,
  type CourierOffer,
  type MopedCourierDashboard,
  type MopedCourierDocument,
  type MopedDocumentKind,
  type MopedLicenseCategory,
  type CourierReviewStatus,
} from "@/services/courier";
import { fetchVerificationStatus } from "@/services/biometrics";
import {
  getPartnerAccessToken,
  getPartnerApplicationId,
  getPartnerRole,
  type VerificationStatus,
} from "@/services/partnerOnboarding";

const documents: readonly {
  kind: MopedDocumentKind;
  title: string;
  detail: string;
}[] = [
  { kind: "identity_front", title: "Identity document · front", detail: "Government-issued ID" },
  { kind: "identity_back", title: "Identity document · back", detail: "Capture the reverse side" },
  { kind: "license_front", title: "Moped licence · front", detail: "Category A, AM, or A1" },
  { kind: "license_back", title: "Moped licence · back", detail: "Capture the reverse side" },
  { kind: "vehicle_registration", title: "Vehicle registration", detail: "Registration for the moped you will use" },
  { kind: "insulated_bag_photo", title: "Insulated delivery bag", detail: "Photograph the bag you will use for deliveries" },
];

const deliverySteps: readonly {
  status: CourierDeliveryStatus;
  label: string;
  action: string;
}[] = [
  { status: "accepted", label: "Accepted", action: "Start route to restaurant" },
  { status: "en_route_pickup", label: "Heading to restaurant", action: "Mark arrived at restaurant" },
  { status: "arrived", label: "Arrived", action: "Confirm package collected" },
  { status: "collected", label: "Collected", action: "Start delivery transit" },
  { status: "in_transit", label: "In transit", action: "Confirm delivered" },
  { status: "delivered", label: "Delivered", action: "Delivered" },
];

const formatAmd = (amount: number) =>
  `${new Intl.NumberFormat("hy-AM", { maximumFractionDigits: 0 }).format(amount)} ֏`;

function formatDistance(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

function formatArrivalTime(durationSeconds: number): string {
  return new Date(Date.now() + durationSeconds * 1000).toLocaleTimeString(
    "hy-AM",
    { hour: "2-digit", minute: "2-digit" },
  );
}

function maneuverIcon(
  modifier: string | undefined,
  type: string | undefined,
): React.ComponentProps<typeof Ionicons>["name"] {
  if (type === "roundabout" || type === "rotary") return "sync";
  if (modifier?.includes("left")) return "arrow-undo";
  if (modifier?.includes("right")) return "arrow-redo";
  if (modifier === "uturn") return "return-down-back";
  return "arrow-up";
}

function statusLabel(status: CourierReviewStatus): string {
  return {
    not_started: "Not started",
    pending: "Under review",
    activation_in_process: "Activation in process (24–36h)",
    on_hold: "Action required",
    approved: "Approved",
    rejected: "Needs attention",
  }[status];
}

function isReady(
  dashboard: MopedCourierDashboard | null,
  identityStatus: VerificationStatus | null,
): boolean {
  return (
    identityStatus === "approved" &&
    dashboard?.documentsStatus === "approved"
  );
}

export default function MopedCourierScreen() {
  return (
    <PartnerAccessGate allowedRoles={["moped_courier"]}>
      <MopedCourierContent />
    </PartnerAccessGate>
  );
}

function MopedCourierContent() {
  const router = useRouter();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const colors = tokens.colors;
  const styles = createStyles(tokens);
  const cameraRef = useRef<CameraView>(null);
  const navigationCameraRef = useRef<CameraRef>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [applicationId, setApplicationId] = useState("");
  const [identityStatus, setIdentityStatus] = useState<VerificationStatus | null>(null);
  const [dashboard, setDashboard] = useState<MopedCourierDashboard | null>(null);
  const [courierLocation, setCourierLocation] = useState<Coordinate | null>(null);
  const [courierHeading, setCourierHeading] = useState<number | undefined>();
  const previousCourierLocation = useRef<Coordinate | null>(null);
  const courierLocationRef = useRef<Coordinate | null>(null);
  const [navigationDelivery, setNavigationDelivery] = useState<CourierDelivery | CourierOffer | null>(null);
  const [navigationRoute, setNavigationRoute] = useState<{
    key: string;
    destination: Coordinate;
    route: OSRMRoute;
  } | null>(null);
  const fetchedNavigationRouteKey = useRef<string | null>(null);
  const reroutingNavigationRef = useRef(false);
  const attemptedDeviationRerouteRef = useRef(false);
  const rerouteControllerRef = useRef<AbortController | null>(null);
  const [navigationMapReady, setNavigationMapReady] = useState(false);
  const [captured, setCaptured] = useState<MopedCourierDocument[]>([]);
  const [licenseCategory, setLicenseCategory] = useState<MopedLicenseCategory>("AM");
  const [licensePlate, setLicensePlate] = useState("");
  const [insulatedBagVerified, setInsulatedBagVerified] = useState(false);
  const [captureIndex, setCaptureIndex] = useState<number | null>(null);
  const [pickupScanDeliveryId, setPickupScanDeliveryId] = useState<string | null>(null);
  const [pickupScanPayload, setPickupScanPayload] = useState("");
  const [pickupCameraReady, setPickupCameraReady] = useState(false);
  const [pickupCameraError, setPickupCameraError] = useState(false);
  const pickupScanLocked = useRef(false);
  const acceptingDelivery = useRef(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ title: string; description: string } | null>(null);
  const [error, setError] = useState("");

  const capturedByKind = useMemo(
    () => new Map(captured.map((document) => [document.kind, document])),
    [captured],
  );
  const normalizedPlate = licensePlate.trim().toUpperCase();
  const applicationReady =
    /^[A-Z0-9-]{3,12}$/.test(normalizedPlate) &&
    insulatedBagVerified &&
    documents.every((document) => capturedByKind.has(document.kind));
  const dispatchReady = isReady(dashboard, identityStatus);
  const activeDeliveryId = dashboard?.activeDelivery?.deliveryId;

  const loadStatus = useCallback(async () => {
    const [token, partnerApplicationId, role] = await Promise.all([
      getPartnerAccessToken(),
      getPartnerApplicationId(),
      getPartnerRole(),
    ]);
    if (!token || !partnerApplicationId || role !== "moped_courier") {
      throw new Error("Sign in with a moped courier partner account to continue.");
    }
    const identity = await fetchVerificationStatus();
    const courierDashboard = await fetchMopedCourierDashboard();
    return {
      applicationId: partnerApplicationId,
      identityStatus: identity.status,
      dashboard: courierDashboard,
    };
  }, []);

  const applyDashboard = useCallback((courierDashboard: MopedCourierDashboard) => {
    setDashboard(courierDashboard);
    if (courierDashboard.courierLocation) {
      courierLocationRef.current = courierDashboard.courierLocation;
      setCourierLocation(courierDashboard.courierLocation);
    }
  }, []);

  const applyStatus = useCallback(
    (status: Awaited<ReturnType<typeof loadStatus>>) => {
      setApplicationId(status.applicationId);
      setIdentityStatus(status.identityStatus);
      applyDashboard(status.dashboard);
    },
    [applyDashboard],
  );

  const refresh = useCallback(async (pullToRefresh = false) => {
    if (pullToRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      applyDashboard(await fetchMopedCourierDashboard());
    } catch (cause) {
      console.warn("Could not load moped courier status.", cause);
      setError(cause instanceof Error ? cause.message : "Could not load courier status.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [applyDashboard]);

  const updateCourierLocation = useCallback(async () => {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== "granted") {
      throw new Error("Allow location access to receive nearby courier deliveries.");
    }
    let position = await Location.getLastKnownPositionAsync();
    if (
      !position ||
      Date.now() - position.timestamp > 30_000 ||
      (position.coords.accuracy !== null && position.coords.accuracy > 50)
    ) {
      try {
        position = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        });
      } catch (cause) {
        throw new Error(
          "Your current location is unavailable. Enable Location Services or set a simulator location and try again.",
          { cause },
        );
      }
    }
    const nextLocation = {
      lat: position.coords.latitude,
      lng: position.coords.longitude,
    };
    const gpsHeading =
      position.coords.heading !== null &&
        Number.isFinite(position.coords.heading) &&
        position.coords.heading >= 0
        ? position.coords.heading
        : undefined;
    const previousLocation = previousCourierLocation.current;
    const moved =
      previousLocation !== null &&
      (previousLocation.lat !== nextLocation.lat ||
        previousLocation.lng !== nextLocation.lng);
    if (gpsHeading !== undefined) {
      setCourierHeading(gpsHeading);
    } else if (moved && previousLocation) {
      setCourierHeading(bearingBetween(previousLocation, nextLocation));
    }
    previousCourierLocation.current = nextLocation;
    courierLocationRef.current = nextLocation;
    const telemetry = {
      ...nextLocation,
      mocked: position.mocked ?? false,
      accuracyM: position.coords.accuracy ?? 10_000,
      recordedAt: new Date(position.timestamp).toISOString(),
      ...(gpsHeading === undefined ? {} : { headingDeg: gpsHeading }),
      ...(position.coords.speed !== null && Number.isFinite(position.coords.speed)
        ? { speedMps: Math.max(0, position.coords.speed) }
        : {}),
    };
    const activeDeliveryId = dashboard?.activeDelivery?.deliveryId;
    if (activeDeliveryId) {
      await sendMopedLocationOverTrackingSocket(activeDeliveryId, telemetry);
    } else {
      await sendDriverLocation(telemetry);
    }
    setCourierLocation(nextLocation);
  }, [dashboard?.activeDelivery?.deliveryId]);

  useEffect(() => {
    let active = true;
    void loadStatus()
      .then(applyStatus)
      .catch((cause: unknown) => {
        if (!active) return;
        console.warn("Could not load moped courier status.", cause);
        setError(cause instanceof Error ? cause.message : "Could not load courier status.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyStatus, loadStatus]);

  useEffect(() => {
    if (!dashboard?.online || !dispatchReady || captureIndex !== null || pickupScanDeliveryId) return;
    const locationInterval = setInterval(() => {
      if (
        activeDeliveryId &&
        navigationDelivery?.deliveryId === activeDeliveryId
      ) return;
      void updateCourierLocation().catch((cause: unknown) => {
        console.warn("Moped courier location update is unavailable.", cause);
      });
    }, activeDeliveryId ? 5_000 : 15_000);
    const statusInterval = setInterval(() => {
      void fetchMopedCourierDashboard()
        .then((courierDashboard) => {
          applyDashboard(courierDashboard);
          setError("");
        })
        .catch((cause: unknown) => {
          console.warn("Could not refresh moped delivery offers.", cause);
          setError(cause instanceof Error ? cause.message : "Could not refresh delivery offers.");
        });
    }, dashboard?.offers.length ? 5_000 : 15_000);
    return () => {
      clearInterval(locationInterval);
      clearInterval(statusInterval);
    };
  }, [
    applyDashboard,
    captureIndex,
    activeDeliveryId,
    dashboard?.online,
    dashboard?.offers.length,
    dispatchReady,
    navigationDelivery?.deliveryId,
    pickupScanDeliveryId,
    updateCourierLocation,
  ]);

  const startCapture = async (documentIndex: number) => {
    setError("");
    try {
      const permission = cameraPermission?.granted
        ? cameraPermission
        : await requestCameraPermission();
      if (!permission.granted) {
        throw new Error("Camera access is required to capture courier documents.");
      }
      setCaptureIndex(documentIndex);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Camera permission is unavailable.");
    }
  };

  const startPickupScan = async (deliveryId: string) => {
    setError("");
    try {
      const permission = cameraPermission?.granted
        ? cameraPermission
        : await requestCameraPermission();
      if (!permission.granted) {
        throw new Error("Camera access is required to verify store pickup.");
      }
      pickupScanLocked.current = false;
      setPickupCameraReady(false);
      setPickupCameraError(false);
      setPickupScanPayload("");
      setPickupScanDeliveryId(deliveryId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Camera permission is unavailable.");
    }
  };

  const verifyScannedPickup = async (payload: string) => {
    const deliveryId = pickupScanDeliveryId;
    if (!deliveryId || pickupScanLocked.current) return;
    pickupScanLocked.current = true;
    setBusy(deliveryId);
    setError("");
    try {
      await verifyDriverStorePickup(deliveryId, payload);
      setPickupScanDeliveryId(null);
      setNotice({
        title: "Pickup confirmed",
        description: "The QR code matches this delivery. You can continue to the customer.",
      });
      await refresh(true);
    } catch (cause) {
      if (cause instanceof DriverApiError) {
        switch (cause.code) {
          case "PICKUP_QR_ORDER_MISMATCH":
            setError("This QR code belongs to a different order. Check the merchant display for your active delivery and scan its QR code.");
            break;
          case "INVALID_PICKUP_QR":
            setError("This is not a valid Vonix pickup QR code. Scan the QR code shown for this delivery.");
            break;
          case "PICKUP_QR_MISMATCH":
            setError("This QR code does not match the pickup code for this order. Ask the merchant to refresh the QR code.");
            break;
          case "PICKUP_VERIFICATION_RATE_LIMITED":
            setError("Too many scan attempts. Ask the merchant to refresh the pickup QR, then try again.");
            break;
          default:
            console.error("Moped store pickup QR verification failed.", cause);
            setError(cause.message);
        }
      } else {
        console.error("Moped store pickup QR verification failed.", cause);
        setError(cause instanceof Error ? cause.message : "Could not verify store pickup.");
      }
      pickupScanLocked.current = false;
    } finally {
      setBusy("");
    }
  };

  const captureDocument = async () => {
    const currentDocument = captureIndex === null ? null : documents[captureIndex];
    if (!cameraRef.current || !currentDocument) {
      setError("Camera is not ready. Please try again.");
      return;
    }
    setBusy("capture");
    setError("");
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.9,
        exif: false,
      });
      if (!photo?.uri) throw new Error("The camera did not return an image.");
      setCaptured((current) => [
        ...current.filter((item) => item.kind !== currentDocument.kind),
        { kind: currentDocument.kind, uri: photo.uri },
      ]);
      setCaptureIndex((current) =>
        current !== null && current + 1 < documents.length ? current + 1 : null,
      );
    } catch (cause) {
      console.error("Could not capture moped courier document.", cause);
      setError(cause instanceof Error ? cause.message : "Document capture failed.");
    } finally {
      setBusy("");
    }
  };

  const submitApplication = async () => {
    if (!applicationReady || !applicationId) {
      setError("Complete every document, licence category, number plate, and bag confirmation.");
      return;
    }
    setBusy("submit");
    setError("");
    try {
      const result = await submitMopedCourierApplication({
        applicationId,
        licenseCategory,
        licensePlate: normalizedPlate,
        insulatedBagVerified,
        documents: captured,
      });
      await refresh(true);
      if (result.status === "pending") {
        setNotice({
          title: "Application received",
          description: "Your moped documents were submitted for server review.",
        });
      } else if (result.status === "rejected") {
        setNotice({
          title: "Review needs attention",
          description: "The courier service could not approve this submission. Check the documents and contact support if needed.",
        });
      }
    } catch (cause) {
      console.error("Moped courier application submission failed.", cause);
      setError(cause instanceof Error ? cause.message : "Could not submit courier documents.");
    } finally {
      setBusy("");
    }
  };

  const checkDispatchEligibility = async () => {
    if (!applicationId) throw new Error("Your partner application could not be loaded.");
    const identity = await fetchVerificationStatus();
    const courierDashboard = await fetchMopedCourierDashboard();
    setIdentityStatus(identity.status);
    applyDashboard(courierDashboard);
    if (identity.status !== "approved" || courierDashboard.documentsStatus !== "approved") {
      throw new Error("Dispatch is locked until Vonix has approved your identity and moped documents.");
    }
    return courierDashboard;
  };

  const setOnline = async (online: boolean) => {
    setBusy("availability");
    setError("");
    try {
      if (online) {
        await checkDispatchEligibility();
        await updateCourierLocation();
      }
      const confirmedOnline = await setMopedCourierAvailability(online);
      setDashboard((current) => current ? { ...current, online: confirmedOnline } : current);
      await refresh(true);
    } catch (cause) {
      console.error("Could not update moped courier availability.", cause);
      setError(cause instanceof Error ? cause.message : "Could not update availability.");
    } finally {
      setBusy("");
    }
  };

  const acceptDelivery = async (
    deliveryId: string,
  ): Promise<CourierDelivery | null> => {
    if (acceptingDelivery.current) return null;
    acceptingDelivery.current = true;
    setBusy(deliveryId);
    setError("");
    try {
      const currentDashboard = await checkDispatchEligibility();
      if (currentDashboard.activeDelivery) {
        setError("Complete your active delivery before accepting another.");
        return null;
      }
      const acceptedDelivery = await acceptMopedDelivery(deliveryId);
      setNavigationDelivery((current) =>
        current?.deliveryId === deliveryId ? acceptedDelivery : current,
      );
      await refresh(true);
      return acceptedDelivery;
    } catch (cause) {
      if (
        cause instanceof CourierApiError &&
        ["COURIER_BUSY", "DUPLICATE_REQUEST", "DELIVERY_ALREADY_ASSIGNED"].includes(
          cause.code ?? "",
        )
      ) {
        try {
          const currentDashboard = await fetchMopedCourierDashboard();
          setDashboard(currentDashboard);
          if (currentDashboard.activeDelivery?.deliveryId === deliveryId) {
            setError("");
            setNavigationDelivery((current) =>
              current?.deliveryId === deliveryId
                ? currentDashboard.activeDelivery
                : current,
            );
            return currentDashboard.activeDelivery;
          } else if (cause.code === "COURIER_BUSY") {
            setError("An active delivery was found. Complete it before accepting another.");
          } else if (cause.code === "DUPLICATE_REQUEST") {
            setError("This delivery request was already processed. Refresh the offers before trying again.");
          } else {
            setError("Another courier accepted this delivery first. Refresh the offers to see current requests.");
          }
        } catch (refreshCause) {
          console.error("Could not reconcile moped delivery acceptance.", refreshCause);
          setError(
            refreshCause instanceof Error
              ? refreshCause.message
              : "Could not confirm whether the delivery was accepted.",
          );
        }
      } else {
        console.error("Could not accept moped delivery.", cause);
        setError(cause instanceof Error ? cause.message : "Could not accept delivery.");
      }
      return null;
    } finally {
      acceptingDelivery.current = false;
      setBusy("");
    }
  };

  const advanceDelivery = async (delivery: CourierDelivery) => {
    setBusy(delivery.deliveryId);
    setError("");
    try {
      await checkDispatchEligibility();
      await advanceMopedDelivery(delivery.deliveryId, delivery.status);
      await refresh(true);
    } catch (cause) {
      console.error("Could not advance moped delivery.", cause);
      setError(cause instanceof Error ? cause.message : "Could not update delivery.");
    } finally {
      setBusy("");
    }
  };

  const openNavigation = (delivery: CourierDelivery | CourierOffer) => {
    setNavigationRoute(null);
    setNavigationMapReady(false);
    fetchedNavigationRouteKey.current = null;
    rerouteControllerRef.current?.abort();
    rerouteControllerRef.current = null;
    reroutingNavigationRef.current = false;
    attemptedDeviationRerouteRef.current = false;
    setNavigationDelivery(delivery);
    if (!courierLocation) void updateCourierLocation();
  };

  const openIdentityVerification = () => {
    if (!applicationId) return;
    router.push({
      pathname: "/verification",
      params: { applicationId, role: "moped_courier" },
    });
  };

  const activeDelivery = dashboard?.activeDelivery ?? null;
  useEffect(() => {
    if (!dashboard?.online || !activeDelivery?.deliveryId) {
      stopMopedTrackingSocket();
    }
    return () => stopMopedTrackingSocket();
  }, [activeDelivery?.deliveryId, dashboard?.online]);

  const navigationCustomerLeg =
    navigationDelivery !== null &&
    "status" in navigationDelivery &&
    (navigationDelivery.status === "collected" ||
      navigationDelivery.status === "in_transit" ||
      navigationDelivery.status === "delivered");
  const navigationOrigin = courierLocation;
  const navigationDestination = navigationDelivery
    ? navigationCustomerLeg
      ? navigationDelivery.dropoff.location
      : navigationDelivery.pickup.location
    : null;
  const navigationDestinationLat = navigationDestination?.lat;
  const navigationDestinationLng = navigationDestination?.lng;
  const navigationPickup = navigationDelivery?.pickup.location;
  const navigationPickupLat = navigationPickup?.lat;
  const navigationPickupLng = navigationPickup?.lng;
  const navigationDeliveryId = navigationDelivery?.deliveryId;
  const navigationRouteKey = navigationDeliveryId
    ? `${navigationDeliveryId}:${navigationCustomerLeg ? "dropoff" : "pickup"}`
    : null;
  const navigationTitle = navigationCustomerLeg
    ? "Navigate to customer"
    : "Navigate to merchant";
  const navigationIsAccepted =
    navigationDelivery !== null &&
    activeDelivery?.deliveryId === navigationDelivery.deliveryId;

  useEffect(() => {
    if (!navigationDeliveryId) return;
    let stopped = false;
    let subscription: Location.LocationSubscription | undefined;
    void (async () => {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (stopped) return;
      if (!permission.granted) {
        throw new Error("Allow location access to follow your courier route.");
      }
      const nextSubscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High,
          distanceInterval: 15,
          timeInterval: 2_000,
        },
        (position) => {
          if (stopped) return;
          const nextLocation = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          };
          const previousLocation = previousCourierLocation.current;
          const gpsHeading =
            position.coords.heading !== null &&
            Number.isFinite(position.coords.heading) &&
            position.coords.heading >= 0
              ? position.coords.heading
              : undefined;
          if (gpsHeading !== undefined) {
            setCourierHeading(gpsHeading);
          } else if (
            previousLocation &&
            (previousLocation.lat !== nextLocation.lat ||
              previousLocation.lng !== nextLocation.lng)
          ) {
            setCourierHeading(bearingBetween(previousLocation, nextLocation));
          }
          previousCourierLocation.current = nextLocation;
          courierLocationRef.current = nextLocation;
          setCourierLocation(nextLocation);
          if (activeDelivery?.deliveryId) {
            void sendMopedLocationOverTrackingSocket(
              activeDelivery.deliveryId,
              {
                ...nextLocation,
                mocked: position.mocked ?? false,
                accuracyM: position.coords.accuracy ?? 10_000,
                recordedAt: new Date(position.timestamp).toISOString(),
                ...(gpsHeading === undefined ? {} : { headingDeg: gpsHeading }),
                ...(position.coords.speed !== null &&
                Number.isFinite(position.coords.speed)
                  ? { speedMps: Math.max(0, position.coords.speed) }
                  : {}),
              },
            ).catch((cause: unknown) => {
              console.warn("Could not stream moped GPS telemetry.", cause);
            });
          }
        },
      );
      if (stopped) nextSubscription.remove();
      else subscription = nextSubscription;
    })().catch((cause: unknown) => {
      if (stopped) return;
      console.warn("Could not start live moped navigation location.", cause);
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not start live location for navigation.",
      );
    });
    return () => {
      stopped = true;
      subscription?.remove();
    };
  }, [activeDelivery?.deliveryId, navigationDeliveryId]);

  useEffect(() => {
    if (
      !navigationRouteKey ||
      navigationDestinationLat === undefined ||
      navigationDestinationLng === undefined ||
      navigationPickupLat === undefined ||
      navigationPickupLng === undefined
    ) return;
    if (fetchedNavigationRouteKey.current === navigationRouteKey) return;
    fetchedNavigationRouteKey.current = navigationRouteKey;
    const origin = courierLocationRef.current ?? {
      lat: navigationPickupLat,
      lng: navigationPickupLng,
    };
    const destination = {
      lat: navigationDestinationLat,
      lng: navigationDestinationLng,
    };
    const controller = new AbortController();
    void requestOSRMRoute(
      "moped",
      origin,
      destination,
      controller.signal,
      [],
      true,
    )
      .then((route) => {
        if (!route) throw new Error("Moped navigation routing is not configured.");
        setNavigationRoute({ key: navigationRouteKey, destination, route });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        fetchedNavigationRouteKey.current = null;
        console.error("Could not calculate the in-app moped route.", cause);
        setError(cause instanceof Error ? cause.message : "Could not calculate the route.");
      });
    return () => {
      controller.abort();
    };
  }, [
    navigationCustomerLeg,
    navigationRouteKey,
    navigationDestinationLat,
    navigationDestinationLng,
    navigationPickupLat,
    navigationPickupLng,
  ]);

  useEffect(() => {
    rerouteControllerRef.current?.abort();
    rerouteControllerRef.current = null;
    reroutingNavigationRef.current = false;
    attemptedDeviationRerouteRef.current = false;
    return () => {
      rerouteControllerRef.current?.abort();
      rerouteControllerRef.current = null;
      reroutingNavigationRef.current = false;
      attemptedDeviationRerouteRef.current = false;
    };
  }, [navigationRouteKey]);

  useEffect(() => {
    const route = navigationRoute;
    const location = courierLocation;
    const deviationMeters =
      route && location
        ? distanceToRouteMeters(route.route.coordinates, location)
        : 0;
    if (deviationMeters <= 50) {
      attemptedDeviationRerouteRef.current = false;
    }
    if (
      !route ||
      route.key !== navigationRouteKey ||
      !location ||
      reroutingNavigationRef.current ||
      deviationMeters <= 50 ||
      attemptedDeviationRerouteRef.current
    ) {
      return;
    }

    const controller = new AbortController();
    rerouteControllerRef.current = controller;
    reroutingNavigationRef.current = true;
    attemptedDeviationRerouteRef.current = true;
    void requestOSRMRoute(
      "moped",
      location,
      route.destination,
      controller.signal,
      [],
      true,
    )
      .then((nextRoute) => {
        if (nextRoute && !controller.signal.aborted) {
          setNavigationRoute({
            key: route.key,
            destination: route.destination,
            route: nextRoute,
          });
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          console.warn("Could not recalculate the moped route after leaving its path.", cause);
        }
      })
      .finally(() => {
        if (rerouteControllerRef.current === controller) {
          rerouteControllerRef.current = null;
          reroutingNavigationRef.current = false;
        }
      });
  }, [courierLocation, navigationRoute, navigationRouteKey]);

  const activeNavigationRoute =
    navigationRoute &&
    navigationRoute.key === navigationRouteKey &&
    navigationRoute.destination.lat === navigationDestinationLat &&
    navigationRoute.destination.lng === navigationDestinationLng
      ? navigationRoute.route
      : null;
  const navigationProgress = useMemo(
    () =>
      activeNavigationRoute && navigationOrigin
        ? getNavigationProgress(activeNavigationRoute, navigationOrigin)
        : null,
    [activeNavigationRoute, navigationOrigin],
  );
  const navigationBearing =
    courierHeading ??
    (activeNavigationRoute && activeNavigationRoute.coordinates.length > 1
      ? bearingBetween(
          activeNavigationRoute.coordinates[0],
          activeNavigationRoute.coordinates[1],
        )
      : undefined);

  useEffect(() => {
    if (!navigationMapReady || !navigationOrigin) return;
    const cameraBearing = navigationBearing ?? 0;
    const navigationCenter = destinationPoint(
      navigationOrigin,
      85,
      cameraBearing,
    );
    navigationCameraRef.current?.easeTo({
      center: [navigationCenter.lng, navigationCenter.lat],
      zoom: 18,
      pitch: 60,
      bearing: cameraBearing,
      padding: { top: 96, bottom: 250 },
      duration: 1_800,
      easing: "linear",
    });
  }, [navigationBearing, navigationMapReady, navigationOrigin]);
  const nextAction = activeDelivery
    ? activeDelivery.status === "arrived" &&
      activeDelivery.pickupVerificationRequired &&
      !activeDelivery.pickupVerified
      ? "Scan store QR to collect"
      : deliverySteps.find((step) => step.status === activeDelivery.status)?.action
    : undefined;

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <ScreenHeader
        title="Moped courier"
        onClose={() => router.replace("/driver")}
      />
      <BusinessDemoBanner />
      {pickupScanDeliveryId ? (
        <View style={styles.captureScreen}>
          <View style={styles.captureHeading}>
            <Text style={styles.title}>Scan the merchant QR code</Text>
            <Text style={styles.muted}>
              Scan the active pickup code shown by the merchant. The server verifies the order and PIN.
            </Text>
          </View>
          <View style={styles.pickupCameraFrame}>
            <CameraView
              key={pickupScanDeliveryId}
              active
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              facing="back"
              onCameraReady={() => setPickupCameraReady(true)}
              onMountError={({ message }) => {
                setPickupCameraReady(false);
                setPickupCameraError(true);
                setError(`Camera could not start: ${message}`);
              }}
              onBarcodeScanned={
                busy ? undefined : ({ data }) => void verifyScannedPickup(data)
              }
              style={StyleSheet.absoluteFill}
            />
            <View pointerEvents="none" style={styles.pickupQrGuide}>
              <View style={[styles.pickupQrCorner, styles.pickupQrCornerTopLeft]} />
              <View style={[styles.pickupQrCorner, styles.pickupQrCornerTopRight]} />
              <View style={[styles.pickupQrCorner, styles.pickupQrCornerBottomLeft]} />
              <View style={[styles.pickupQrCorner, styles.pickupQrCornerBottomRight]} />
            </View>
            {!pickupCameraReady && !pickupCameraError ? (
              <View pointerEvents="none" style={styles.cameraLoadingBadge}>
                <ActivityIndicator color={tokens.colors.onPrimary} size="small" />
                <Text style={styles.cameraLoadingText}>Starting camera…</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.scannerFallbackHint}>
            Center the full QR code in the square and hold steady. If the camera is unavailable, paste the merchant code below.
          </Text>
          <View style={styles.pickupCodeEntry}>
            <TextInput
              accessibilityLabel="Merchant pickup code"
              autoCapitalize="none"
              autoCorrect={false}
              multiline
              onChangeText={setPickupScanPayload}
              placeholder="Paste the merchant pickup code"
              placeholderTextColor={colors.muted}
              style={styles.pickupCodeInput}
              value={pickupScanPayload}
            />
            <ActionButton
              label="Verify pickup code"
              disabled={Boolean(busy) || !pickupScanPayload.trim()}
              onPress={() => void verifyScannedPickup(pickupScanPayload.trim())}
            />
          </View>
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <ActionButton
            label="Cancel scan"
            secondary
            disabled={Boolean(busy)}
            onPress={() => setPickupScanDeliveryId(null)}
          />
        </View>
      ) : navigationDelivery && navigationDestination ? (
        <View style={styles.navigationScreen}>
          <VonixMap
            cameraRef={navigationCameraRef}
            darkMode={darkMode}
            initialCenter={navigationOrigin ?? navigationDestination}
            initialZoom={18}
            initialPitch={60}
            pitchEnabled
            rotateEnabled
            onDidFinishRenderingMapFully={() => setNavigationMapReady(true)}
            style={StyleSheet.absoluteFill}
          >
            <Smooth3DVehicleMarker
              category="restaurant"
              coordinate={navigationDelivery.pickup.location}
              title="Merchant pickup"
              description={navigationDelivery.restaurant}
              deadReckoning={false}
            />
            <Smooth3DVehicleMarker
              category="flag"
              coordinate={navigationDelivery.dropoff.location}
              title="Customer drop-off"
              description={navigationDelivery.dropoff.label}
              deadReckoning={false}
            />
            {navigationOrigin ? (
              <NavigationArrowMarker
                coordinate={navigationOrigin}
                heading={navigationBearing ?? 0}
                mapBearing={navigationBearing ?? 0}
              />
            ) : null}
            {activeNavigationRoute ? (
              <VonixRoute
                id={`moped-navigation-${navigationDelivery.deliveryId}`}
                coordinates={activeNavigationRoute.coordinates}
                color={tokens.colors.textMuted}
              />
            ) : null}
          </VonixMap>
          <View style={styles.navigationGuidance}>
            <View style={styles.navigationGuidanceIcon}>
              <Ionicons
                name={maneuverIcon(
                  navigationProgress?.nextManeuver?.modifier,
                  navigationProgress?.nextManeuver?.type,
                )}
                size={29}
                color={colors.textMuted}
              />
            </View>
            <View style={styles.navigationGuidanceCopy}>
              <Text style={styles.navigationGuidanceDistance}>
                {navigationProgress?.distanceToNextManeuverMeters !== null &&
                navigationProgress?.distanceToNextManeuverMeters !== undefined
                  ? formatDistance(navigationProgress.distanceToNextManeuverMeters)
                  : "Continue"}
              </Text>
              <Text numberOfLines={1} style={styles.navigationGuidanceStreet}>
                {navigationProgress?.nextManeuver?.streetName ??
                  navigationProgress?.nextManeuver?.instruction ??
                  (navigationCustomerLeg
                    ? navigationDelivery.dropoff.label
                    : navigationDelivery.pickup.label)}
              </Text>
            </View>
          </View>
          <View style={styles.navigationBottomCard}>
            <Text numberOfLines={1} style={styles.navigationTitle}>
              {navigationTitle}
            </Text>
            <Text numberOfLines={2} style={styles.navigationAddress}>
              {navigationCustomerLeg
                ? navigationDelivery.dropoff.label
                : navigationDelivery.pickup.label}
            </Text>
            {activeNavigationRoute ? (
              <Text style={styles.navigationMetrics}>
                {formatDistance(navigationProgress?.remainingDistanceMeters ?? activeNavigationRoute.distanceMeters)} · {Math.max(1, Math.ceil((navigationProgress?.remainingDurationSeconds ?? activeNavigationRoute.durationSeconds) / 60))} min · Arrive {formatArrivalTime(navigationProgress?.remainingDurationSeconds ?? activeNavigationRoute.durationSeconds)}
              </Text>
            ) : (
              <Text style={styles.navigationMetrics}>Calculating the road route…</Text>
            )}
            {navigationIsAccepted ? (
              <Text style={styles.navigationMetrics}>
                Live delivery · {activeDelivery.status.replaceAll("_", " ")}
              </Text>
            ) : (
              <>
                <Text accessibilityRole="alert" style={styles.navigationOfferNotice}>
                  Offer preview · not accepted. The customer will not see live courier tracking until you accept this delivery.
                </Text>
                <ActionButton
                  label={busy === navigationDelivery.deliveryId ? "Accepting…" : "Accept delivery"}
                  disabled={Boolean(busy)}
                  onPress={() => {
                    void acceptDelivery(navigationDelivery.deliveryId);
                  }}
                />
              </>
            )}
            {activeDelivery?.deliveryId === navigationDelivery.deliveryId &&
            activeDelivery.status === "arrived" &&
            activeDelivery.pickupVerificationRequired &&
            !activeDelivery.pickupVerified ? (
              <ActionButton
                label="Scan restaurant pickup QR"
                onPress={() => void startPickupScan(activeDelivery.deliveryId)}
              />
            ) : null}
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => setNavigationDelivery(null)}
              style={styles.navigationBackToDeliveries}
            >
              <Text style={styles.navigationBackToDeliveriesText}>
                Back to deliveries
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.textMuted} />
          <Text style={styles.muted}>Checking courier and identity approval…</Text>
        </View>
      ) : captureIndex !== null ? (
        <View style={styles.captureScreen}>
          <View style={styles.captureHeading}>
            <Text style={styles.title}>{documents[captureIndex].title}</Text>
            <Text style={styles.muted}>{documents[captureIndex].detail}. Keep all edges visible and avoid glare.</Text>
          </View>
          <View style={styles.cameraFrame}>
            <CameraView
              ref={cameraRef}
              style={StyleSheet.absoluteFill}
              facing="back"
              mode="picture"
            />
            <View pointerEvents="none" style={styles.documentGuide} />
          </View>
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <View style={styles.captureButtons}>
            <ActionButton label="Cancel capture" secondary onPress={() => setCaptureIndex(null)} />
            <ActionButton
              label={busy === "capture" ? "Capturing…" : "Capture"}
              disabled={busy === "capture"}
              onPress={() => void captureDocument()}
            />
          </View>
          <Text style={styles.disclaimer}>
            A photo only records evidence. It does not confirm identity, document authenticity, or liveness.
          </Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh(true)}
              tintColor={colors.textMuted}
            />
          }
          keyboardShouldPersistTaps="handled"
        >
          {error ? <Text accessibilityRole="alert" style={styles.errorBanner}>{error}</Text> : null}
          {!dashboard && error ? (
            <ActionButton
              label="Back to courier portal"
              secondary
              onPress={() => router.replace("/driver")}
            />
          ) : null}
          {!dispatchReady ? (
            <View style={styles.reviewCard}>
              <View style={styles.reviewIcon}>
                <Ionicons name="shield-checkmark-outline" size={24} color={colors.textMuted} />
              </View>
              <Text style={styles.cardTitle}>Approval required before dispatch</Text>
              <Text style={styles.body}>
                Your identity and moped documents must be approved by Vonix before you can go online or receive deliveries.
              </Text>
              <StatusLine label="Identity verification" status={identityStatus ?? "not_started"} />
              <StatusLine
                label="Moped documents"
                status={dashboard?.documentsStatus ?? "not_started"}
              />
              {identityStatus !== "approved" ? (
                <ActionButton
                  label="Continue identity verification"
                  secondary
                  onPress={openIdentityVerification}
                />
              ) : null}
            </View>
          ) : null}

          {dashboard &&
          dashboard.documentsStatus !== "approved" &&
          dashboard.documentsStatus !== "pending" ? (
            <View style={styles.section}>
              <Text style={styles.title}>Moped courier documents</Text>
              <Text style={styles.body}>
                Capture the originals for manual/server review. Capturing or uploading a document is not proof that it is authentic.
              </Text>
              <View style={styles.fieldBlock}>
                <Text style={styles.fieldLabel}>Licence category</Text>
                <View style={styles.categoryRow}>
                  {(["A", "AM", "A1"] as const).map((category) => (
                    <TouchableOpacity
                      key={category}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: licenseCategory === category }}
                      onPress={() => setLicenseCategory(category)}
                      style={[
                        styles.categoryChip,
                        licenseCategory === category && styles.categoryChipSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.categoryText,
                          licenseCategory === category && styles.categoryTextSelected,
                        ]}
                      >
                        {category}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={styles.fieldLabel}>Moped registration plate</Text>
                <TextInput
                  accessibilityLabel="Moped registration plate"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={12}
                  onChangeText={setLicensePlate}
                  placeholder="Enter plate number"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                  value={licensePlate}
                />
                <Text style={styles.helper}>Use 3–12 letters, numbers, or hyphens.</Text>
              </View>
              <View style={styles.documentList}>
                {documents.map((document, index) => {
                  const photo = capturedByKind.get(document.kind);
                  return (
                    <View key={document.kind} style={styles.documentRow}>
                      {photo ? (
                        <Image source={{ uri: photo.uri }} style={styles.thumbnail} />
                      ) : (
                        <View style={styles.documentIcon}>
                          <Ionicons name="document-text-outline" size={19} color={colors.textMuted} />
                        </View>
                      )}
                      <View style={styles.documentCopy}>
                        <Text style={styles.documentTitle}>{document.title}</Text>
                        <Text style={styles.documentDetail}>
                          {photo ? "Captured on this device" : document.detail}
                        </Text>
                      </View>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={`${photo ? "Retake" : "Capture"} ${document.title}`}
                        onPress={() => void startCapture(index)}
                        style={styles.smallButton}
                      >
                        <Text style={styles.smallButtonText}>{photo ? "Retake" : "Capture"}</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
              <View style={styles.toggleCard}>
                <View style={styles.toggleCopy}>
                  <Text style={styles.documentTitle}>I have an insulated delivery bag</Text>
                  <Text style={styles.documentDetail}>
                    Confirm the bag is available and include its photo above.
                  </Text>
                </View>
                <Switch
                  accessibilityLabel="Confirm insulated delivery bag"
                  onValueChange={setInsulatedBagVerified}
                  trackColor={{ false: colors.border, true: colors.blue }}
                  value={insulatedBagVerified}
                />
              </View>
              <Text style={styles.disclaimer}>
                Document review and identity approval are completed by Vonix server-side. This capture flow does not perform liveness or authenticity checks.
              </Text>
              <ActionButton
                label={busy === "submit" ? "Submitting…" : "Submit for review"}
                disabled={!applicationReady || Boolean(busy)}
                onPress={() => void submitApplication()}
              />
            </View>
          ) : null}

          {dashboard?.documentsStatus === "pending" ? (
            <View style={styles.reviewCard}>
              <Ionicons name="time-outline" size={23} color={colors.textMuted} />
              <Text style={styles.cardTitle}>Moped documents under review</Text>
              <Text style={styles.body}>
                Vonix will make dispatch available after server review is complete.
              </Text>
            </View>
          ) : null}

          {dispatchReady ? (
            <View style={styles.section}>
              <View style={styles.dashboardHeader}>
                <View style={styles.flex}>
                  <Text style={styles.title}>Delivery dashboard</Text>
                  <Text style={styles.body}>Live offers from Vonix courier dispatch</Text>
                </View>
                <View style={styles.onlineSwitch}>
                  <Text style={styles.onlineLabel}>{dashboard?.online ? "Online" : "Offline"}</Text>
                  <Switch
                    accessibilityLabel="Courier availability"
                    disabled={Boolean(busy)}
                    onValueChange={(value) => void setOnline(value)}
                    trackColor={{ false: colors.border, true: colors.success }}
                    value={dashboard?.online ?? false}
                  />
                </View>
              </View>
              {activeDelivery ? (
                <DeliveryCard
                  delivery={activeDelivery}
                  busy={busy === activeDelivery.deliveryId}
                  actionLabel={nextAction ?? "Continue delivery"}
                  onAction={() => {
                    if (
                      activeDelivery.status === "arrived" &&
                      activeDelivery.pickupVerificationRequired &&
                      !activeDelivery.pickupVerified
                    ) {
                      void startPickupScan(activeDelivery.deliveryId);
                    } else {
                      void advanceDelivery(activeDelivery);
                    }
                  }}
                  onNavigate={() => void openNavigation(activeDelivery)}
                />
              ) : null}
              {!activeDelivery ? dashboard?.offers.map((offer) => (
                <DeliveryCard
                  key={offer.deliveryId}
                  delivery={offer}
                  busy={busy === offer.deliveryId}
                  actionLabel="Accept delivery"
                  onAction={() => void acceptDelivery(offer.deliveryId)}
                  onNavigate={() => void openNavigation(offer)}
                  offer
                />
              )) : null}
              {!activeDelivery && !dashboard?.offers.length ? (
                <View style={styles.emptyCard}>
                  <Ionicons name="bicycle-outline" size={25} color={colors.muted} />
                  <Text style={styles.documentTitle}>
                    {dashboard?.online ? "Waiting for nearby deliveries" : "Go online to receive deliveries"}
                  </Text>
                  <Text style={styles.documentDetail}>
                    Offers and fares appear here only when provided by Vonix dispatch.
                  </Text>
                </View>
              ) : null}
              <PartnerDashboardLinks role="moped" />
            </View>
          ) : null}
        </ScrollView>
      )}
      <Dialog
        visible={notice !== null}
        title={notice?.title ?? ""}
        description={notice?.description}
        onClose={() => setNotice(null)}
      >
        <PrimaryButton label="Okay" onPress={() => setNotice(null)} />
      </Dialog>
    </SafeAreaView>
  );
}

function StatusLine({
  label,
  status,
}: {
  label: string;
  status: VerificationStatus;
}) {
  const { colors, styles } = useCourierTheme();
  const approved = status === "approved";
  return (
    <View style={styles.statusLine}>
      <Text style={styles.statusLabel}>{label}</Text>
      <View style={styles.statusValue}>
        <Ionicons
          name={approved ? "checkmark-circle" : "time-outline"}
          size={17}
          color={approved ? colors.success : colors.muted}
        />
        <Text style={[styles.statusText, approved && styles.approvedText]}>
          {statusLabel(status)}
        </Text>
      </View>
    </View>
  );
}

function DeliveryCard({
  delivery,
  busy,
  actionLabel,
  onAction,
  onNavigate,
  offer = false,
}: {
  delivery: CourierDelivery | CourierOffer;
  busy: boolean;
  actionLabel: string;
  onAction: () => void;
  onNavigate: () => void;
  offer?: boolean;
}) {
  const { styles } = useCourierTheme();
  const currentStep =
    "status" in delivery
      ? deliverySteps.find((step) => step.status === delivery.status)
      : undefined;
  const completed = "status" in delivery && delivery.status === "delivered";
  const capacityRatio = Math.min(1, delivery.packageWeightKg / 20);
  return (
    <View style={styles.deliveryCard}>
      <View style={styles.deliveryTopRow}>
        <View style={styles.flex}>
          <Text style={styles.cardTitle}>{delivery.restaurant}</Text>
          <Text style={styles.orderNumber}>Order #{delivery.orderNumber}</Text>
        </View>
        <View style={styles.payout}>
          <Text style={styles.payoutLabel}>Your payout</Text>
          <Text style={styles.fare}>{formatAmd(delivery.driverPayoutAmd)}</Text>
        </View>
      </View>
      {offer && "offerExpiresAt" in delivery ? (
        <OfferExpiryCountdown expiresAt={delivery.offerExpiresAt} />
      ) : null}
      <View style={styles.metricsRow}>
        <Metric icon="navigate-outline" text={formatDistance(delivery.distanceMeters)} />
        <Metric icon="cube-outline" text={`${delivery.packageCategory} · ${delivery.packageWeightKg} kg`} />
      </View>
      <View accessibilityLabel={`Package uses ${Math.round(capacityRatio * 100)} percent of the 20 kilogram courier limit`} style={styles.capacityBlock}>
        <View style={styles.capacityHeader}>
          <Text style={styles.capacityLabel}>Package capacity</Text>
          <Text style={styles.capacityValue}>
            {delivery.packageWeightKg} / 20 kg
          </Text>
        </View>
        <View style={styles.capacityTrack}>
          <View
            style={[
              styles.capacityFill,
              { width: `${Math.round(capacityRatio * 100)}%` },
            ]}
          />
        </View>
      </View>
      <View style={styles.routeInfo}>
        <View style={styles.routeMarker}>
          <View style={styles.pickupDot} />
          <View style={styles.routeLine} />
          <View style={styles.dropoffDot} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.routeLabel}>Restaurant pickup</Text>
          <Text numberOfLines={2} style={styles.routeAddress}>{delivery.pickup.label}</Text>
          <Text style={[styles.routeLabel, styles.dropoffLabel]}>Customer drop-off</Text>
          <Text numberOfLines={2} style={styles.routeAddress}>{delivery.dropoff.label}</Text>
        </View>
      </View>
      {!offer && "status" in delivery && currentStep ? (
        <Text style={styles.progressText}>Status · {currentStep.label}</Text>
      ) : null}
      <View style={styles.actionRow}>
        {!offer ? (
          <ActionButton
            label="Moped navigation"
            secondary
            onPress={onNavigate}
          />
        ) : null}
        <ActionButton
          label={completed ? "Delivered" : busy ? "Updating…" : actionLabel}
          disabled={busy || completed}
          onPress={onAction}
        />
      </View>
    </View>
  );
}

function OfferExpiryCountdown({ expiresAt }: { expiresAt: string }) {
  const { colors, styles } = useCourierTheme();
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  useEffect(() => {
    const update = () =>
      setSecondsRemaining(
        Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1_000)),
      );
    update();
    const interval = setInterval(update, 1_000);
    return () => clearInterval(interval);
  }, [expiresAt]);

  return (
    <View accessibilityLiveRegion="polite" style={styles.offerExpiry}>
      <Ionicons
        name="timer-outline"
        size={16}
        color={secondsRemaining > 0 ? colors.textMuted : colors.danger}
      />
      <Text
        style={[
          styles.offerExpiryText,
          secondsRemaining === 0 && styles.offerExpiredText,
        ]}
      >
        {secondsRemaining > 0
          ? `Accept within ${Math.floor(secondsRemaining / 60)}:${String(secondsRemaining % 60).padStart(2, "0")}`
          : "Offer expired · refreshing"}
      </Text>
    </View>
  );
}

function Metric({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  const { colors, styles } = useCourierTheme();
  return (
    <View style={styles.metric}>
      <Ionicons name={icon} size={15} color={colors.textMuted} />
      <Text style={styles.metricText}>{text}</Text>
    </View>
  );
}

function ActionButton({
  label,
  onPress,
  secondary = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
}) {
  const { styles } = useCourierTheme();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.button,
        secondary && styles.secondaryButton,
        disabled && styles.buttonDisabled,
      ]}
    >
      <Text style={[styles.buttonText, secondary && styles.secondaryButtonText]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function useCourierTheme() {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const colors = tokens.colors;
  return { colors, styles: createStyles(tokens) };
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  navigationScreen: { flex: 1, position: "relative", overflow: "hidden" },
  navigationTitle: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  navigationAddress: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  navigationMetrics: { color: tokens.colors.textMuted, fontSize: tokens.typography.caption.fontSize, fontWeight: "600", fontVariant: ["tabular-nums"] },
  navigationOfferNotice: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
    lineHeight: tokens.typography.caption.lineHeight,
  },
  navigationGuidance: {
    position: "absolute",
    top: tokens.spacing.md,
    left: tokens.spacing.md,
    right: tokens.spacing.md,
    minHeight: 84,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
    elevation: 6,
  },
  navigationGuidanceIcon: {
    width: 52,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.blueSoft,
  },
  navigationGuidanceCopy: { flex: 1, gap: tokens.spacing.xxs },
  navigationGuidanceDistance: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "700",
  },
  navigationGuidanceStreet: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  navigationBottomCard: {
    position: "absolute",
    left: tokens.spacing.md,
    right: tokens.spacing.md,
    bottom: tokens.spacing.md,
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
    elevation: 8,
  },
  navigationBackToDeliveries: {
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    marginTop: tokens.spacing.xxs,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.soft,
  },
  navigationBackToDeliveriesText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  content: { padding: tokens.spacing.lg, paddingBottom: 40, gap: tokens.spacing.lg },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: tokens.spacing.md, padding: tokens.spacing.xl },
  captureScreen: { flex: 1, padding: tokens.spacing.lg, gap: tokens.spacing.md },
  captureHeading: { gap: tokens.spacing.sm },
  pickupCameraFrame: {
    height: 280,
    overflow: "hidden",
    borderRadius: 22,
    backgroundColor: tokens.colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  pickupQrGuide: {
    width: 244,
    height: 244,
    alignSelf: "center",
  },
  pickupQrCorner: {
    position: "absolute",
    width: 34,
    height: 34,
    borderColor: tokens.colors.onPrimary,
    borderWidth: 4,
    borderRadius: 9,
  },
  pickupQrCornerTopLeft: {
    top: 0,
    left: 0,
    borderRightWidth: 0,
    borderBottomWidth: 0,
  },
  pickupQrCornerTopRight: {
    top: 0,
    right: 0,
    borderLeftWidth: 0,
    borderBottomWidth: 0,
  },
  pickupQrCornerBottomLeft: {
    bottom: 0,
    left: 0,
    borderRightWidth: 0,
    borderTopWidth: 0,
  },
  pickupQrCornerBottomRight: {
    bottom: 0,
    right: 0,
    borderLeftWidth: 0,
    borderTopWidth: 0,
  },
  cameraLoadingBadge: {
    position: "absolute",
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: "rgba(15, 23, 42, 0.78)",
  },
  cameraLoadingText: {
    color: tokens.colors.onPrimary,
    fontSize: 12,
    fontWeight: "700",
  },
  scannerFallbackHint: {
    color: tokens.colors.muted,
    fontSize: 11,
    lineHeight: 16,
  },
  pickupCodeEntry: { gap: 8 },
  pickupCodeInput: {
    minHeight: 54,
    maxHeight: 92,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: 14,
    color: tokens.colors.text,
    backgroundColor: tokens.colors.white,
    fontSize: 12,
    textAlignVertical: "top",
  },
  cameraFrame: {
    flex: 1,
    minHeight: 280,
    overflow: "hidden",
    borderRadius: 22,
    backgroundColor: tokens.colors.ink,
  },
  documentGuide: {
    position: "absolute",
    top: "22%",
    left: "8%",
    right: "8%",
    bottom: "22%",
    borderWidth: 2,
    borderColor: tokens.colors.onPrimary,
    borderRadius: 18,
  },
  captureButtons: { flexDirection: "row", gap: tokens.spacing.md },
  section: { gap: tokens.spacing.md },
  title: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, lineHeight: tokens.typography.sectionTitle.lineHeight, fontWeight: "700" },
  cardTitle: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  orderNumber: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600" },
  body: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  muted: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  eyebrow: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600", letterSpacing: 0.4 },
  reviewCard: {
    gap: tokens.spacing.md,
    padding: tokens.spacing.lg,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  reviewIcon: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.blueSoft,
  },
  statusLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: tokens.sizes.touchTarget,
    borderTopWidth: 1,
    borderTopColor: tokens.colors.border,
  },
  statusLabel: { color: tokens.colors.text, fontSize: 12, fontWeight: "700" },
  statusValue: { flexDirection: "row", alignItems: "center", gap: 6 },
  statusText: { color: tokens.colors.muted, fontSize: 12, fontWeight: "700" },
  approvedText: { color: tokens.colors.success },
  fieldBlock: { gap: 9 },
  fieldLabel: { color: tokens.colors.text, fontSize: 12, fontWeight: "700" },
  categoryRow: { flexDirection: "row", gap: 9, marginBottom: 7 },
  categoryChip: {
    minWidth: 62,
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.white,
  },
  categoryChipSelected: { borderColor: tokens.colors.blue, backgroundColor: tokens.colors.blueSoft },
  categoryText: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  categoryTextSelected: { color: tokens.colors.textMuted },
  input: {
    minHeight: 52,
    paddingHorizontal: tokens.spacing.md,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radii.button,
    color: tokens.colors.text,
    backgroundColor: tokens.colors.white,
    fontSize: tokens.typography.caption.fontSize,
  },
  helper: { color: tokens.colors.muted, fontSize: 11 },
  documentList: {
    overflow: "hidden",
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: 18,
    backgroundColor: tokens.colors.white,
  },
  documentRow: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: tokens.colors.border,
  },
  thumbnail: { width: 44, height: 44, borderRadius: 10, backgroundColor: tokens.colors.soft },
  documentIcon: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: tokens.colors.blueSoft,
  },
  documentCopy: { flex: 1, gap: 3 },
  documentTitle: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  documentDetail: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize, lineHeight: tokens.typography.captionSmall.lineHeight },
  smallButton: {
    minHeight: tokens.sizes.touchTarget,
    justifyContent: "center",
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blueSoft,
  },
  smallButtonText: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600" },
  toggleCard: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    paddingHorizontal: tokens.spacing.md,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.white,
  },
  toggleCopy: { flex: 1, gap: tokens.spacing.xxs },
  disclaimer: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize, lineHeight: tokens.typography.captionSmall.lineHeight },
  dashboardHeader: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm },
  onlineSwitch: { alignItems: "center", gap: tokens.spacing.xxs },
  onlineLabel: { color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600" },
  flex: { flex: 1 },
  deliveryCard: {
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.white,
  },
  deliveryTopRow: { flexDirection: "row", alignItems: "flex-start", gap: tokens.spacing.sm },
  offerExpiry: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    backgroundColor: "rgba(245, 158, 11, 0.1)",
  },
  offerExpiryText: { color: tokens.colors.textMuted, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  offerExpiredText: { color: tokens.colors.danger },
  fare: { color: tokens.colors.success, fontSize: tokens.typography.sectionTitle.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  payout: { alignItems: "flex-end", gap: tokens.spacing.xxs },
  payoutLabel: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600" },
  metricsRow: { flexDirection: "row", flexWrap: "wrap", gap: tokens.spacing.md },
  capacityBlock: { gap: tokens.spacing.xs },
  capacityHeader: { flexDirection: "row", justifyContent: "space-between", gap: tokens.spacing.sm },
  capacityLabel: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600" },
  capacityValue: { color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600", fontVariant: ["tabular-nums"] },
  capacityTrack: { height: 6, overflow: "hidden", borderRadius: 4, backgroundColor: tokens.colors.border },
  capacityFill: { height: 6, borderRadius: 4, backgroundColor: tokens.colors.blue },
  metric: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.xxs },
  metricText: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  routeInfo: { flexDirection: "row", gap: tokens.spacing.sm },
  routeMarker: { width: 16, alignItems: "center", paddingTop: 4 },
  pickupDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: tokens.colors.blue },
  routeLine: { width: 1, height: 25, backgroundColor: tokens.colors.border },
  dropoffDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: tokens.colors.burgundy },
  routeLabel: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600" },
  routeAddress: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  dropoffLabel: { marginTop: tokens.spacing.sm },
  progressText: { color: tokens.colors.textMuted, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  actionRow: { flexDirection: "row", gap: tokens.spacing.sm },
  button: {
    flex: 1,
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  buttonText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.caption.fontSize, fontWeight: "600", textAlign: "center" },
  secondaryButton: { borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.white },
  secondaryButtonText: { color: tokens.colors.text },
  buttonDisabled: { opacity: 0.55 },
  emptyCard: {
    alignItems: "center",
    gap: tokens.spacing.sm,
    padding: tokens.spacing.xl,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.white,
  },
  error: { color: tokens.colors.danger, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  errorBanner: {
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    color: tokens.colors.danger,
    backgroundColor: tokens.colors.dangerSoft,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
  },
});
