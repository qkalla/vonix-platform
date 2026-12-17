import {
  AppText as Text,
  DangerButton,
  Dialog,
  PrimaryButton,
  SecondaryButton,
} from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { ActivityIndicator, Alert, Modal, KeyboardAvoidingView, LayoutAnimation, Linking, Platform, RefreshControl, Share, ScrollView, StyleSheet, Switch, TextInput, TouchableOpacity, View, AppState, useWindowDimensions } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useFocusEffect, useRouter } from "expo-router";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { runOnJS } from "react-native-worklets";
import {
  UserLocation,
  type CameraRef,
} from "@maplibre/maplibre-react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  acceptDriverOffer,
  driverEventsUrl,
  fetchDriverDashboard,
  fetchDriverWallet,
  fetchDriverZoneStatus,
  exportDriverCashReceiptSummaries,
  DriverAuthorizationError,
  getDriverAccessToken,
  parseDriverEvent,
  rejectDriverOffer,
  refreshDriverAccessToken,
  requestDriverOtpFirebase,
  sendDriverLocation,
  setDriverAvailability,
  updateDriverOrderStatus,
  verifyDriverStorePickup,
  captureProofOfDelivery,
  fetchFleetVehicles,
  startVehicleShift,
  endVehicleShift,
  type FleetVehicleOption,
  verifyDriverOtpFirebase,
  type DriverDashboardData,
  type DriverWalletData,
  type DriverZoneStatus,
  type DriverJob,
  type DriverOffer,
  type DriverPosition,
  type DriverStatusTransition,
} from "@/services/driverApi";
import { checkPhoneExists } from "@/services/otpService";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  loadDriverActiveTripSnapshot,
  saveDriverActiveTripSnapshot,
} from "@/services/driverActiveTripStorage";
import {
  loadDriverDashboardSnapshot,
  saveDriverDashboardSnapshot,
} from "@/services/driverDashboardStorage";
import {
  DRIVER_LOCATION_MAX_AGE_MS,
  driverLocationErrorMessage,
  getDriverPosition,
} from "@/services/driverLocation";
import { loadImagePicker } from "@/services/optionalImagePicker";
import type { Coordinate, RideOptions } from "@/type";
import {
  useTokens,
  type DesignTokens,
} from "@/components/ui/useTokens";
import { ScreenHeader } from "@/components/ScreenHeader";
import { BusinessDemoBanner } from "@/components/BusinessDemoBanner";
import { PartnerDashboardLinks } from "@/components/PartnerDashboardLinks";
import { OfflineNotice, ScreenState } from "@/components/ui/kit";
import { InteractiveSheet } from "@/components/InteractiveSheet";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";
import { MobilityArtwork } from "@/components/MobilityArtwork";
import { NavigationArrowMarker } from "@/components/map/NavigationArrowMarker";
import { Smooth3DVehicleMarker } from "@/components/map/Smooth3DVehicleMarker";
import { ModalAtmosphere } from "@/components/ModalAtmosphere";
import { VonixMap } from "@/components/map/VonixMap";
import { VonixRoute } from "@/components/map/VonixRoute";
import { useRouteOptions } from "@/hooks/useRouteOptions";
import { subscribeToOrderStatus } from "@/services/trackingSocket";
import { bearingBetween } from "@/services/vehicleMotion";
import {
  distanceToRouteMeters,
  getNavigationProgress,
  requestOSRMRoute,
  requestRouteOptions,
  trimRouteToLocation,
  type OSRMRoute,
  type OSRMManeuver,
} from "@/services/mapRouting";
import {
  colorRouteCoordinates,
  segmentsFromColors,
} from "@/services/routeConditions";
import {
  speakGuidance,
  type GuidanceKind,
} from "@/services/navigationVoice";
import type { RouteSegment } from "@/components/map/VonixRoute";
import { playVonixOrderChime } from "@/services/orderChime";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";

import { impactHaptic, selectionHaptic } from "@/services/haptics";
import {
  getPartnerRole,
  signInPartner,
  type PartnerRole,
} from "@/services/partnerOnboarding";
import { isValidE164Phone, requireE164Phone } from "@/services/phoneNumber";
import type { AppDispatch } from "@/store/store";
import {
  selectDriverNavigationMinimized,
  setDriverNavigationMinimized,
} from "@/store/vonixSlices";

const serviceDetails = {
  taxi: { label: "service.start", artwork: "taxi" as const },
  moped: { label: "service.moped", artwork: "moped" as const },
  cargo: { label: "service.cargo", artwork: "cargo" as const },
};
const DASHBOARD_REQUEST_TIMEOUT_MS = 3_000;
const DASHBOARD_LOADING_FALLBACK_MS = 1_000;
const DRIVER_LOCATION_MIN_DISTANCE_METERS = 15;
const DRIVER_LOCATION_MIN_INTERVAL_MS = 10_000;

function driverPositionFromLocation(
  position: Location.LocationObject,
): DriverPosition {
  const { coords } = position;
  const headingDeg =
    coords.heading !== null &&
    Number.isFinite(coords.heading) &&
    coords.heading >= 0 &&
    coords.heading <= 360
      ? coords.heading
      : undefined;
  return {
    lat: coords.latitude,
    lng: coords.longitude,
    mocked: position.mocked ?? false,
    accuracyM:
      coords.accuracy === null || coords.accuracy < 0
        ? 10_000
        : coords.accuracy,
    recordedAt: new Date(position.timestamp).toISOString(),
    ...(headingDeg === undefined ? {} : { headingDeg }),
    ...(coords.speed !== null && Number.isFinite(coords.speed)
      ? { speedMps: Math.max(0, coords.speed) }
      : {}),
  };
}

function distanceBetweenCoordinates(
  first: Coordinate,
  second: Coordinate,
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(second.lat - first.lat);
  const longitudeDelta = radians(second.lng - first.lng);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(first.lat)) *
      Math.cos(radians(second.lat)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

const statusDetails: Record<DriverJob["status"], string> = {
  accepted: "driver.headPickup",
  en_route_pickup: "driver.onWayPickup",
  in_progress: "driver.delivering",
};

function maneuverIcon(
  modifier: string | undefined,
  type?: string,
): React.ComponentProps<typeof Ionicons>["name"] {
  if (type === "roundabout" || type === "rotary") return "sync";
  if (modifier?.includes("left")) return "arrow-undo";
  if (modifier?.includes("right")) return "arrow-redo";
  if (modifier === "uturn") return "return-down-back";
  return "arrow-up";
};

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string,
): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | null = null;
  const timedOut = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timedOut]).finally(() => {
    if (timeout) clearTimeout(timeout);
  });
}

const formatAmd = (amount: number) =>
  `${new Intl.NumberFormat("hy-AM", { maximumFractionDigits: 0 }).format(amount)} ֏`;

function rideOptionLabels(
  options: RideOptions | undefined,
  t: (key: string) => string,
): string[] {
  if (!options) return [];
  return [
    options.childSeat ? t("rideOptions.childSeat") : "",
    options.petTransport ? t("rideOptions.pet") : "",
    options.bookForSomeoneElse
      ? `${t("rideOptions.bookForSomeone")}${options.passengerName ? `: ${options.passengerName}` : ""}`
      : "",
    ...options.accessibilityOptions.map((choice) =>
      t(`rideOptions.${choice}`),
    ),
    options.driverInstructions,
  ].filter(Boolean);
}

function maneuverGuidance(maneuver: OSRMManeuver): {
  kind: GuidanceKind;
  exit?: number;
  direction?: string;
} {
  const type = maneuver.type.toLowerCase();
  const modifier = (maneuver.modifier ?? "").toLowerCase();
  if (type === "arrive") return { kind: "arrive" };
  if (type.includes("roundabout") || type.includes("rotary")) {
    return maneuver.exit != null
      ? { kind: "roundabout", exit: maneuver.exit }
      : { kind: "roundaboutNoExit" };
  }
  if (type === "on ramp") return { kind: "onRamp" };
  if (type === "off ramp") return { kind: "offRamp" };
  if (type === "merge") return { kind: "merge" };
  if (type === "fork") return { kind: "fork" };
  if (type === "end of road") {
    const direction = modifier.includes("left")
      ? "left"
      : modifier.includes("right")
        ? "right"
        : "straight";
    return { kind: "endOfRoad", direction };
  }
  if (modifier === "uturn") return { kind: "uturn" };
  if (modifier.includes("sharp left")) return { kind: "turnSharpLeft" };
  if (modifier.includes("sharp right")) return { kind: "turnSharpRight" };
  if (modifier.includes("slight left")) return { kind: "turnSlightLeft" };
  if (modifier.includes("slight right")) return { kind: "turnSlightRight" };
  if (modifier.includes("left")) return { kind: "turnLeft" };
  if (modifier.includes("right")) return { kind: "turnRight" };
  if (type === "continue" || type === "new name") return { kind: "keepGoing" };
  return { kind: "continueStraight" };
}

function formatDistance(meters: number): string {
  return meters >= 1000
    ? `${(meters / 1000).toFixed(1)} km`
    : `${Math.round(meters)} m`;
}

function formatArrivalTime(durationSeconds: number): string {
  return new Date(Date.now() + durationSeconds * 1000).toLocaleTimeString(
    "hy-AM",
    { hour: "2-digit", minute: "2-digit" },
  );
}

function formatWaitDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
  const remainingSeconds = (seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remainingSeconds}`;
}

function OfferRadar() {
  const { tokens, styles } = useDriverTheme();
  const pulseOne = useSharedValue(0);
  const pulseTwo = useSharedValue(0);
  const pulseThree = useSharedValue(0);
  const ringOneStyle = useAnimatedStyle(() => ({
    opacity: 0.32 * (1 - pulseOne.value),
    transform: [{ scale: 0.55 + pulseOne.value * 1.15 }],
  }));
  const ringTwoStyle = useAnimatedStyle(() => ({
    opacity: 0.32 * (1 - pulseTwo.value),
    transform: [{ scale: 0.55 + pulseTwo.value * 1.15 }],
  }));
  const ringThreeStyle = useAnimatedStyle(() => ({
    opacity: 0.32 * (1 - pulseThree.value),
    transform: [{ scale: 0.55 + pulseThree.value * 1.15 }],
  }));

  useEffect(() => {
    const animate = (value: typeof pulseOne, delay: number) => {
      value.value = withDelay(
        delay,
        withRepeat(
          withTiming(1, { duration: 1900, easing: Easing.out(Easing.quad) }),
          -1,
          false,
        ),
      );
    };
    animate(pulseOne, 0);
    animate(pulseTwo, 630);
    animate(pulseThree, 1260);
  }, [pulseOne, pulseThree, pulseTwo]);

  return (
    <View
      accessibilityLabel="Scanning for nearby jobs"
      accessibilityRole="image"
      style={styles.radar}
    >
      <Animated.View style={[styles.radarRing, ringOneStyle]} />
      <Animated.View style={[styles.radarRing, ringTwoStyle]} />
      <Animated.View style={[styles.radarRing, ringThreeStyle]} />
      <View style={styles.radarCore}>
        <Ionicons name="navigate" size={22} color={tokens.colors.onPrimary} />
      </View>
    </View>
  );
}

function PickupWaitTimer({ startedAt }: { startedAt: string }) {
  const { t } = useLanguage();
  const { tokens, styles } = useDriverTheme();
  const [now, setNow] = useState<number | null>(null);
  const startedAtMs = Date.parse(startedAt);

  useEffect(() => {
    if (!Number.isFinite(startedAtMs)) return;
    const refreshTimeout = setTimeout(() => setNow(Date.now()), 0);
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => {
      clearTimeout(refreshTimeout);
      clearInterval(timer);
    };
  }, [startedAtMs]);

  if (!Number.isFinite(startedAtMs) || now === null) return null;
  const elapsedSeconds = Math.max(0, Math.floor((now - startedAtMs) / 1_000));
  const freeSecondsRemaining = Math.max(0, 4 * 60 - elapsedSeconds);
  const label =
    freeSecondsRemaining > 0
      ? t("driver.freeWaitRemaining").replace(
          "{time}",
          formatWaitDuration(freeSecondsRemaining),
        )
      : t("driver.waitChargesActive").replace(
          "{time}",
          formatWaitDuration(elapsedSeconds - 4 * 60),
        );

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.pickupWaitTimer,
        freeSecondsRemaining === 0 && styles.pickupWaitTimerCharged,
      ]}
    >
      <Ionicons
        name="time-outline"
        size={16}
        color={freeSecondsRemaining === 0 ? tokens.colors.textMuted : tokens.colors.textMuted}
      />
      <Text style={styles.pickupWaitTimerText}>{label}</Text>
    </View>
  );
}

/* eslint-disable react-hooks/immutability */
function RidePhaseSlider({
  label,
  disabled,
  onComplete,
}: {
  label: string;
  disabled: boolean;
  onComplete: () => Promise<boolean>;
}) {
  const { styles } = useDriverTheme();
  const tokens = useTokens();
  const translateX = useSharedValue(0);
  const trackWidth = useSharedValue(0);
  const thumbWidth = 54;
  const [completed, setCompleted] = useState(false);
  const [trackWidthLayout, setTrackWidthLayout] = useState(0);
  const maximumTranslation = Math.max(0, trackWidthLayout - thumbWidth);

  const completeSwipe = useCallback(() => {
    void onComplete()
      .then((success) => {
        if (success) {
          setCompleted(true);
          translateX.value = withSpring(maximumTranslation, {
            damping: 20,
            stiffness: 220,
          });
        } else {
          translateX.value = withSpring(0, { damping: 20, stiffness: 220 });
        }
      })
      .catch((cause: unknown) => {
        console.error("Ride phase slider action failed.", cause);
        translateX.value = withSpring(0, { damping: 20, stiffness: 220 });
      });
  }, [maximumTranslation, onComplete, translateX]);

  useEffect(() => {
    translateX.value = completed
      ? withSpring(maximumTranslation, { damping: 20, stiffness: 220 })
      : withSpring(0, { damping: 20, stiffness: 220 });
  }, [completed, label, maximumTranslation, translateX]);

  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!disabled && !completed)
        .activeOffsetX(8)
        .failOffsetY([-12, 12])
        .onUpdate((event) => {
          translateX.value = Math.max(
            0,
            Math.min(maximumTranslation, event.translationX),
          );
        })
        .onEnd(() => {
          if (
            maximumTranslation > 0 &&
            translateX.value >= maximumTranslation * 0.8
          ) {
            translateX.value = withSpring(maximumTranslation, {
              damping: 20,
              stiffness: 220,
            });
            runOnJS(completeSwipe)();
            return;
          }
          translateX.value = withSpring(0, { damping: 20, stiffness: 220 });
        }),
    [completeSwipe, completed, disabled, maximumTranslation, translateX],
  );
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <View
        accessibilityLabel={label}
        accessibilityRole="adjustable"
        onLayout={({ nativeEvent }) => {
          trackWidth.value = nativeEvent.layout.width;
          setTrackWidthLayout(nativeEvent.layout.width);
        }}
        style={[
          styles.phaseSlider,
          (disabled || completed) && styles.phaseSliderDisabled,
        ]}
      >
        <Text numberOfLines={1} style={styles.phaseSliderLabel}>
          {label}
        </Text>
        <Animated.View style={[styles.phaseSliderThumb, thumbStyle]}>
          <Ionicons name="chevron-forward" size={23} color={tokens.colors.text} />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}
/* eslint-enable react-hooks/immutability */

function PickupQrScanner({
  visible,
  busy,
  error,
  onClose,
  onScan,
}: {
  visible: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onScan: (payload: string) => Promise<void>;
}) {
  const { tokens, styles } = useDriverTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [scanHandled, setScanHandled] = useState(false);

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      transparent
      visible={visible}
    >
      <View style={styles.pickupScannerBackdrop}>
        <ModalAtmosphere />
        <View style={styles.pickupScannerCard}>
          <View style={styles.pickupScannerHeader}>
            <View style={styles.pickupScannerCopy}>
              <Text style={styles.pickupScannerTitle}>Verify store pickup</Text>
              <Text style={styles.pickupScannerSubtitle}>
                Scan the QR code shown by the store.
              </Text>
            </View>
            <TouchableOpacity
              accessibilityLabel="Close QR scanner"
              accessibilityRole="button"
              onPress={onClose}
              style={styles.navigationIconButton}
            >
              <Ionicons name="close" size={22} color={tokens.colors.text} />
            </TouchableOpacity>
          </View>
          {permission?.granted ? (
            <CameraView
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onBarcodeScanned={
                scanHandled || busy
                  ? undefined
                  : ({ data }) => {
                      setScanHandled(true);
                      void onScan(data).catch(() => setScanHandled(false));
                    }
              }
              facing="back"
              style={styles.pickupScannerCamera}
            />
          ) : (
            <View style={styles.pickupScannerPermission}>
              <Ionicons name="camera-outline" size={35} color={tokens.colors.textMuted} />
              <Text style={styles.pickupScannerSubtitle}>
                Camera access is needed to verify store pickups.
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => void requestPermission()}
                style={styles.scanPickupButton}
              >
                <Text style={styles.scanPickupText}>Allow camera access</Text>
              </TouchableOpacity>
            </View>
          )}
          {busy ? <ActivityIndicator color={tokens.colors.textMuted} /> : null}
          {error ? <Text accessibilityRole="alert" style={styles.pickupScannerError}>{error}</Text> : null}
        </View>
      </View>
    </Modal>
  );
}

function SignIn({
  onSignedIn,
}: {
  onSignedIn: () => Promise<void>;
}) {
  const { t } = useLanguage();
  const { tokens, styles } = useDriverTheme();
  const insets = useSafeAreaInsets();
  const [phone, setPhone] = useState("+374");
  const [code, setCode] = useState("");
  const [email, setEmail] = useState(
    __DEV__ ? "driver.e2e@vonix.local" : "",
  );
  const [password, setPassword] = useState("");
  const [verificationId, setVerificationId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendCode = async () => {
    if (!isValidE164Phone(phone)) {
      setError(t("driver.phoneError"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const e164Phone = requireE164Phone(phone);
      if (!(await checkPhoneExists(e164Phone, "Vonix Business"))) {
        setError(t("driver.phoneNotRegistered"));
        return;
      }
      setVerificationId(await requestDriverOtpFirebase(e164Phone));
    } catch (cause) {
      console.error("Driver sign-in code request failed.", cause);
      setError(t("driver.sendFailed"));
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async () => {
    if (!verificationId || !/^\d{6}$/.test(code)) {
      setError(t("driver.codeError"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await verifyDriverOtpFirebase({
        phoneNumber: phone,
        verificationId,
        code,
      });
      await onSignedIn();
    } catch (cause) {
      console.error("Driver sign-in code verification failed.", cause);
      setError(t("driver.verifyFailed"));
    } finally {
      setBusy(false);
    }
  };

  const signInDevelopmentAccount = async () => {
    const normalizedEmail = email.trim();
    if (!normalizedEmail || !password) {
      setError("Enter the local test account password to continue.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signInPartner({
        role: "ride_driver",
        identifier: normalizedEmail,
        password,
      });
      await onSignedIn();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Development sign-in failed.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={Platform.OS === "ios" ? insets.top : 0}
      style={styles.signInWrap}
    >
      <View style={styles.brandMark}>
        <Ionicons name="navigate" size={23} color={tokens.colors.text} />
      </View>
      <Text style={styles.signInTitle}>{t("driver.signIn")}</Text>
      <Text style={styles.signInDescription}>
        {t("driver.signInDescription")}
      </Text>
      {__DEV__ ? (
        <>
          <Text style={styles.otpInfo}>Test mode · Ride driver account</Text>
          <Text style={styles.fieldLabel}>Email</Text>
          <TextInput
            accessibilityLabel="Development account email"
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            editable={!busy}
            keyboardType="email-address"
            onChangeText={(value) => {
              setEmail(value);
              setError(null);
            }}
            placeholder="driver.e2e@vonix.local"
            placeholderTextColor={tokens.colors.muted}
            style={styles.input}
            value={email}
          />
          <Text style={styles.fieldLabel}>Password</Text>
          <TextInput
            accessibilityLabel="Development account password"
            autoCapitalize="none"
            autoComplete="password"
            autoCorrect={false}
            editable={!busy}
            onChangeText={(value) => {
              setPassword(value);
              setError(null);
            }}
            placeholder="Local test password"
            placeholderTextColor={tokens.colors.muted}
            secureTextEntry
            style={styles.input}
            value={password}
          />
        </>
      ) : (
        <>
          <Text style={styles.fieldLabel}>{t("driver.phone")}</Text>
          <PhoneNumberInput
            accessibilityLabel={t("driver.phone")}
            autoComplete="tel"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!verificationId && !busy}
            onChangeText={setPhone}
            placeholder="+374 XXXXXXXXX"
            placeholderTextColor={tokens.colors.muted}
            style={styles.input}
            value={phone}
          />
          {verificationId ? (
            <>
              <Text style={styles.otpInfo}>{t("driver.codeSent")}</Text>
              <Text style={styles.fieldLabel}>{t("driver.code")}</Text>
              <TextInput
                accessibilityLabel={t("driver.code")}
                autoComplete="one-time-code"
                keyboardType="number-pad"
                maxLength={6}
                onChangeText={setCode}
                placeholder="000000"
                placeholderTextColor={tokens.colors.muted}
                style={styles.input}
                value={code}
              />
            </>
          ) : null}
        </>
      )}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      <TouchableOpacity
        accessibilityRole="button"
        disabled={busy}
        onPress={
          __DEV__
            ? () => void signInDevelopmentAccount()
            : verificationId
              ? () => void verifyCode()
              : () => void sendCode()
        }
        style={[styles.primaryButton, busy && styles.buttonBusy]}
      >
        {busy ? (
          <ActivityIndicator color={tokens.colors.onPrimary} />
        ) : (
          <Text style={styles.primaryButtonText}>
            {__DEV__
              ? "Sign in to test ride driver"
              : verificationId
                ? t("driver.verify")
                : t("driver.sendCode")}
          </Text>
        )}
      </TouchableOpacity>
      {!__DEV__ && verificationId ? (
        <TouchableOpacity
          accessibilityRole="button"
          disabled={busy}
          onPress={() => {
            setVerificationId(null);
            setCode("");
            setError(null);
          }}
          style={styles.textButton}
        >
          <Text style={styles.textButtonLabel}>{t("driver.differentNumber")}</Text>
        </TouchableOpacity>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const SECTOR_BADGE_COLORS: Record<string, string> = {
  "0094": "#0066FF",
  "0095": "#EA580C",
  "0096": "#16A34A",
  "0097": "#7C3AED",
  "0098": "#0891B2",
  "0099": "#DB2777",
  "0090": "#64748B",
};

function sectorBadgeColor(orderNumber: string): string {
  return SECTOR_BADGE_COLORS[orderNumber.slice(0, 4)] ?? "#0066FF";
}

function OfferCard({
  offer,
  disabled,
  flat = false,
  onAccept,
  onReject,
}: {
  offer: DriverOffer;
  disabled: boolean;
  flat?: boolean;
  onAccept: (offer: DriverOffer) => Promise<boolean>;
  onReject: (offer: DriverOffer) => Promise<boolean>;
}) {
  const { t } = useLanguage();
  const { styles } = useDriverTheme();
  const tokens = useTokens();
  const [secondsLeft, setSecondsLeft] = useState(30);
  const expiryAt = useRef<{ requestId: string; timestamp: number } | null>(null);
  const actionTaken = useRef(false);
  const rejectLatest = useRef(onReject);
  useEffect(() => {
    rejectLatest.current = onReject;
  }, [onReject]);
  const rotation = useSharedValue(0);
  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }));

  useEffect(() => {
    if (expiryAt.current?.requestId !== offer.requestId) {
      expiryAt.current = {
        requestId: offer.requestId,
        timestamp: Date.now() + 30_000,
      };
      actionTaken.current = false;
    }
    const expiresAt = expiryAt.current.timestamp;
    const remaining = Math.min(
      30_000,
      Math.max(0, expiresAt - Date.now()),
    );
    rotation.value = 0;
    rotation.value = withTiming(360, {
      duration: remaining,
      easing: Easing.linear,
    });
    const update = () => {
      const seconds = Math.min(
        30,
        Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)),
      );
      setSecondsLeft(seconds);
    };
    const expire = setTimeout(() => {
      if (!actionTaken.current) {
        actionTaken.current = true;
        void rejectLatest.current(offer).then((succeeded) => {
          if (!succeeded) actionTaken.current = false;
        });
      }
    }, remaining);
    update();
    const interval = setInterval(update, 1000);
    return () => {
      clearTimeout(expire);
      clearInterval(interval);
    };
  }, [offer, rotation]);

  const accept = () => {
    if (actionTaken.current) return;
    actionTaken.current = true;
    void onAccept(offer).then((succeeded) => {
      if (!succeeded) actionTaken.current = false;
    });
  };
  const reject = () => {
    if (actionTaken.current) return;
    actionTaken.current = true;
    void onReject(offer).then((succeeded) => {
      if (!succeeded) actionTaken.current = false;
    });
  };
  const details = serviceDetails[offer.service];
  return (
    <View style={[styles.offerCard, flat && styles.offerCardFlat]}>
      <OfferMapPreview offer={offer} />
      <View style={styles.offerHeader}>
        <View style={styles.serviceIcon}>
          <MobilityArtwork type={details.artwork} size={34} />
        </View>
        <View style={styles.offerTitleBlock}>
          <Text style={styles.offerService}>{t(details.label)}</Text>
          <Text style={styles.offerSubline}>
            {t("map.pickup")} · {Math.max(1, Math.ceil(offer.pickupEtaSeconds / 60))} min ·{" "}
            {formatDistance(offer.distanceMeters)}
          </Text>
          {offer.orderNumber ? (
            <View
              style={[
                styles.offerOrderBadge,
                { backgroundColor: sectorBadgeColor(offer.orderNumber) + "1A" },
              ]}
            >
              <Text
                style={[
                  styles.offerOrderNumber,
                  { color: sectorBadgeColor(offer.orderNumber) },
                ]}
              >
                #{offer.orderNumber}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={styles.offerPayout}>
          <Text style={styles.offerPayoutLabel}>Your payout</Text>
          <Text style={styles.offerFare}>{formatAmd(offer.driverPayoutAmd)}</Text>
        </View>
      </View>
      <View style={styles.stops}>
        <View style={styles.stopRail}>
          <View style={styles.pickupDot} />
          <View style={styles.stopLine} />
          <View style={styles.dropoffDot} />
        </View>
        <View style={styles.stopLabels}>
          <Text numberOfLines={2} style={styles.stopPrimary}>
            {offer.pickup.label}
          </Text>
          <Text numberOfLines={2} style={styles.stopSecondary}>
            {offer.dropoff.label}
          </Text>
        </View>
      </View>
      <View style={styles.offerActions}>
        <View style={styles.offerTimer}>
          <View style={styles.timerTrack} />
          <Animated.View style={[styles.timerSweep, ringStyle]} />
          <Text style={styles.timerValue}>{secondsLeft}</Text>
        </View>
        <Text style={styles.timerLabel}>{t("driver.orderTimeout")}</Text>
        <TouchableOpacity
          accessibilityRole="button"
          disabled={disabled}
          onPress={() => {
            selectionHaptic();
            reject();
          }}
          style={[styles.rejectButton, disabled && styles.buttonBusy]}
        >
          <Text style={styles.rejectLabel}>{t("driver.reject")}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          disabled={disabled}
          onPress={() => {
            impactHaptic();
            accept();
          }}
          style={[styles.acceptButton, disabled && styles.buttonBusy]}
        >
          <Text style={styles.acceptLabel}>{t("driver.accept")}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function OfferMapPreview({ offer }: { offer: DriverOffer }) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const cameraRef = useRef<CameraRef>(null);
  const [mapReady, setMapReady] = useState(false);
  const [route, setRoute] = useState<OSRMRoute | null>(null);
  const pickup = offer.pickup.location;
  const dropoff = offer.dropoff.location;
  const pickupLat = pickup.lat;
  const pickupLng = pickup.lng;
  const dropoffLat = dropoff.lat;
  const dropoffLng = dropoff.lng;

  useEffect(() => {
    const controller = new AbortController();
    void requestOSRMRoute(
      offer.service,
      { lat: pickupLat, lng: pickupLng },
      { lat: dropoffLat, lng: dropoffLng },
      controller.signal,
    )
      .then(setRoute)
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        console.warn("Could not load the incoming offer map route.", cause);
        setRoute(null);
      });
    return () => controller.abort();
  }, [
    dropoffLat,
    dropoffLng,
    offer.requestId,
    offer.service,
    pickupLat,
    pickupLng,
  ]);

  useEffect(() => {
    if (!mapReady) return;
    const points = route?.coordinates ?? [
      { lat: pickupLat, lng: pickupLng },
      { lat: dropoffLat, lng: dropoffLng },
    ];
    cameraRef.current?.fitBounds(
      [
        Math.min(...points.map((point) => point.lng)),
        Math.min(...points.map((point) => point.lat)),
        Math.max(...points.map((point) => point.lng)),
        Math.max(...points.map((point) => point.lat)),
      ],
      {
        padding: { top: 22, right: 24, bottom: 22, left: 24 },
        duration: 350,
        easing: "ease",
      },
    );
  }, [dropoffLat, dropoffLng, mapReady, pickupLat, pickupLng, route]);

  return (
    <View style={styles.offerMap}>
      <VonixMap
        cameraRef={cameraRef}
        darkMode={darkMode}
        initialCenter={pickup}
        initialZoom={13.5}
        onDidFinishRenderingMapFully={() => setMapReady(true)}
        style={StyleSheet.absoluteFill}
      >
        {route ? (
          <VonixRoute
            id={`incoming-offer-route-${offer.requestId}`}
            coordinates={route.coordinates}
          />
        ) : null}
        <Smooth3DVehicleMarker
          category="package"
          coordinate={pickup}
          service={offer.service}
          title={offer.service === "taxi" ? "Ride pickup" : "Merchant pickup"}
          description={offer.pickup.label}
          deadReckoning={false}
        />
        <Smooth3DVehicleMarker
          category="flag"
          coordinate={dropoff}
          title="Passenger destination"
          description={offer.dropoff.label}
          deadReckoning={false}
        />
      </VonixMap>
    </View>
  );
}

export function DriverDashboardScreen({
  activeDispatchOnly = false,
}: {
  activeDispatchOnly?: boolean;
} = {}) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();
  const navigationMinimized = useSelector(selectDriverNavigationMinimized);
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const sheetHeight = Math.max(360, windowHeight - insets.top - insets.bottom);
  const playControlChime = useCallback(() => {
    playVonixOrderChime();
  }, []);
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [partnerRole, setPartnerRole] = useState<PartnerRole | null>(null);
  const [dashboard, setDashboard] = useState<DriverDashboardData | null>(null);
  const [driverWallet, setDriverWallet] = useState<DriverWalletData | null>(null);
  const [zoneStatus, setZoneStatus] = useState<DriverZoneStatus | null>(null);
  const [workMode, setWorkMode] = useState<"driver" | "courier">("driver");
  const [childSeatPref, setChildSeatPref] = useState(false);
  const [petTransportPref, setPetTransportPref] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [walletRefreshing, setWalletRefreshing] = useState(false);
  const [cashReceiptExporting, setCashReceiptExporting] = useState(false);
  useEffect(() => {
    void AsyncStorage.multiGet([
      "vonix.driver.workMode",
      "vonix.driver.childSeat",
      "vonix.driver.petTransport",
    ]).then((pairs) => {
      const values = Object.fromEntries(pairs);
      if (values["vonix.driver.workMode"] === "courier") setWorkMode("courier");
      setChildSeatPref(values["vonix.driver.childSeat"] === "1");
      setPetTransportPref(values["vonix.driver.petTransport"] === "1");
    }).catch(() => undefined);
  }, []);
  const persistWorkMode = useCallback((mode: "driver" | "courier") => {
    setWorkMode(mode);
    void AsyncStorage.setItem("vonix.driver.workMode", mode).catch(() => undefined);
  }, []);
  const persistAddon = useCallback((key: "childSeat" | "petTransport", value: boolean) => {
    if (key === "childSeat") setChildSeatPref(value); else setPetTransportPref(value);
    void AsyncStorage.setItem(
      `vonix.driver.${key}`,
      value ? "1" : "0",
    ).catch(() => undefined);
  }, []);

  const dashboardRef = useRef<DriverDashboardData | null>(null);
  const chainedJobRef = useRef<DriverJob | null>(null);
  const activeJobRef = useRef<DriverJob | null>(null);
  const [offers, setOffers] = useState<DriverOffer[]>([]);
  const [currentLocation, setCurrentLocation] = useState<Coordinate | null>(null);
  const [currentHeading, setCurrentHeading] = useState<number | undefined>();
  const [currentSpeedMps, setCurrentSpeedMps] = useState<number | null>(null);
  const [navigationMapDark, setNavigationMapDark] = useState(darkMode);
  const [tripDetailsExpanded, setTripDetailsExpanded] = useState(false);
  const [navigationOrigin, setNavigationOrigin] = useState<{
    requestId: string;
    location: Coordinate;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionRequestId, setActionRequestId] = useState<string | null>(null);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [dialog, setDialog] = useState<{
    title: string;
    description: string;
    confirmLabel?: string;
    onConfirm?: () => void;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [locationRetryVersion, setLocationRetryVersion] = useState(0);
  const [pickupScannerOrderId, setPickupScannerOrderId] = useState<string | null>(null);
  const [vehiclePickerVehicles, setVehiclePickerVehicles] = useState<FleetVehicleOption[] | null>(null);
  const [vehiclePickerBusy, setVehiclePickerBusy] = useState(false);
  const [connection, setConnection] = useState<
    "connecting" | "connected" | "disconnected"
  >("disconnected");
  const [socketRetryVersion, setSocketRetryVersion] = useState(0);
  const mapRef = useRef<CameraRef>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  const initialCameraPositioned = useRef(false);
  const socketRef = useRef<WebSocket | null>(null);
  const socketReadyRef = useRef(false);
  const driverSocketUpdateVersion = useRef(0);
  const processingOfferIdRef = useRef<string | null>(null);
  const availabilityActionInFlightRef = useRef(false);
  const confirmedOfferIdsRef = useRef(new Set<string>());
  const heartbeatTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastPongAtRef = useRef(0);
  const autoStartRequestRef = useRef<string | null>(null);
  const latestDriverLocation = useRef<Coordinate | null>(null);
  const lastReportedDriverLocation = useRef<{
    location: Coordinate;
    recordedAt: number;
  } | null>(null);
  const driverLocationPutInFlight = useRef(false);
  const dashboardRequestInFlight = useRef(false);
  const activeJob = dashboard?.activeJob ?? null;
  const activeService = activeJob?.service ?? "taxi";
  const activeJobId = activeJob?.requestId;
  const destinationCoordinates =
    activeJob?.status === "in_progress"
      ? activeJob.dropoff.location
      : activeJob?.pickup.location;
  const destinationLat = destinationCoordinates?.lat;
  const destinationLng = destinationCoordinates?.lng;
  const navigationDestination = useMemo(
    () =>
      destinationLat !== undefined && destinationLng !== undefined
        ? { lat: destinationLat, lng: destinationLng }
        : null,
    [destinationLat, destinationLng],
  );
  const navigationStopsKey =
    activeJob?.status === "in_progress"
      ? (activeJob.stops ?? [])
          .map(({ location }) => `${location.lat},${location.lng}`)
          .join("|")
      : "";
  const navigationStops = useMemo(
    () => navigationStopsKey
      ? navigationStopsKey.split("|").map((pair) => {
          const [lat, lng] = pair.split(",").map(Number);
          return { lat, lng };
        })
      : [],
    [navigationStopsKey],
  );
  const routeOrigin =
    navigationOrigin && navigationOrigin.requestId === activeJobId
      ? navigationOrigin.location
      : null;
  const visibleNavigationError =
    error && !/^route not found\.?$/i.test(error.trim()) ? error : null;
  const [rerouteOrigin, setRerouteOrigin] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const lastRerouteAtRef = useRef(0);
  const lastRerouteOriginRef = useRef<{ lat: number; lng: number } | null>(null);
  const routeNav = useRouteOptions(
    activeService,
    rerouteOrigin ??
      routeOrigin ??
      (activeJobId && currentLocation ? currentLocation : null),
    navigationDestination,
    navigationStops,
  );
  const osrmRoute = routeNav.route;
  const routeOptions = routeNav.options;
  const selectedRouteIndex = routeNav.selectedIndex;
  const navigationProgress = useMemo(
    () =>
      osrmRoute && currentLocation
        ? getNavigationProgress(osrmRoute, currentLocation)
        : null,
    [currentLocation, osrmRoute],
  );

  // Auto-reroute: >35m off the active polyline triggers an instant recalc
  // from the live GPS position (10s cooldown, >150m origin drift required).
  useEffect(() => {
    setRerouteOrigin(null);
    lastRerouteAtRef.current = 0;
    lastRerouteOriginRef.current = null;
  }, [activeJobId, navigationDestination?.lat, navigationDestination?.lng]);

  useEffect(() => {
    if (!osrmRoute || !currentLocation || !navigationDestination) return;
    if (
      distanceToRouteMeters(osrmRoute.coordinates, currentLocation) <= 35
    ) {
      return;
    }
    const now = Date.now();
    if (now - lastRerouteAtRef.current < 10_000) return;
    const drifted =
      !lastRerouteOriginRef.current ||
      Math.hypot(
        currentLocation.lat - lastRerouteOriginRef.current.lat,
        currentLocation.lng - lastRerouteOriginRef.current.lng,
      ) * 111_320 > 150;
    if (!drifted) return;
    lastRerouteAtRef.current = now;
    lastRerouteOriginRef.current = { ...currentLocation };
    const controller = new AbortController();
    void requestRouteOptions(
      activeService,
      currentLocation,
      navigationDestination,
      controller.signal,
    )
      .then((options) => {
        if (options.length > 0 && !controller.signal.aborted) {
          setRerouteOrigin({ ...currentLocation });
          void speakGuidance("rerouted");
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [
    activeJobId,
    activeService,
    currentLocation,
    navigationDestination,
    osrmRoute,
  ]);

  // Per-vertex traffic colors for the active route (fetched once per route).
  const [routeColors, setRouteColors] = useState<string[] | null>(null);
  useEffect(() => {
    setRouteColors(null);
    if (!osrmRoute || osrmRoute.coordinates.length < 2) return;
    const controller = new AbortController();
    void colorRouteCoordinates(osrmRoute.coordinates, controller.signal)
      .then((colors) => {
        if (!controller.signal.aborted) setRouteColors(colors);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [osrmRoute]);

  // Live progress trimming: only the road still ahead of the driver is drawn,
  // projected onto the actual polyline — never a straight chord.
  const remainingRoute = useMemo(() => {
    if (!osrmRoute) return null;
    if (!currentLocation) {
      return {
        coordinates: osrmRoute.coordinates,
        sourceIndexes: osrmRoute.coordinates.map((_, index) => index),
      };
    }
    return trimRouteToLocation(osrmRoute.coordinates, currentLocation);
  }, [currentLocation, osrmRoute]);

  // Road-snapped driver position: when the GPS fix sits within 40 m of the
  // active route, render the marker on the projected on-route point so the
  // arrow tracks the carriageway instead of cutting across blocks.
  const snappedDriverCoordinate = useMemo(() => {
    if (!currentLocation || !remainingRoute) return currentLocation;
    const projected = remainingRoute.coordinates[0];
    if (!projected) return currentLocation;
    return distanceBetweenCoordinates(currentLocation, projected) <= 40
      ? projected
      : currentLocation;
  }, [currentLocation, remainingRoute]);

  const trafficSegments = useMemo(() => {
    if (!routeColors || !remainingRoute) return null;
    const colors = remainingRoute.sourceIndexes.map(
      (index) => routeColors[index] ?? tokens.colors.blue,
    );
    const segments = segmentsFromColors(remainingRoute.coordinates, colors);
    return segments.length > 0 ? segments : null;
  }, [remainingRoute, routeColors]);

  // Turn-by-turn voice guidance synced to the next maneuver.
  const lastVoiceKeyRef = useRef("");
  useEffect(() => {
    const maneuver = navigationProgress?.nextManeuver;
    if (!maneuver) {
      lastVoiceKeyRef.current = "";
      return;
    }
    const distance =
      navigationProgress?.distanceToNextManeuverMeters ?? 0;
    // ~300m approach / ~150m / ~50m / immediate — one announcement per bucket
    // per maneuver, so guidance never spams duplicates.
    const bucket =
      distance > 250
        ? "far"
        : distance > 80
          ? "mid"
          : distance > 30
            ? "near"
            : "now";
    const voiceKey = `${maneuver.type}:${maneuver.modifier ?? ""}:${maneuver.exit ?? ""}:${bucket}`;
    if (voiceKey === lastVoiceKeyRef.current) return;
    lastVoiceKeyRef.current = voiceKey;
    const guidance = maneuverGuidance(maneuver);
    void speakGuidance(guidance.kind, distance, {
      exit: guidance.exit,
      direction: guidance.direction,
    });
  }, [navigationProgress]);

  const testManeuverVoice = () => {
    const maneuver = navigationProgress?.nextManeuver;
    if (!maneuver) {
      void speakGuidance(
        "keepGoing",
        navigationProgress?.remainingDistanceMeters ?? 0,
      );
      return;
    }
    const guidance = maneuverGuidance(maneuver);
    void speakGuidance(
      guidance.kind,
      navigationProgress?.distanceToNextManeuverMeters ?? 0,
      { exit: guidance.exit, direction: guidance.direction },
    );
  };

  // Lifecycle voice alerts.
  const prevOrderStatusRef = useRef<string | null>(null);
  useEffect(() => {
    const status = dashboard?.activeJob?.orderStatus ?? null;
    const was = prevOrderStatusRef.current;
    prevOrderStatusRef.current = status;
    if (status === "ARRIVED_AT_PICKUP" && was !== "ARRIVED_AT_PICKUP") {
      void speakGuidance("arrivedPickup");
    }
  }, [dashboard?.activeJob?.orderStatus]);
  const navigationBearing = useMemo(() => {
    if (currentHeading !== undefined) return currentHeading;
    if (!currentLocation || !osrmRoute || osrmRoute.coordinates.length < 2) {
      return undefined;
    }
    let closestIndex = 0;
    let closestDistance = Number.POSITIVE_INFINITY;
    osrmRoute.coordinates.forEach((point, index) => {
      const distance =
        (point.lat - currentLocation.lat) ** 2 +
        (point.lng - currentLocation.lng) ** 2;
      if (distance < closestDistance) {
        closestDistance = distance;
        closestIndex = index;
      }
    });
    const from = osrmRoute.coordinates[closestIndex];
    const to =
      osrmRoute.coordinates[closestIndex + 1] ??
      osrmRoute.coordinates[closestIndex - 1];
    return from && to ? bearingBetween(from, to) : undefined;
  }, [currentHeading, currentLocation, osrmRoute]);
  const visibleOffers = useMemo(
    () =>
      workMode === "courier"
        ? offers.filter((offer) => offer.service !== "taxi")
        : offers.filter((offer) => offer.service === "taxi"),
    [offers, workMode],
  );
  const diagnosticBlockers = useMemo(() => {
    const blockers: string[] = [];
    if (locationError) blockers.push(locationError);
    if (dashboard) {
      if (dashboard.driver.verificationStatus !== "VERIFIED") {
        blockers.push(
          `Account verification is ${dashboard.driver.verificationStatus.replace(/_/g, " ").toLowerCase()} — incoming orders are blocked until approved.`,
        );
      }
      if (dashboard.driver.livenessStatus === "FAILED") {
        blockers.push("Liveness check failed — complete verification again to receive orders.");
      }
      if (!dashboard.driver.serviceTier && dashboard.driver.vehicleType !== "MOTORCYCLE" && dashboard.driver.vehicleType !== "MOPED") {
        blockers.push("Vehicle service tier is not configured — orders cannot be dispatched to you.");
      }
    }
    if (driverWallet?.dispatchBlocked) {
      blockers.push(
        driverWallet.dispatchBlockedUntil
          ? `Dispatch suspended until ${new Date(driverWallet.dispatchBlockedUntil).toLocaleString()} — settle your cash balance.`
          : "Dispatch suspended — settle your cash balance to receive orders.",
      );
    } else if (driverWallet && driverWallet.cashDebtAmd >= driverWallet.cashDebtLimitAmd) {
      blockers.push("Cash debt limit reached — settle your balance to go online.");
    }
    return blockers;
  }, [dashboard, driverWallet, locationError]);

  const recenterDriverMap = () => {
    const focus =
      currentLocation ??
      (activeJob?.status === "in_progress"
        ? activeJob.stops?.[0]?.location ?? activeJob.dropoff.location
        : activeJob?.pickup.location);
    if (!focus) return;
    selectionHaptic();
    mapRef.current?.easeTo({
      center: [focus.lng, focus.lat],
      zoom: 17,
      pitch: 45,
      bearing: navigationBearing ?? 0,
      duration: 500,
      easing: "ease",
    });
  };

  const refreshWallet = useCallback(async (showLoader = false) => {
    if (showLoader) setWalletRefreshing(true);
    try {
      let wallet: DriverWalletData | null = null;
      let lastError: unknown = null;
      for (let attempt = 0; attempt < 2 && !wallet; attempt += 1) {
        try {
          wallet = await fetchDriverWallet();
        } catch (cause) {
          lastError = cause;
          if (attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 1_200));
          }
        }
      }
      if (!wallet) throw lastError;
      setDriverWallet(wallet);
      setWalletError(null);
    } catch (cause) {
      console.warn("Could not refresh the driver cash settlement wallet.", cause);
      const unreachable =
        cause instanceof TypeError ||
        (cause instanceof Error &&
          (cause.name === "AbortError" || cause.name === "TimeoutError"));
      setWalletError(
        unreachable
          ? "Cannot reach the Vonix server. Check your connection and try again."
          : cause instanceof Error
            ? cause.message
            : "Could not refresh the driver wallet.",
      );
    } finally {
      if (showLoader) setWalletRefreshing(false);
    }
  }, []);

  const exportCashReceipts = useCallback(async () => {
    setCashReceiptExporting(true);
    try {
      const csv = await exportDriverCashReceiptSummaries();
      if (csv.trim().split(/\r?\n/).length < 2) {
        setDialog({
          title: "No cash summaries",
          description: "There are no completed cash trips to export yet.",
        });
        return;
      }
      await Share.share({
        title: "Vonix cash trip summaries",
        message: csv,
      });
    } catch (cause) {
      console.error("Could not export driver cash receipt summaries.", cause);
      setDialog({
        title: "Export unavailable",
        description: "Could not export your cash trip summaries. Please try again.",
      });
    } finally {
      setCashReceiptExporting(false);
    }
  }, [setDialog]);

  const refreshDashboard = useCallback(async (showLoader = false) => {
    if (dashboardRequestInFlight.current) return;
    dashboardRequestInFlight.current = true;
    const requestVersion = driverSocketUpdateVersion.current;
    if (showLoader) setRefreshing(true);
    setError(null);
    try {
      const [data, , zone] = await Promise.all([
        withTimeout(
          fetchDriverDashboard(),
          DASHBOARD_REQUEST_TIMEOUT_MS,
          "Driver dashboard request timed out. You can retry without leaving this screen.",
        ),
        refreshWallet(),
        fetchDriverZoneStatus().catch(() => null),
      ]);
      setZoneStatus(zone);
      if (requestVersion !== driverSocketUpdateVersion.current) return;
      setDashboard(data);
      setOffers(data.offers);
      activeJobRef.current = data.activeJob;
      chainedJobRef.current = data.queuedJob ?? null;
      void saveDriverDashboardSnapshot(data).catch((cause: unknown) => {
        console.error("Could not cache the driver dashboard.", cause);
      });
      void saveDriverActiveTripSnapshot(data).catch((cause: unknown) => {
        console.error("Could not persist the active driver trip.", cause);
      });
    } catch (cause) {
      if (cause instanceof DriverAuthorizationError) {
        setDashboard(null);
        setOffers([]);
        setAuthenticated(false);
        return;
      }
      if (
        cause instanceof Error &&
        cause.message === "Driver session expired. Sign in again."
      ) {
        setDashboard(null);
        setOffers([]);
        setAuthenticated(false);
        return;
      }
      setError(
        cause instanceof Error ? cause.message : "Unable to load the driver dashboard."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
      dashboardRequestInFlight.current = false;
    }
  }, [refreshWallet]);

  const returnToDashboard = useCallback(() => {
    setLoading(false);
    try {
      dispatch(setDriverNavigationMinimized(true));
      if (router.canGoBack()) router.back();
      else router.replace("/driver/dashboard");
    } catch (cause) {
      console.error("Could not return to the driver dashboard.", cause);
      const message = "Unable to return to the driver dashboard. Please try again.";
      setError(message);
      setDialog({ title: "Dashboard unavailable", description: message });
    }
  }, [dispatch, router, setDialog]);

  const openActiveRide = useCallback(() => {
    if (!dashboard?.activeJob) return;
    dispatch(setDriverNavigationMinimized(false));
    router.push("/driver/active-dispatch");
  }, [dashboard?.activeJob, dispatch, router]);

  useEffect(() => {
    dashboardRef.current = dashboard;
  }, [dashboard]);

  useEffect(() => {
    activeJobRef.current = dashboard?.activeJob ?? null;
  }, [dashboard?.activeJob]);

  useEffect(() => {
    if (
      activeDispatchOnly &&
      authenticated &&
      !loading &&
      dashboard &&
      !dashboard.activeJob
    ) {
      router.replace("/driver/dashboard");
    }
  }, [activeDispatchOnly, authenticated, dashboard, loading, router]);

  useFocusEffect(useCallback(() => {
    const requestIds = [
      activeJobId,
      dashboard?.queuedJob?.requestId,
    ].filter((requestId): requestId is string => Boolean(requestId));
    const driverProfileId = dashboard?.driver.id;
    if (!authenticated || !requestIds.length || !driverProfileId) return;
    const unsubscribes = requestIds.map((requestId) =>
      subscribeToOrderStatus(requestId, (event) => {
        if (event.orderId !== requestId) return;
        const currentActive = activeJobRef.current?.requestId === requestId;
        const currentQueued = chainedJobRef.current?.requestId === requestId;
        if (!currentActive && !currentQueued) return;
        const isUnassigned =
          event.status === "REQUESTED" || event.status === "SEARCHING_DRIVER";
        const isTerminal =
          event.status === "CANCELLED" ||
          event.status === "COMPLETED" ||
          event.status === "DELIVERED" ||
          event.status === "FAILED";
        const reassigned =
          event.type === "ORDER_STATE_CHANGED" &&
          event.driverProfileId !== driverProfileId;
        if (!isUnassigned && !isTerminal && !reassigned) return;

        driverSocketUpdateVersion.current += 1;
        if (currentActive) activeJobRef.current = null;
        if (currentQueued) chainedJobRef.current = null;
        if (currentActive) {
          setNavigationOrigin((current) =>
            current?.requestId === requestId ? null : current,
          );
          initialCameraPositioned.current = false;
        }
        if (currentActive) {
          dispatch(setDriverNavigationMinimized(true));
        }
        const currentDashboard = dashboardRef.current;
        const next = currentDashboard
          ? {
              ...currentDashboard,
              activeJob: currentActive ? null : currentDashboard.activeJob,
              queuedJob: currentQueued ? null : currentDashboard.queuedJob,
            }
          : null;
        dashboardRef.current = next;
        setDashboard(next);
        if (next) {
          void saveDriverDashboardSnapshot(next).catch((cause: unknown) => {
            console.error("Could not clear the unassigned driver job cache.", cause);
          });
          void saveDriverActiveTripSnapshot(next).catch((cause: unknown) => {
            console.error("Could not clear the unassigned active trip cache.", cause);
          });
        }
        void refreshDashboard();
      }),
    );
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }, [
    activeJobId,
    authenticated,
    dashboard?.driver.id,
    dashboard?.queuedJob?.requestId,
    dispatch,
    refreshDashboard,
  ]));
  useEffect(() => {
    if (!loading && dashboard && !dashboard.activeJob && navigationMinimized) {
      dispatch(setDriverNavigationMinimized(false));
    }
  }, [dashboard, dispatch, loading, navigationMinimized]);

  useFocusEffect(useCallback(() => {
    if (authenticated) void refreshDashboard();
  }, [authenticated, refreshDashboard]));

  useEffect(() => {
    if (!authenticated) return;
    const timer = setInterval(() => void refreshWallet(), 15_000);
    return () => clearInterval(timer);
  }, [authenticated, refreshWallet]);

  useEffect(() => {
    const job = dashboard?.activeJob;
    if (
      !activeDispatchOnly ||
      !job ||
      job.orderStatus !== "ACCEPTED" ||
      autoStartRequestRef.current === job.requestId
    ) {
      return;
    }
    autoStartRequestRef.current = job.requestId;
    void updateDriverOrderStatus(job.requestId, "DRIVER_EN_ROUTE")
      .then(() => refreshDashboard())
      .catch((cause: unknown) => {
        setError(
          cause instanceof Error
            ? `Ride accepted, but pickup navigation could not be started: ${cause.message}`
            : "Ride accepted, but pickup navigation could not be started.",
        );
      });
  }, [activeDispatchOnly, dashboard?.activeJob, refreshDashboard]);

  useEffect(() => {
    if (!activeJobId) return;
    const timer = setInterval(() => {
      const location = latestDriverLocation.current;
      if (location) {
        setNavigationOrigin((current) =>
          current?.requestId === activeJobId
            ? current
            : { requestId: activeJobId, location },
        );
      }
    }, 15_000);
    return () => clearInterval(timer);
  }, [activeJobId]);

  useEffect(() => {
    let mounted = true;
    const loadingFallback = setTimeout(() => {
      if (mounted) setLoading(false);
    }, DASHBOARD_LOADING_FALLBACK_MS);
    void (async () => {
      const [cachedDashboardResult, cachedTripResult] = await Promise.allSettled([
        loadDriverDashboardSnapshot(),
        loadDriverActiveTripSnapshot(),
      ]);
      if (!mounted) return;
      if (cachedDashboardResult.status === "rejected") {
        console.error(
          "Could not read the cached driver dashboard.",
          cachedDashboardResult.reason,
        );
      }
      if (cachedTripResult.status === "rejected") {
        console.error(
          "Could not restore the cached driver trip.",
          cachedTripResult.reason,
        );
      }
      const cachedDashboard =
        cachedDashboardResult.status === "fulfilled"
          ? cachedDashboardResult.value
          : null;
      const cachedTrip =
        cachedTripResult.status === "fulfilled"
          ? cachedTripResult.value
          : null;
      const cached = cachedTrip?.dashboard ?? cachedDashboard;
      if (cached) {
        setDashboard(cached);
        setOffers(cached.offers);
        activeJobRef.current = cached.activeJob;
        chainedJobRef.current = cached.queuedJob ?? null;
        setLoading(false);
      }
      try {
        const [token, role] = await withTimeout(
          Promise.all([getDriverAccessToken(), getPartnerRole()]),
          DASHBOARD_REQUEST_TIMEOUT_MS,
          "Driver session lookup timed out. Retry loading the dashboard.",
        );
        if (!mounted) return;
        setPartnerRole(role);
        setAuthenticated(Boolean(token));
        if (token && cachedTrip) {
          setDashboard(cachedTrip.dashboard);
          setOffers(cachedTrip.dashboard.offers);
          activeJobRef.current = cachedTrip.dashboard.activeJob;
          chainedJobRef.current = cachedTrip.dashboard.queuedJob ?? null;
          setLoading(false);
        }
        if (token) void refreshDashboard();
        else setLoading(false);
      } catch (cause: unknown) {
        if (!mounted) return;
        setError(
          cause instanceof Error
            ? cause.message
            : "Unable to read the secure driver session."
        );
        setAuthenticated(null);
        setLoading(false);
      }
    })();
    return () => {
      mounted = false;
      clearTimeout(loadingFallback);
    };
  }, [refreshDashboard]);

  useFocusEffect(useCallback(() => {
    if (!authenticated || !dashboard?.driver.online) {
      // Keep the connection indicator and offers aligned with driver availability.
      setConnection("disconnected");
      socketReadyRef.current = false;
      socketRef.current?.close();
      socketRef.current = null;
      setOffers([]);
      return;
    }

    let stopped = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let authenticationTimer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const clearHeartbeat = () => {
      if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    };
    const scheduleReconnect = (delay?: number) => {
      if (stopped) return;
      const nextDelay = delay ?? Math.min(1000 * 2 ** attempts, 15_000);
      attempts = Math.min(attempts + 1, 5);
      retryTimer = setTimeout(() => void connect(), nextDelay);
    };

    const connect = async () => {
      if (stopped) return;
      try {
        const token = await getDriverAccessToken();
        if (stopped) return;
        if (!token) {
          throw new Error("Driver session expired. Sign in again to continue.");
        }
        const socket = new WebSocket(driverEventsUrl());
        socketRef.current = socket;
        setConnection("connecting");
        socket.onopen = () => {
          authenticationTimer = setTimeout(() => {
            if (socketRef.current === socket && !socketReadyRef.current) {
              socket.close(4000, "Driver authentication timed out");
            }
          }, 10_000);
          socket.send(
            JSON.stringify({ type: "authenticate", accessToken: token })
          );
        };
        socket.onmessage = (message) => {
          try {
            if (typeof message.data !== "string") {
              throw new Error("Vonix sent a non-text driver update.");
            }
            const raw: unknown = JSON.parse(message.data);
            if (
              typeof raw === "object" &&
              raw !== null &&
              "type" in raw &&
              raw.type === "driver.authenticated"
            ) {
              if (authenticationTimer) clearTimeout(authenticationTimer);
              authenticationTimer = undefined;
              clearHeartbeat();
              lastPongAtRef.current = Date.now();
              heartbeatTimerRef.current = setInterval(() => {
                if (socket.readyState !== WebSocket.OPEN) return;
                if (Date.now() - lastPongAtRef.current > 15_000) {
                  socket.close();
                  return;
                }
                socket.send(JSON.stringify({ type: "ping" }));
              }, 5_000);
              attempts = 0;
              socketReadyRef.current = true;
              setConnection("connected");
              setError(null);
              return;
            }
            if (typeof raw === "object" && raw !== null && "type" in raw) {
              if (raw.type === "pong") {
                lastPongAtRef.current = Date.now();
                return;
              }
              if (raw.type === "ping") {
                socket.send(JSON.stringify({ type: "ping" }));
                return;
              }
            }
            const event = parseDriverEvent(raw);
            driverSocketUpdateVersion.current += 1;
            if (event.type === "driver.ready") {
              setOffers(
                event.offers.filter(
                  (offer) => offer.requestId !== processingOfferIdRef.current,
                ),
              );
              if (event.activeJob !== undefined) {
                if (
                  event.activeJob?.requestId === processingOfferIdRef.current
                ) {
                  confirmedOfferIdsRef.current.add(event.activeJob.requestId);
                  activeJobRef.current = event.activeJob;
                  setDashboard((current) =>
                    current
                      ? { ...current, activeJob: event.activeJob ?? null }
                      : current,
                  );
                } else if (
                  activeJobRef.current?.requestId !== processingOfferIdRef.current
                ) {
                  activeJobRef.current = event.activeJob;
                  setDashboard((current) =>
                    current
                      ? { ...current, activeJob: event.activeJob ?? null }
                      : current,
                  );
                }
              }
              if (event.queuedJob !== undefined) {
                if (
                  event.queuedJob?.requestId === processingOfferIdRef.current
                ) {
                  confirmedOfferIdsRef.current.add(event.queuedJob.requestId);
                  chainedJobRef.current = event.queuedJob;
                  setDashboard((current) =>
                    current
                      ? { ...current, queuedJob: event.queuedJob ?? null }
                      : current,
                  );
                } else if (
                  chainedJobRef.current?.requestId !== processingOfferIdRef.current
                ) {
                  chainedJobRef.current = event.queuedJob;
                  setDashboard((current) =>
                    current
                      ? { ...current, queuedJob: event.queuedJob ?? null }
                      : current,
                  );
                }
              }
            } else if (event.type === "offer.created") {
              if (event.offer.requestId === processingOfferIdRef.current) return;
              playControlChime();
              if (dashboardRef.current?.activeJob) {
                void speakGuidance("newOrder");
              }
              setOffers((current) => [
                event.offer,
                ...current.filter(
                  (offer) => offer.requestId !== event.offer.requestId
                ),
              ]);
            } else if (event.type === "offer.withdrawn") {
              playControlChime();
              setOffers((current) =>
                current.filter((offer) => offer.requestId !== event.requestId)
              );
            } else if (event.type === "job.updated") {
              if (event.job.requestId === processingOfferIdRef.current) {
                confirmedOfferIdsRef.current.add(event.job.requestId);
              }
              if (
                activeJobRef.current &&
                activeJobRef.current.requestId !== event.job.requestId
              ) {
                chainedJobRef.current = event.job;
                setDashboard((current) =>
                  current ? { ...current, queuedJob: event.job } : current
                );
              } else {
                activeJobRef.current = event.job;
                setDashboard((current) =>
                  current ? { ...current, activeJob: event.job } : current
                );
              }
              setOffers((current) =>
                current.filter(
                  (offer) => offer.requestId !== event.job.requestId
                )
              );
            } else if (event.type === "job.completed") {
              void speakGuidance(
                activeJobRef.current?.service === "taxi"
                  ? "tripCompleted"
                  : "orderCompleted",
              );
              void refreshWallet();
              const completedActive =
                activeJobRef.current?.requestId === event.requestId;
              const promoted = completedActive ? chainedJobRef.current : null;
              setDashboard((current) =>
                current
                  ? {
                      ...current,
                      activeJob: completedActive ? promoted : current.activeJob,
                      queuedJob:
                        chainedJobRef.current?.requestId === event.requestId
                          ? null
                          : current.queuedJob,
                      earningsTodayAmd: event.earningsTodayAmd,
                      completedTripsToday: event.completedTripsToday,
                      recentTrips: [
                        event.trip,
                        ...current.recentTrips.filter(
                          (trip) => trip.requestId !== event.trip.requestId
                        ),
                      ].slice(0, 5),
                    }
                  : current
              );
              if (completedActive) {
                activeJobRef.current = promoted;
                chainedJobRef.current = null;
              } else if (
                chainedJobRef.current?.requestId === event.requestId
              ) {
                chainedJobRef.current = null;
              }
            } else if (event.type === "job.cancelled") {
              playControlChime();
              void speakGuidance("orderCancelled");
              const cancelledActive =
                activeJobRef.current?.requestId === event.requestId;
              const cancelledQueued =
                chainedJobRef.current?.requestId === event.requestId;
              const promoted = cancelledActive ? chainedJobRef.current : null;
              const currentDashboard = dashboardRef.current;
              const next = currentDashboard && (cancelledActive || cancelledQueued)
                ? {
                    ...currentDashboard,
                    activeJob: cancelledActive
                      ? promoted
                      : currentDashboard.activeJob,
                    queuedJob: cancelledQueued ? null : currentDashboard.queuedJob,
                  }
                : currentDashboard;
              if (cancelledActive) {
                activeJobRef.current = promoted;
                chainedJobRef.current = null;
                setNavigationOrigin((current) =>
                  current?.requestId === event.requestId ? null : current,
                );
                initialCameraPositioned.current = false;
                dispatch(setDriverNavigationMinimized(true));
              } else if (cancelledQueued) {
                chainedJobRef.current = null;
              }
              if (next && next !== currentDashboard) {
                dashboardRef.current = next;
                setDashboard(next);
                void saveDriverDashboardSnapshot(next).catch((cause: unknown) => {
                  console.error("Could not cache the cleared driver request.", cause);
                });
                void saveDriverActiveTripSnapshot(next).catch((cause: unknown) => {
                  console.error("Could not clear the cancelled driver trip cache.", cause);
                });
              }
            } else if (event.type === "driver.availability") {
              setDashboard((current) =>
                current
                  ? {
                      ...current,
                      driver: { ...current.driver, online: event.online },
                    }
                  : current
              );
            } else if (event.type === "driver.error") {
              setError(`${event.code}: ${event.message}`);
            }
          } catch (cause) {
            setError(
              cause instanceof Error
                ? cause.message
                : "Unable to read a live driver update."
            );
          }
        };
        socket.onclose = (event) => {
          if (socketRef.current !== socket) return;
          if (authenticationTimer) clearTimeout(authenticationTimer);
          authenticationTimer = undefined;
          socketReadyRef.current = false;
          clearHeartbeat();
          if (stopped) return;
          setConnection("disconnected");
          if (event.code === 1008) {
            void refreshDriverAccessToken()
              .then(() => scheduleReconnect(250))
              .catch((cause: unknown) => {
                setError(
                  cause instanceof Error
                    ? cause.message
                    : "Driver session expired. Sign in again to continue.",
                );
              });
            return;
          }
          scheduleReconnect();
        };
        socket.onerror = () => {
          if (socketRef.current === socket) {
            setConnection("disconnected");
            socket.close();
          }
        };
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Unable to connect to live driver requests."
        );
        scheduleReconnect();
      }
    };

    void connect();
    return () => {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (authenticationTimer) clearTimeout(authenticationTimer);
      clearHeartbeat();
      socketReadyRef.current = false;
      socketRef.current?.close();
      socketRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Retry requests intentionally restart this focused subscription.
  }, [authenticated, dashboard?.driver.online, socketRetryVersion]));

  useFocusEffect(useCallback(() => {
    if (!authenticated) {
      return;
    }
    if (dashboard?.driver.online && connection === "connected") return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      await refreshDashboard();
      if (active) timer = setTimeout(() => void poll(), 10_000);
    };
    timer = setTimeout(() => void poll(), 10_000);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [authenticated, connection, dashboard?.driver.online, refreshDashboard]));

  // Reconnect the driver WebSocket immediately when the app returns to the
  // foreground so a transient drop or token rotation never leaves the UI stuck
  // on "Live requests disconnected."
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextAppState) => {
      if (
        nextAppState === "active" &&
        authenticated === true &&
        dashboard?.driver.online === true &&
        connection !== "connected"
      ) {
        setSocketRetryVersion((version) => version + 1);
      }
    });
    return () => subscription.remove();
  }, [authenticated, dashboard?.driver.online, connection]);

  useFocusEffect(useCallback(() => {
    const trackedJobId = activeJobId;
    const online = dashboard?.driver.online ?? false;
    if (!trackedJobId && !online) {
      // Stop displaying a stale location when the active job ends.
      setCurrentLocation(null);
      return;
    }

    let subscription: Location.LocationSubscription | undefined;
    let stopped = false;
    const trackDriver = async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (stopped) return;
        if (!permission.granted) {
          setLocationError(
            "Allow location access in Settings to share your trip position.",
          );
          return;
        }
        void getDriverPosition()
          .then(async (position) => {
            if (stopped) return;
            const telemetry = driverPositionFromLocation(position);
            const fixAge = Date.now() - position.timestamp;
            if (
              fixAge > DRIVER_LOCATION_MAX_AGE_MS ||
              fixAge < -10_000
            ) {
              return;
            }
            await sendDriverLocation(
              telemetry,
              [activeJobRef.current?.requestId, chainedJobRef.current?.requestId]
                .filter((requestId): requestId is string => Boolean(requestId)),
            );
            if (stopped) return;
            const point = { lat: telemetry.lat, lng: telemetry.lng };
            latestDriverLocation.current = point;
            lastReportedDriverLocation.current = {
              location: point,
              recordedAt: Date.now(),
            };
            setCurrentLocation(point);
            setLocationError(null);
          })
          .catch((cause: unknown) => {
            if (stopped) return;
            console.warn("Could not publish the initial driver location.", cause);
            setLocationError(driverLocationErrorMessage(cause));
          });
        const nextSubscription = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            distanceInterval: 10,
            timeInterval: 5000,
          },
          (position) => {
            if (stopped) return;
            setLocationError(null);
            const point = {
              lat: position.coords.latitude,
              lng: position.coords.longitude,
            };
            const telemetry = driverPositionFromLocation(position);
            const headingDeg = telemetry.headingDeg;
            latestDriverLocation.current = point;
            setCurrentLocation(point);
            setCurrentHeading(headingDeg);
            setCurrentSpeedMps(
              position.coords.speed !== null &&
                Number.isFinite(position.coords.speed) &&
                position.coords.speed >= 0
                ? position.coords.speed
                : null,
            );
            if (activeJobRef.current && trackedJobId) {
              setNavigationOrigin((current) =>
                current?.requestId === trackedJobId
                  ? current
                  : { requestId: trackedJobId, location: point },
              );
            }
            const now = Date.now();
            const lastReported = lastReportedDriverLocation.current;
            const shouldReportLocation =
              !lastReported ||
              distanceBetweenCoordinates(lastReported.location, point) >=
                DRIVER_LOCATION_MIN_DISTANCE_METERS ||
              now - lastReported.recordedAt >= DRIVER_LOCATION_MIN_INTERVAL_MS;
            if (
              shouldReportLocation &&
              socketReadyRef.current &&
              socketRef.current?.readyState === WebSocket.OPEN
            ) {
              socketRef.current.send(
                JSON.stringify({ type: "driver.location", location: telemetry })
              );
              lastReportedDriverLocation.current = {
                location: point,
                recordedAt: now,
              };
            } else if (shouldReportLocation && !driverLocationPutInFlight.current) {
              driverLocationPutInFlight.current = true;
              void sendDriverLocation(
                telemetry,
                [
                  activeJobRef.current?.requestId,
                  chainedJobRef.current?.requestId,
                ].filter((requestId): requestId is string => Boolean(requestId)),
              )
                .then(() => {
                  lastReportedDriverLocation.current = {
                    location: point,
                    recordedAt: now,
                  };
                })
                .catch((cause: unknown) => {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Unable to share your current location."
                  );
                })
                .finally(() => {
                  driverLocationPutInFlight.current = false;
                });
            }
          }
        );
        if (stopped) {
          nextSubscription.remove();
          return;
        }
        subscription = nextSubscription;
      } catch (cause) {
        console.warn("Driver location tracking is unavailable.", cause);
        setLocationError(driverLocationErrorMessage(cause));
      }
    };
    void trackDriver();
    return () => {
      stopped = true;
      subscription?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Location retry intentionally restarts this focused subscription.
  }, [activeJobId, dashboard?.driver.online, locationRetryVersion]));

  useEffect(() => {
    const camera = mapRef.current;
    if (
      !camera ||
      !mapLoaded ||
      !activeJobId ||
      !currentLocation ||
      initialCameraPositioned.current
    ) return;
    camera.easeTo({
      center: [currentLocation.lng, currentLocation.lat],
      zoom: 17,
      pitch: 45,
      bearing: navigationBearing ?? 0,
      ...(activeDispatchOnly
        ? { padding: { top: 170, right: 30, bottom: 270, left: 30 } }
        : {}),
      duration: 900,
      easing: "ease",
    });
    initialCameraPositioned.current = true;
  }, [
    activeDispatchOnly,
    activeJobId,
    currentLocation,
    mapLoaded,
    navigationBearing,
  ]);

  const handleAvailability = async (online: boolean) => {
    if (!dashboard || availabilityActionInFlightRef.current) return;
    availabilityActionInFlightRef.current = true;
    setAvailabilityBusy(true);
    setError(null);
    setLocationError(null);
    try {
      if (online) {
        let telemetry: DriverPosition | undefined;
        try {
          const permission = await Location.requestForegroundPermissionsAsync();
          if (!permission.granted) {
            throw new Error(
              "Location permission is required to go online. Enable it in Settings and retry.",
            );
          }
          const position = await getDriverPosition();
          const fixAge = Date.now() - position.timestamp;
          if (fixAge > DRIVER_LOCATION_MAX_AGE_MS || fixAge < -10_000) {
            throw new Error(
              "Your GPS fix is too stale. Move outdoors with a clear view of the sky and retry.",
            );
          }
          telemetry = driverPositionFromLocation(position);
          // Push the fresh fix via the location endpoint before going online so the
          // availability endpoint is not rejected for a stale cached fix.
          await sendDriverLocation(telemetry);
        } catch (cause) {
          setLocationError(
            cause instanceof Error
              ? cause.message
              : "Location is unavailable. Check Location Services and retry.",
          );
        }
        if (!telemetry) {
          // Stay offline: the availability endpoint rejects stale GPS fixes.
          setDashboard((current) =>
            current
              ? { ...current, driver: { ...current.driver, online: false } }
              : current,
          );
        } else {
          let showedVehiclePicker = false;
          try {
            const fleet = await fetchFleetVehicles();
            const eligible = fleet.vehicles.filter(
              (v) => v.verificationStatus !== "REJECTED" && !v.docsExpired,
            );
            if (eligible.length > 0 && !fleet.activeShift) {
              setVehiclePickerVehicles(eligible);
              showedVehiclePicker = true;
            }
          } catch {
            // Non-fleet drivers have no assigned vehicles; proceed online.
          }
          if (!showedVehiclePicker) {
            const actualStatus = await setDriverAvailability(true, telemetry);
            const point = { lat: telemetry.lat, lng: telemetry.lng };
            latestDriverLocation.current = point;
            lastReportedDriverLocation.current = {
              location: point,
              recordedAt: Date.now(),
            };
            setCurrentLocation(point);
            setLocationError(null);
            setDashboard((current) =>
              current
                ? { ...current, driver: { ...current.driver, online: actualStatus } }
                : current,
            );
          }
        }
      } else {
        try {
          const fleet = await fetchFleetVehicles();
          if (fleet.activeShift) await endVehicleShift();
        } catch {
          // Best effort — going offline must not be blocked by shift cleanup.
        }
        const actualStatus = await setDriverAvailability(online);
        setDashboard((current) =>
          current
            ? { ...current, driver: { ...current.driver, online: actualStatus } }
            : current
        );
      }
    } catch (cause) {
      if (online) {
        console.warn("Driver could not go online because location is unavailable.", cause);
        setLocationError(driverLocationErrorMessage(cause));
      } else {
        setError("Unable to update your availability. Please try again.");
      }
    } finally {
      availabilityActionInFlightRef.current = false;
      setAvailabilityBusy(false);
    }
  };

  const handleVehiclePick = async (vehicleId: string) => {
    if (vehiclePickerBusy) return;
    setVehiclePickerBusy(true);
    setError(null);
    try {
      await startVehicleShift(vehicleId);
      setVehiclePickerVehicles(null);
      await handleAvailability(true);
    } catch (cause) {
      setVehiclePickerVehicles(null);
      setError(cause instanceof Error ? cause.message : "Unable to start vehicle shift.");
    } finally {
      setVehiclePickerBusy(false);
    }
  };

  const capturePodPhoto = async (
    orderId: string,
    phase: "pickup" | "dropoff",
  ): Promise<boolean> => {
    const ImagePicker = await loadImagePicker();
    if (!ImagePicker) {
      setError("Camera capture is unavailable in this app build.");
      return false;
    }
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      const message = permission.canAskAgain
        ? "Camera permission is required to capture proof of delivery."
        : "Camera access is disabled. Enable it in Settings to capture proof of delivery.";
      setError(message);
      if (!permission.canAskAgain) {
        Alert.alert("Camera access is off", message, [
          { text: "Not now", style: "cancel" },
          {
            text: "Open Settings",
            onPress: () => {
              void Linking.openSettings().catch((cause: unknown) => {
                console.warn("Could not open camera permissions in Settings.", cause);
              });
            },
          },
        ]);
      }
      return false;
    }
    const shot = await ImagePicker.launchCameraAsync({
      quality: 0.7,
      base64: true,
      exif: false,
    });
    const asset = shot.canceled ? null : shot.assets?.[0];
    if (!asset?.base64) return false;
    try {
      await captureProofOfDelivery({
        orderId,
        phase,
        imageBase64: asset.base64,
        ...(currentLocation
          ? { latitude: currentLocation.lat, longitude: currentLocation.lng }
          : {}),
      });
      return true;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      if (message.includes("POD_NOT_REQUIRED")) return true;
      throw cause;
    }
  };

  const handleAccept = async (offer: DriverOffer): Promise<boolean> => {
    if (processingOfferIdRef.current) return false;
    processingOfferIdRef.current = offer.requestId;
    confirmedOfferIdsRef.current.delete(offer.requestId);
    const previousActiveJob = activeJobRef.current;
    const previousQueuedJob = chainedJobRef.current;
    const hasActiveJob = Boolean(previousActiveJob);
    if (!hasActiveJob) {
      dispatch(setDriverNavigationMinimized(true));
    }
    const optimisticJob: DriverJob = {
      ...offer,
      status: "accepted",
      orderStatus: "ACCEPTED",
      routeCoordinates: [offer.pickup.location, offer.dropoff.location],
    };
    setActionRequestId(offer.requestId);
    setError(null);
    setOffers((current) =>
      current.filter((item) => item.requestId !== offer.requestId),
    );
    if (hasActiveJob) {
      chainedJobRef.current = optimisticJob;
      setDashboard((current) =>
        current ? { ...current, queuedJob: optimisticJob } : current,
      );
    } else {
      activeJobRef.current = optimisticJob;
      setDashboard((current) =>
        current ? { ...current, activeJob: optimisticJob } : current,
      );
    }

    try {
      const job = await acceptDriverOffer(offer.requestId);
      if (latestDriverLocation.current) {
        setNavigationOrigin({
          requestId: offer.requestId,
          location: latestDriverLocation.current,
        });
      }
      if (hasActiveJob) {
        chainedJobRef.current = job;
        setDashboard((current) =>
          current ? { ...current, queuedJob: job } : current
        );
      } else {
        activeJobRef.current = job;
        setDashboard((current) =>
          current ? { ...current, activeJob: job } : current
        );
      }
      void speakGuidance("orderAccepted");
      if (dashboard) {
        void saveDriverActiveTripSnapshot({
          ...dashboard,
          activeJob: hasActiveJob ? previousActiveJob : job,
          queuedJob: hasActiveJob ? job : previousQueuedJob,
        }).catch((cause: unknown) => {
          console.error("Could not persist the accepted driver trip.", cause);
        });
      }
      return true;
    } catch {
      if (confirmedOfferIdsRef.current.has(offer.requestId)) {
        confirmedOfferIdsRef.current.delete(offer.requestId);
        if (dashboard) {
          void saveDriverActiveTripSnapshot({
            ...dashboard,
            activeJob: hasActiveJob ? previousActiveJob : optimisticJob,
            queuedJob: hasActiveJob ? optimisticJob : previousQueuedJob,
          }).catch((snapshotError: unknown) => {
            console.error(
              "Could not persist the server-confirmed driver trip.",
              snapshotError,
            );
          });
        }
        return true;
      }
      if (hasActiveJob) {
        if (chainedJobRef.current?.requestId === offer.requestId) {
          chainedJobRef.current = previousQueuedJob;
        } else if (!chainedJobRef.current) {
          chainedJobRef.current = previousQueuedJob;
        }
        setDashboard((current) =>
          current &&
          (current.queuedJob?.requestId === offer.requestId ||
            current.queuedJob === null)
            ? { ...current, queuedJob: previousQueuedJob }
            : current,
        );
      } else {
        if (activeJobRef.current?.requestId === offer.requestId) {
          activeJobRef.current = previousActiveJob;
        } else if (!activeJobRef.current) {
          activeJobRef.current = previousActiveJob;
        }
        setDashboard((current) =>
          current &&
          (current.activeJob?.requestId === offer.requestId ||
            current.activeJob === null)
            ? { ...current, activeJob: previousActiveJob }
            : current,
        );
      }
      if (!hasActiveJob) {
        dispatch(setDriverNavigationMinimized(false));
      }
      setOffers((current) =>
        current.some((item) => item.requestId === offer.requestId)
          ? current
          : [offer, ...current],
      );
      setError("Unable to accept this job. Refresh and try again.");
      return false;
    } finally {
      processingOfferIdRef.current = null;
      confirmedOfferIdsRef.current.delete(offer.requestId);
      setActionRequestId(null);
    }
  };

  const handleReject = async (offer: DriverOffer): Promise<boolean> => {
    if (processingOfferIdRef.current) return false;
    processingOfferIdRef.current = offer.requestId;
    setActionRequestId(offer.requestId);
    setError(null);
    try {
      await rejectDriverOffer(offer.requestId);
      setOffers((current) =>
        current.filter((item) => item.requestId !== offer.requestId)
      );
      return true;
    } catch {
      setError("Unable to reject this job. Please try again.");
      return false;
    } finally {
      processingOfferIdRef.current = null;
      setActionRequestId(null);
    }
  };

  const handleNavigationPhase = async (
    job: DriverJob,
    statuses: readonly DriverStatusTransition[],
  ): Promise<boolean> => {
    setActionRequestId(job.requestId);
    setError(null);
    try {
      for (const status of statuses) {
        if (job.service !== "taxi") {
          const phase =
            status === "PICKED_UP"
              ? "pickup"
              : status === "DELIVERED"
                ? "dropoff"
                : null;
          if (phase && !(await capturePodPhoto(job.requestId, phase))) {
            return false;
          }
        }
        await updateDriverOrderStatus(job.requestId, status);
      }
      await refreshDashboard();
      if (statuses.some((status) => status === "COMPLETED" || status === "DELIVERED")) {
        setDialog({
          title: t("driver.completeTrip"),
          description: formatAmd(job.fareAmd),
        });
      }
      return true;
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : "Unable to update this trip status.";
      await refreshDashboard();
      setError(
        message,
      );
      return false;
    } finally {
      setActionRequestId(null);
    }
  };

  const handleStorePickupScan = async (
    requestId: string,
    payload: string,
  ): Promise<void> => {
    setActionRequestId(requestId);
    setError(null);
    try {
      await verifyDriverStorePickup(requestId, payload);
      setPickupScannerOrderId(null);
      await refreshDashboard();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Store pickup verification failed.");
      throw cause;
    } finally {
      setActionRequestId(null);
    }
  };

  if (authenticated === false) {
    return (
      <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
        <StatusBar style={darkMode ? "light" : "dark"} />
        <ScreenHeader
          title={t("driver.businessTitle")}
          buttonMode="back"
        />
        <SignIn
          onSignedIn={async () => {
            setAuthenticated(true);
            setLoading(true);
            await refreshDashboard();
          }}
        />
      </SafeAreaView>
    );
  }

  if (activeDispatchOnly && dashboard?.activeJob) {
    const navigationJob = dashboard.activeJob;
    const orderStatus =
      navigationJob.orderStatus ??
      (navigationJob.status === "accepted"
        ? "ACCEPTED"
        : navigationJob.status === "en_route_pickup"
          ? "DRIVER_EN_ROUTE"
          : "IN_TRANSIT");
    const phase =
      orderStatus === "ACCEPTED"
        ? {
            label: t("driver.startPickup"),
            statuses: ["DRIVER_EN_ROUTE"] as const,
          }
        : orderStatus === "DRIVER_EN_ROUTE"
          ? {
              label: t("driver.markArrived"),
              statuses: ["ARRIVED_AT_PICKUP"] as const,
            }
          : orderStatus === "ARRIVED_AT_PICKUP" &&
              navigationJob.pickupVerificationRequired
            ? null
            : orderStatus === "READY_FOR_DELIVERY"
              ? {
                  label: "Slide to Start Delivery",
                  statuses: ["IN_TRANSIT"] as const,
                }
              : orderStatus === "ARRIVED_AT_PICKUP" ||
                  orderStatus === "READY_FOR_PICKUP"
            ? {
                label: t("driver.startTrip"),
                statuses: ["PICKED_UP", "IN_TRANSIT"] as const,
              }
            : orderStatus === "PICKED_UP"
              ? {
                  label: t("driver.startTrip"),
                  statuses: ["IN_TRANSIT"] as const,
                }
              : orderStatus === "IN_TRANSIT"
                ? {
                    label: t("driver.completeTrip"),
                    statuses: [
                      navigationJob.service === "taxi" ? "COMPLETED" : "DELIVERED",
                    ] as const,
                  }
                : null;
    const canCancelOrder = [
      "ACCEPTED",
      "DRIVER_EN_ROUTE",
      "ARRIVED_AT_PICKUP",
      "PREPARING",
      "READY_FOR_PICKUP",
    ].includes(orderStatus);
    const passengerPhone = navigationJob.rideOptions?.passengerPhone.trim();
    const routeDistance = navigationProgress?.remainingDistanceMeters ??
      osrmRoute?.distanceMeters ??
      navigationJob.distanceMeters;
    const routeDuration = navigationProgress?.remainingDurationSeconds ??
      osrmRoute?.durationSeconds ??
      navigationJob.pickupEtaSeconds;
    const cancelNavigationJob = () => {
      setDialog({
        title: "Cancel ride",
        description: "Are you sure you want to cancel this ride?",
        confirmLabel: "Confirm cancellation",
        onConfirm: () => {
          setDialog(null);
          void handleNavigationPhase(navigationJob, ["CANCELLED"]);
        },
      });
    };
    const callPassenger = () => {
      if (!passengerPhone) {
        setDialog({
          title: "Contact unavailable",
          description: "No passenger phone number is available for this trip.",
        });
        return;
      }
      void Linking.openURL(`tel:${passengerPhone}`).catch((cause: unknown) => {
        console.error("Could not open the passenger call action.", cause);
        setDialog({
          title: "Unable to call",
          description: "Your device could not start a call.",
        });
      });
    };
    const maneuver = navigationProgress?.nextManeuver;
    return (
      <View style={styles.fullscreenNavigation}>
        <StatusBar hidden />
        <VonixMap
          cameraRef={mapRef}
          darkMode={navigationMapDark}
          onDidFinishRenderingMapFully={() => setMapLoaded(true)}
          style={StyleSheet.absoluteFill}
        >
          <UserLocation />
          <Smooth3DVehicleMarker
            category="package"
            coordinate={navigationJob.pickup.location}
            service={navigationJob.service}
            title={t("map.pickup")}
            description={navigationJob.pickup.label}
          />
          {(navigationJob.stops ?? []).map((stop, index) => (
            <Smooth3DVehicleMarker
              key={`navigation-stop-${index}`}
              category="flag"
              coordinate={stop.location}
              title={`${t("booking.stop")} ${index + 1}`}
              description={stop.label}
            />
          ))}
          <Smooth3DVehicleMarker
            category="flag"
            coordinate={navigationJob.dropoff.location}
            title={t("booking.dropoff")}
            description={navigationJob.dropoff.label}
          />
          {osrmRoute ? (
            <VonixRoute
              id="immersive-driver-route"
              coordinates={remainingRoute?.coordinates ?? osrmRoute.coordinates}
              segments={trafficSegments ?? undefined}
            />
          ) : null}
          {snappedDriverCoordinate ? (
            <NavigationArrowMarker
              coordinate={snappedDriverCoordinate}
              heading={navigationBearing ?? 0}
              mapBearing={navigationBearing ?? 0}
              interpolationMs={1_600}
            />
          ) : null}
        </VonixMap>

        <View
          pointerEvents="box-none"
          style={[
            styles.navigationHud,
            { top: insets.top + 10, bottom: insets.bottom + 12 },
          ]}
        >
          <View style={styles.navigationTopRow}>
            <TouchableOpacity
              accessibilityLabel={t("nav.returnMap")}
              accessibilityRole="button"
              onPress={() => void returnToDashboard()}
              style={styles.navigationBackButton}
            >
              <Ionicons name="arrow-back" size={21} color={tokens.colors.text} />
            </TouchableOpacity>
            <View style={styles.navigationManeuver}>
                <View style={styles.navigationManeuverIcon}>
                <Ionicons
                  name={maneuverIcon(maneuver?.modifier, maneuver?.type)}
                  size={28}
                  color={tokens.colors.textMuted}
                />
              </View>
              <View style={styles.navigationManeuverCopy}>
                <Text style={styles.navigationManeuverDistance}>
                  {maneuver &&
                  navigationProgress?.distanceToNextManeuverMeters !== null &&
                  navigationProgress?.distanceToNextManeuverMeters !== undefined
                    ? formatDistance(navigationProgress.distanceToNextManeuverMeters)
                    : t("driver.activeNavigation")}
                </Text>
                <Text numberOfLines={2} style={styles.navigationInstruction}>
                  {maneuver &&
                  navigationProgress &&
                  navigationProgress.distanceToNextManeuverMeters !== null
                    ? maneuver.instruction
                    : navigationJob.status === "in_progress"
                      ? t("driver.delivering")
                      : t("driver.routePickup")}
                </Text>
                <Text numberOfLines={1} style={styles.navigationStreet}>
                  {maneuver?.streetName ||
                    (navigationJob.status === "in_progress"
                      ? navigationJob.dropoff.label
                      : navigationJob.pickup.label)}
                </Text>
              </View>
            </View>
            <View style={styles.navigationControls}>
              <View style={styles.speedBadge}>
                <Text style={styles.speedValue}>
                  {currentSpeedMps === null
                    ? "—"
                    : Math.round(currentSpeedMps * 3.6)}
                </Text>
                <Text style={styles.speedUnit}>km/h</Text>
              </View>
              <TouchableOpacity
                accessibilityLabel={t("map.toggleStyle")}
                accessibilityRole="button"
                onPress={() => setNavigationMapDark((current) => !current)}
                style={styles.navigationIconButton}
              >
                <Ionicons
                  name={navigationMapDark ? "sunny-outline" : "moon-outline"}
                  size={20}
                  color={tokens.colors.text}
                />
              </TouchableOpacity>
            </View>
          </View>

          <TouchableOpacity
            accessibilityLabel={t("map.recenter")}
            accessibilityRole="button"
            onPress={recenterDriverMap}
            style={styles.navigationRecenter}
          >
            <Ionicons name="locate-outline" size={21} color={tokens.colors.text} />
          </TouchableOpacity>

          <InteractiveSheet
            height={Math.min(sheetHeight, 660)}
            bottomInset={Math.max(insets.bottom, 16) + 12}
            initialSnap={1}
            visibleFractions={[0.28, 0.56, 0.88]}
          >
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ expanded: tripDetailsExpanded }}
              accessibilityLabel={
                tripDetailsExpanded ? "Collapse trip details" : "Expand trip details"
              }
              onPress={() => {
                LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                setTripDetailsExpanded((expanded) => !expanded);
              }}
              style={styles.tripSummaryToggle}
            >
              <View style={styles.navigationStatusRow}>
                <View style={styles.activePill}>
                  <View style={styles.activePillDot} />
                  <Text style={styles.activePillText}>
                    {t(statusDetails[navigationJob.status])}
                  </Text>
                </View>
                <Text style={styles.navigationDestination} numberOfLines={1}>
                  {navigationJob.status === "in_progress"
                    ? navigationJob.dropoff.label
                    : navigationJob.pickup.label}
                </Text>
              </View>
              <View style={styles.navigationMetrics}>
                <View style={styles.navigationMetricCopy}>
                  <Text style={styles.navigationMetricPrimary}>
                    {navigationProgress
                      ? `${formatDistance(navigationProgress.remainingDistanceMeters)} remaining · ETA ${Math.max(1, Math.ceil(navigationProgress.remainingDurationSeconds / 60))} min`
                      : osrmRoute
                        ? `${formatDistance(osrmRoute.distanceMeters)} remaining · ETA ${Math.max(1, Math.ceil(osrmRoute.durationSeconds / 60))} min`
                        : connection === "connected"
                          ? t("driver.connected")
                          : t("driver.connecting")}
                  </Text>
                  {navigationProgress || osrmRoute ? (
                    <Text style={styles.navigationMetric}>
                      Arrive {formatArrivalTime(
                        navigationProgress?.remainingDurationSeconds ??
                          osrmRoute?.durationSeconds ??
                          0,
                      )}
                    </Text>
                  ) : null}
                </View>
                <Text style={styles.navigationFare}>{formatAmd(navigationJob.fareAmd)}</Text>
              </View>
              <View style={styles.tripDetailsChevron}>
                <Ionicons
                  name={tripDetailsExpanded ? "chevron-down" : "chevron-up"}
                  size={18}
                  color={tokens.colors.muted}
                />
              </View>
            </TouchableOpacity>
            {tripDetailsExpanded ? (
              <View style={styles.navigationTripDetails}>
                <View style={styles.tripAddressRow}>
                  <View style={styles.tripPickupDot} />
                  <View style={styles.tripAddressCopy}>
                    <Text style={styles.tripAddressLabel}>Pickup</Text>
                    <Text style={styles.tripAddress}>{navigationJob.pickup.label}</Text>
                  </View>
                </View>
                <View style={styles.tripRouteLine} />
                <View style={styles.tripAddressRow}>
                  <View style={styles.tripDropoffDot} />
                  <View style={styles.tripAddressCopy}>
                    <Text style={styles.tripAddressLabel}>Destination</Text>
                    <Text style={styles.tripAddress}>{navigationJob.dropoff.label}</Text>
                  </View>
                </View>
                <View style={styles.tripDetailsDivider} />
                <View style={styles.tripDetailMetric}>
                  <Text style={styles.tripAddressLabel}>Route summary</Text>
                  <Text style={styles.tripDetailValue}>
                    {formatDistance(routeDistance)} · {Math.max(1, Math.ceil(routeDuration / 60))} min
                  </Text>
                </View>
                <View style={styles.tripDetailMetric}>
                  <Text style={styles.tripAddressLabel}>Trip fare</Text>
                  <Text style={styles.tripFareValue}>{formatAmd(navigationJob.fareAmd)}</Text>
                </View>
                {navigationJob.service === "taxi" ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={callPassenger}
                    style={styles.passengerContact}
                  >
                    <Ionicons name="call-outline" size={18} color={tokens.colors.text} />
                    <Text style={styles.passengerContactLabel}>
                      {passengerPhone ? "Call passenger" : "Passenger contact unavailable"}
                    </Text>
                    {passengerPhone ? (
                      <Ionicons name="chevron-forward" size={16} color={tokens.colors.muted} />
                    ) : null}
                  </TouchableOpacity>
                ) : null}
                {canCancelOrder ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={actionRequestId !== null}
                    onPress={cancelNavigationJob}
                    style={styles.cancelTripButton}
                  >
                    <Ionicons name="close-circle-outline" size={18} color={tokens.colors.text} />
                    <Text style={styles.cancelTripLabel}>Cancel ride</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
            {visibleNavigationError ? (
              <Text accessibilityRole="alert" style={styles.navigationError}>
                {visibleNavigationError}
              </Text>
            ) : null}
            {orderStatus === "ARRIVED_AT_PICKUP" &&
            navigationJob.service === "taxi" &&
            navigationJob.pickupArrivedAt ? (
              <PickupWaitTimer startedAt={navigationJob.pickupArrivedAt} />
            ) : null}
            {orderStatus === "ARRIVED_AT_PICKUP" &&
            navigationJob.pickupVerificationRequired ? (
              <TouchableOpacity
                accessibilityRole="button"
                disabled={actionRequestId !== null}
                onPress={() => setPickupScannerOrderId(navigationJob.requestId)}
                style={styles.scanPickupButton}
              >
                <Ionicons name="qr-code-outline" size={20} color={tokens.colors.onPrimary} />
                <Text style={styles.scanPickupText}>
                  {actionRequestId === navigationJob.requestId
                    ? "Verifying store code…"
                    : "Scan Store Pickup QR"}
                </Text>
              </TouchableOpacity>
            ) : phase ? (
              <RidePhaseSlider
                key={phase.label}
                label={phase.label}
                disabled={actionRequestId !== null}
                onComplete={() => handleNavigationPhase(navigationJob, phase.statuses)}
              />
            ) : orderStatus === "PREPARING" ? (
              <View style={styles.navigationCompleted}>
                <Ionicons name="time-outline" size={20} color={tokens.colors.textMuted} />
                <Text style={styles.navigationWaitingText}>
                  {t("driver.waitingForPickup")}
                </Text>
              </View>
            ) : (
              <View style={styles.navigationCompleted}>
                <Ionicons name="checkmark-circle" size={20} color={tokens.colors.success} />
                <Text style={styles.navigationCompletedText}>
                  {t("driver.completeTrip")}
                </Text>
              </View>
            )}
          </InteractiveSheet>
        </View>
        <PickupQrScanner
          key={pickupScannerOrderId ?? "closed"}
          visible={pickupScannerOrderId !== null}
          busy={actionRequestId !== null}
          error={error}
          onClose={() => setPickupScannerOrderId(null)}
          onScan={(payload) =>
            pickupScannerOrderId
              ? handleStorePickupScan(pickupScannerOrderId, payload)
              : Promise.resolve()
          }
        />
      </View>
    );
  }

  if (activeDispatchOnly) {
    return (
      <View style={styles.fullscreenNavigation}>
        <StatusBar hidden />
        <View style={styles.navigationLoading}>
          {loading ? (
            <ActivityIndicator color={tokens.colors.textMuted} size="large" />
          ) : (
            <>
              <Text accessibilityRole="alert" style={styles.navigationError}>
                {error ?? t("driver.activeNavigation")}
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => void refreshDashboard()}
                style={styles.primaryButton}
              >
                <Text style={styles.primaryButtonText}>{t("driver.retry")}</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    );
  }

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      {!dashboard?.activeJob ? (
        <VonixMap
          darkMode={darkMode}
          initialZoom={12.5}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader
        title={t("driver.businessTitle")}
        buttonMode="none"
      />
      <BusinessDemoBanner />
      <OfflineNotice />

      {!dashboard?.activeJob && dashboard ? (
        <View style={styles.cockpitLivePill}>
          <Text style={styles.cockpitPillValue}>
            {formatAmd(dashboard.earningsTodayAmd)}
          </Text>
          <Text style={styles.cockpitPillLabel}>
            Today · {zoneStatus
              ? `${zoneStatus.unassignedOrders} open orders · ${zoneStatus.zone}`
              : "Demand syncing"}
          </Text>
        </View>
      ) : null}

      <InteractiveSheet
        height={sheetHeight}
        bottomInset={
          dashboard?.activeJob
            ? Math.max(insets.bottom, 16) + 76
            : Math.max(insets.bottom, 16) + 72
        }
        initialSnap={0}
        visibleFractions={[0.48, 0.76, 0.94]}
        scrollProps={{
          contentContainerStyle: [
            styles.scrollContent,
            dashboard?.activeJob && styles.scrollContentWithActiveJob,
          ],
          refreshControl: (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refreshDashboard(true)}
              tintColor={tokens.colors.textMuted}
            />
          ),
        }}
      >
        {error && dashboard ? (
          <Text accessibilityRole="alert" style={styles.navigationError}>
            {error}
          </Text>
        ) : null}
        {loading ? (
          <ScreenState loading loadingRows={5}>
            {null}
          </ScreenState>
        ) : dashboard ? (
          <>
            <View
              style={[
                styles.availabilityCard,
                dashboard.driver.online && styles.availabilityCardActive,
              ]}
            >
              <View
                style={[
                  styles.onlineIndicator,
                  dashboard.driver.online && styles.onlineIndicatorActive,
                ]}
              />
              <View style={styles.availabilityText}>
                <Text
                  accessibilityLiveRegion="polite"
                  style={[
                    styles.availabilityTitle,
                    dashboard.driver.online && styles.availabilityTitleActive,
                  ]}
                >
                  {dashboard.driver.online ? t("driver.online") : t("driver.offline")}
                </Text>
                <Text
                  style={[
                    styles.availabilitySubtitle,
                    dashboard.driver.online && styles.availabilitySubtitleActive,
                  ]}
                >
                  {dashboard.driver.online
                    ? t("driver.available")
                    : t("driver.goOnline")}
                </Text>
              </View>
              {dashboard.activeJob ? (
                <Switch
                  accessibilityHint={
                    dashboard.driver.online
                      ? t("driver.available")
                      : t("driver.goOnline")
                  }
                  accessibilityLabel={t("driver.availability")}
                  accessibilityState={{
                    checked: dashboard.driver.online,
                    disabled: availabilityBusy,
                  }}
                  disabled={availabilityBusy}
                  onValueChange={(value) => {
                    selectionHaptic();
                    void handleAvailability(value);
                  }}
                  thumbColor={tokens.colors.white}
                  trackColor={{ false: tokens.colors.border, true: tokens.colors.blue }}
                  value={dashboard.driver.online}
                />
              ) : null}
            </View>
            <Text style={styles.mutedNote}>
              Verification: {dashboard.driver.verificationStatus.replace(/_/g, " ")}
              {" · "}Liveness: {dashboard.driver.livenessStatus.replace(/_/g, " ")}
            </Text>
            {availabilityBusy ? (
              <Text style={styles.mutedNote}>{t("driver.updating")}</Text>
            ) : null}

            {diagnosticBlockers.length > 0 ? (
              <View style={styles.diagnosticBanner}>
                <Ionicons name="alert-circle" size={18} color={tokens.colors.warning} />
                <View style={styles.diagnosticCopy}>
                  <Text style={styles.diagnosticTitle}>
                    Orders blocked — action needed
                  </Text>
                  {diagnosticBlockers.map((blocker) => (
                    <Text key={blocker} style={styles.diagnosticText}>
                      {blocker}
                    </Text>
                  ))}
                </View>
              </View>
            ) : null}

            <View style={styles.earningsCard}>
              <View style={styles.earningsHeader}>
                <View>
                  <Text style={styles.cardEyebrow}>{t("driver.earnings")}</Text>
                  <Text style={styles.earningsAmount}>
                    {formatAmd(dashboard.earningsTodayAmd)}
                  </Text>
                </View>
                <View style={styles.earningsIcon}>
                  <Ionicons name="wallet-outline" size={22} color={tokens.colors.textMuted} />
                </View>
              </View>
              <View style={styles.earningsDivider} />
              <View style={styles.earningsStats}>
                <View style={styles.earningsStat}>
                  <Text style={styles.earningsStatValue}>
                    {visibleOffers.length}
                  </Text>
                  <Text style={styles.earningsStatLabel}>Pending requests</Text>
                </View>
                <View style={styles.earningsStat}>
                  <Text style={styles.earningsStatValue}>
                    {dashboard.completedTripsToday}
                  </Text>
                  <Text style={styles.earningsStatLabel}>Completed today</Text>
                </View>
              </View>
              <View style={styles.earningsDivider} />
              <View style={styles.earningsFooter}>
                <View style={styles.connectionLabel}>
                  <View
                    style={[
                      styles.connectionDot,
                      connection === "connected" && styles.connectionDotActive,
                    ]}
                  />
                  <Text style={styles.connectionText}>
                    {connection === "connected"
                      ? t("driver.connected")
                      : connection === "connecting"
                        ? t("driver.connecting")
                        : t("driver.disconnected")}
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.zoneCard}>
              <View style={styles.zoneHeader}>
                <View style={styles.zoneIcon}>
                  <Ionicons name="location" size={18} color={tokens.colors.textMuted} />
                </View>
                <View style={styles.zoneCopy}>
                  <Text style={styles.zoneName}>
                    {zoneStatus?.zone ?? "Locating zone…"}
                  </Text>
                  <Text style={styles.zoneSubtitle}>
                    {zoneStatus
                      ? `${zoneStatus.unassignedOrders} unassigned · ${zoneStatus.onlineDrivers} drivers online`
                      : "Demand and queue data"}
                  </Text>
                </View>
                {zoneStatus && zoneStatus.surgeMultiplier > 1 ? (
                  <View style={styles.surgeBadge}>
                    <Ionicons name="flash" size={12} color={tokens.colors.onPrimary} />
                    <Text style={styles.surgeBadgeText}>
                      {zoneStatus.surgeMultiplier.toFixed(1)}×
                    </Text>
                  </View>
                ) : null}
              </View>
              {zoneStatus ? (
                <>
                  <View style={styles.zoneMetrics}>
                    <View style={styles.zoneMetric}>
                      <Text style={styles.zoneMetricValue}>
                        ≈{zoneStatus.unassignedOrders}
                      </Text>
                      <Text style={styles.zoneMetricLabel}>Unassigned orders</Text>
                    </View>
                    <View style={styles.zoneMetric}>
                      <Text style={styles.zoneMetricValue}>
                        ~{zoneStatus.estimatedWaitMinutes}m
                      </Text>
                      <Text style={styles.zoneMetricLabel}>est. wait</Text>
                    </View>
                    <View style={styles.zoneMetric}>
                      <Text style={styles.zoneMetricValue}>
                        {zoneStatus.priorityScore}
                      </Text>
                      <Text style={styles.zoneMetricLabel}>priority</Text>
                    </View>
                  </View>
                  {Object.keys(zoneStatus.tierStanding).length > 0 ? (
                    <View style={styles.tierRow}>
                      {Object.entries(zoneStatus.tierStanding)
                        .sort((a, b) => b[1] - a[1])
                        .slice(0, 5)
                        .map(([tier, count]) => (
                          <View key={tier} style={styles.tierChip}>
                            <Text style={styles.tierChipText}>
                              {tier.replace(/_/g, " ")}
                            </Text>
                            <Text style={styles.tierChipCount}>{count}</Text>
                          </View>
                        ))}
                    </View>
                  ) : null}
                </>
              ) : null}
            </View>

            <View style={styles.workModeCard}>
              <View style={styles.workModeHeader}>
                <Text style={styles.workModeTitle}>Work mode</Text>
                {partnerRole ? (
                  <View style={styles.partnerBadge}>
                    <Text style={styles.partnerBadgeText}>
                      {partnerRole.replace(/_/g, " ")}
                    </Text>
                  </View>
                ) : null}
              </View>
              <View style={styles.workModeRow}>
                {(
                  [
                    ["driver", "car-outline", "Driver"],
                    ["courier", "bicycle-outline", "Courier"],
                  ] as const
                ).map(([mode, icon, label]) => {
                  const active = workMode === mode;
                  return (
                    <TouchableOpacity
                      key={mode}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        selectionHaptic();
                        persistWorkMode(mode);
                      }}
                      style={[styles.modeOption, active && styles.modeOptionActive]}
                    >
                      <Ionicons
                        name={icon}
                        size={18}
                        color={active ? tokens.colors.text : tokens.colors.textSubtle}
                      />
                      <Text style={[styles.modeLabel, active && styles.modeLabelActive]}>
                        {label}
                      </Text>
                      <View style={[styles.radioOuter, active && styles.radioOuterActive]}>
                        {active ? <View style={styles.radioInner} /> : null}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <View style={styles.addonRow}>
                {workMode === "driver" && partnerRole === "ride_driver" &&
                  ([
                    ["childSeat", "shield-checkmark-outline", "Child seat"],
                    ["petTransport", "paw-outline", "Pet transport"],
                  ] as const).map(([key, icon, label]) => {
                    const enabled = key === "childSeat" ? childSeatPref : petTransportPref;
                    return (
                      <TouchableOpacity
                        key={key}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: enabled }}
                        onPress={() => {
                          selectionHaptic();
                          persistAddon(key, !enabled);
                        }}
                        style={[styles.addonChip, enabled && styles.addonChipActive]}
                      >
                        <Ionicons
                          name={icon}
                          size={14}
                           color={enabled ? tokens.colors.text : tokens.colors.textSubtle}
                        />
                        <Text style={[styles.addonLabel, enabled && styles.addonLabelActive]}>
                          {label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
              </View>
            </View>

            <View style={styles.driverWalletCard}>
              <View style={styles.walletHeading}>
                <View style={styles.walletIcon}>
                  <Ionicons name="wallet-outline" size={19} color={tokens.colors.textMuted} />
                </View>
                <View style={styles.walletHeadingCopy}>
                  <Text style={styles.walletTitle}>Driver wallet</Text>
                  <Text style={styles.walletSubtitle}>Cash commission settlement</Text>
                </View>
                <TouchableOpacity
                  accessibilityLabel="Refresh wallet and settlement status"
                  accessibilityRole="button"
                  disabled={walletRefreshing}
                  onPress={() => void refreshWallet(true)}
                  style={styles.walletRefreshButton}
                >
                  {walletRefreshing
                    ? <ActivityIndicator size="small" color={tokens.colors.textMuted} />
                    : <Ionicons name="refresh-outline" size={18} color={tokens.colors.textMuted} />}
                </TouchableOpacity>
              </View>
              {driverWallet ? (
                <>
                  <View style={styles.walletBalanceRow}>
                    <View>
                      <Text style={styles.walletLabel}>Cash debt</Text>
                      <Text style={styles.walletBalance}>
                        {formatAmd(driverWallet.cashDebtAmd)}
                      </Text>
                    </View>
                    <View style={styles.walletLimitCopy}>
                      <Text style={styles.walletLabel}>Dispatch limit</Text>
                      <Text style={styles.walletLimit}>
                        {formatAmd(driverWallet.cashDebtLimitAmd)}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.walletProgressTrack}>
                    <View
                      style={[
                        styles.walletProgressFill,
                        driverWallet.dispatchBlocked && styles.walletProgressBlocked,
                        {
                          width: `${Math.min(
                            100,
                            driverWallet.cashDebtAmd / driverWallet.cashDebtLimitAmd * 100,
                          )}%`,
                        },
                      ]}
                    />
                  </View>
                  {driverWallet.dispatchStatus === "BLOCKED_PENDING_CASH_SETTLEMENT" ? (
                    <View style={styles.cashDebtWarning}>
                      <Ionicons name="alert-circle-outline" size={18} color={tokens.colors.danger} />
                      <Text style={styles.cashDebtWarningText}>
                        Dispatch is paused at the cash-debt limit. New orders resume automatically after provider-confirmed settlement.
                      </Text>
                    </View>
                  ) : driverWallet.dispatchStatus === "SUSPENDED" ? (
                    <Text style={styles.walletNote}>
                      Dispatch is temporarily suspended until{" "}
                      {driverWallet.dispatchBlockedUntil
                        ? new Date(driverWallet.dispatchBlockedUntil).toLocaleString()
                        : "the restriction expires"}.
                    </Text>
                  ) : null}
                  <Text style={styles.walletNote}>
                    {driverWallet.settlementEnabled
                      ? "The signed settlement callback is configured. Wallet status updates after provider confirmation."
                      : "Online settlement is not configured. Contact operations for an approved manual settlement process."}
                  </Text>
                  <Text style={styles.walletNote}>
                    Driver is an independent partner responsible for tax compliance and cash income declarations under Armenian tax legislation.
                  </Text>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Export cash trip summaries"
                    disabled={cashReceiptExporting}
                    onPress={() => void exportCashReceipts()}
                    style={styles.walletExportButton}
                  >
                    {cashReceiptExporting
                      ? <ActivityIndicator size="small" color={tokens.colors.textMuted} />
                      : <Ionicons name="share-outline" size={16} color={tokens.colors.textMuted} />}
                    <Text style={styles.walletExportText}>
                      {cashReceiptExporting ? "Preparing export…" : "Export cash summaries"}
                    </Text>
                  </TouchableOpacity>
                </>
              ) : null}
              {walletError ? (
                <Text accessibilityRole="alert" style={styles.walletError}>
                  {walletError}
                </Text>
              ) : null}
              <View style={styles.walletFooter}>
                <Text style={styles.walletLabel}>
                  Escrow earnings · {formatAmd(driverWallet?.escrowBalanceAmd ?? 0)}
                </Text>
                <Text style={styles.walletUpdated}>
                  {driverWallet?.updatedAt
                    ? `Updated ${new Date(driverWallet.updatedAt).toLocaleTimeString()}`
                    : "Wallet sync pending"}
                </Text>
              </View>
            </View>
            <PartnerDashboardLinks
              role={partnerRole === "cargo_driver" ? "cargo" : "driver"}
            />

            {error || locationError ? (
              <View style={styles.errorBanner}>
                <Ionicons name="alert-circle-outline" size={19} color={tokens.colors.danger} />
                <Text style={styles.errorBannerText}>
                  {locationError ?? error}
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={availabilityBusy}
                  onPress={() => {
                    if (locationError) {
                      if (dashboard.driver.online) {
                        setLocationRetryVersion((version) => version + 1);
                      } else {
                        void handleAvailability(true);
                      }
                      return;
                    }
                    setSocketRetryVersion((version) => version + 1);
                    void refreshDashboard();
                  }}
                >
                  <Text style={styles.retryLabel}>{t("driver.retry")}</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {dashboard.activeJob ? (
              <View style={styles.section}>
                <View style={styles.sectionHeadingRow}>
                  <Text style={styles.sectionTitle}>{t("driver.activeNavigation")}</Text>
                  <View style={styles.activePill}>
                    <View style={styles.activePillDot} />
                    <Text style={styles.activePillText}>
                      {t(statusDetails[dashboard.activeJob.status])}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={openActiveRide}
                  style={styles.openNavigationButton}
                >
                  <Ionicons name="navigate" size={17} color={tokens.colors.textMuted} />
                  <Text style={styles.openNavigationLabel}>
                    {t("driver.activeDispatch")}
                  </Text>
                  <Ionicons name="arrow-forward" size={16} color={tokens.colors.textMuted} />
                </TouchableOpacity>
                <View style={styles.mapCard}>
                  <VonixMap
                    cameraRef={mapRef}
                    darkMode={darkMode}
                    onDidFinishRenderingMapFully={() => setMapLoaded(true)}
                    style={styles.map}
                  >
                    <UserLocation />
                    <Smooth3DVehicleMarker
                      category="package"
                      coordinate={dashboard.activeJob.pickup.location}
                      service={dashboard.activeJob.service}
                      title={t("map.pickup")}
                      description={dashboard.activeJob.pickup.label}
                      deadReckoning={false}
                    />
                    {(dashboard.activeJob.stops ?? []).map((stop, index) => (
                      <Smooth3DVehicleMarker
                        key={`active-stop-${index}`}
                        category="flag"
                        coordinate={stop.location}
                        title={`${t("booking.stop")} ${index + 1}`}
                        description={stop.label}
                        deadReckoning={false}
                      />
                    ))}
                    <Smooth3DVehicleMarker
                      category="flag"
                      coordinate={dashboard.activeJob.dropoff.location}
                      title={t("booking.dropoff")}
                      description={dashboard.activeJob.dropoff.label}
                      deadReckoning={false}
                    />
                    {osrmRoute ? (
                      <VonixRoute
                        id="active-route"
                        coordinates={remainingRoute?.coordinates ?? osrmRoute.coordinates}
                        segments={trafficSegments ?? undefined}
                      />
                    ) : null}
                    {snappedDriverCoordinate ? (
                      <NavigationArrowMarker
                        coordinate={snappedDriverCoordinate}
                        heading={navigationBearing ?? 0}
                        mapBearing={navigationBearing ?? 0}
                        interpolationMs={1_600}
                      />
                    ) : null}
                  </VonixMap>
                  {routeOptions.length > 1 ? (
                    <View style={styles.routeOptionsCard}>
                      {routeOptions.map((option, index) => (
                        <TouchableOpacity
                          key={`${option.distanceMeters}-${option.durationSeconds}-${index}`}
                          accessibilityRole="button"
                          onPress={() => {
                            selectionHaptic();
                            routeNav.selectRoute(index);
                          }}
                          style={[
                            styles.routeOptionChip,
                            index === selectedRouteIndex &&
                              styles.routeOptionChipActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.routeOptionText,
                              index === selectedRouteIndex &&
                                styles.routeOptionTextActive,
                            ]}
                          >
                            {String.fromCharCode(65 + index)} · {option.label}
                          </Text>
                          {index === selectedRouteIndex ? (
                            <Ionicons name="checkmark" size={13} color={tokens.colors.onPrimary} />
                          ) : null}
                        </TouchableOpacity>
                      ))}
                    </View>
                  ) : null}
                  <View style={styles.maneuverCard}>
                    <Ionicons
                      name={maneuverIcon(
                        navigationProgress?.nextManeuver?.modifier,
                        navigationProgress?.nextManeuver?.type,
                      )}
                      size={22}
                      color={tokens.colors.text}
                    />
                    <View style={styles.maneuverCopy}>
                      <Text numberOfLines={2} style={styles.maneuverTitle}>
                        {navigationProgress?.nextManeuver &&
                        navigationProgress.distanceToNextManeuverMeters !== null
                          ? `${t("driver.in")} ${formatDistance(navigationProgress.distanceToNextManeuverMeters)} · ${navigationProgress.nextManeuver.instruction}`
                          : dashboard.activeJob.status === "in_progress"
                            ? t("driver.delivering")
                            : t("driver.routePickup")}
                      </Text>
                      <Text numberOfLines={1} style={styles.maneuverDetail}>
                        {navigationProgress
                          ? `ETA ${Math.max(1, Math.ceil(navigationProgress.remainingDurationSeconds / 60))} min · ${formatDistance(navigationProgress.remainingDistanceMeters)}`
                          : t("driver.activeNavigation")}
                      </Text>
                    </View>
                    <TouchableOpacity
                      accessibilityLabel="Test maneuver voice"
                      accessibilityRole="button"
                      onPress={testManeuverVoice}
                      style={styles.maneuverVoiceButton}
                    >
                      <Ionicons name="volume-high" size={17} color={tokens.colors.onPrimary} />
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity
                    accessibilityLabel={t("map.recenter")}
                    accessibilityRole="button"
                    onPress={recenterDriverMap}
                    style={styles.mapRecenterButton}
                  >
                    <Ionicons name="locate-outline" size={20} color={tokens.colors.text} />
                  </TouchableOpacity>
                  <View style={styles.routeSummary}>
                    <View style={styles.routeStop}>
                      <Ionicons name="radio-button-on" size={15} color={tokens.colors.text} />
                      <Text numberOfLines={1} style={styles.routeStopText}>
                        {dashboard.activeJob.pickup.label}
                      </Text>
                    </View>
                    {(dashboard.activeJob.stops ?? []).map((stop, index) => (
                      <View key={`summary-stop-${index}`} style={styles.routeStop}>
                        <Ionicons name="ellipse-outline" size={15} color={tokens.colors.textMuted} />
                        <Text numberOfLines={1} style={styles.routeStopText}>
                          {t("booking.stop")} {index + 1}: {stop.label}
                        </Text>
                      </View>
                    ))}
                    {dashboard.activeJob.rideOptions &&
                    rideOptionLabels(dashboard.activeJob.rideOptions, t).length ? (
                      <Text style={styles.rideInstructions}>
                        {rideOptionLabels(dashboard.activeJob.rideOptions, t).join(" · ")}
                      </Text>
                    ) : null}
                    <View style={styles.routeStop}>
                      <Ionicons name="location" size={15} color={tokens.colors.success} />
                      <Text numberOfLines={1} style={styles.routeStopText}>
                        {dashboard.activeJob.dropoff.label}
                      </Text>
                    </View>
                    {osrmRoute ? (
                      <Text style={styles.navigationEta}>
                        ETA {Math.max(1, Math.ceil(osrmRoute.durationSeconds / 60))} min ·{" "}
                        {formatDistance(osrmRoute.distanceMeters)}
                      </Text>
                    ) : null}
                    {dashboard.activeJob.orderStatus === "ARRIVED_AT_PICKUP" &&
                    dashboard.activeJob.service === "taxi" &&
                    dashboard.activeJob.pickupArrivedAt ? (
                      <PickupWaitTimer
                        startedAt={dashboard.activeJob.pickupArrivedAt}
                      />
                    ) : null}
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={t("tripChat.title")}
                      onPress={() =>
                        router.push(
                          `/trip-chat?orderId=${encodeURIComponent(dashboard.activeJob!.requestId)}&actor=partner` as never,
                        )
                      }
                      style={styles.discussionButton}
                    >
                      <Ionicons
                        name="chatbubble-ellipses-outline"
                        size={17}
                        color={tokens.colors.textMuted}
                      />
                      <Text style={styles.discussionButtonText}>
                        {t("tripChat.title")}
                      </Text>
                    </TouchableOpacity>
                    {(() => {
                      const orderStatus = dashboard.activeJob.orderStatus;
                      const nextStep:
                        | { status: DriverStatusTransition; label: string }
                        | null =
                        orderStatus === "ACCEPTED"
                          ? { status: "DRIVER_EN_ROUTE", label: t("driver.startPickup") }
                          : orderStatus === "DRIVER_EN_ROUTE"
                            ? { status: "ARRIVED_AT_PICKUP", label: t("driver.markArrived") }
                            :                             orderStatus === "ARRIVED_AT_PICKUP" &&
                              dashboard.activeJob.pickupVerificationRequired
                              ? null
                              : orderStatus === "READY_FOR_DELIVERY"
                                ? { status: "IN_TRANSIT", label: "Slide to Start Delivery" }
                                : orderStatus === "ARRIVED_AT_PICKUP" ||
                                    orderStatus === "READY_FOR_PICKUP"
                              ? { status: "PICKED_UP", label: t("driver.confirmPickup") }
                              : orderStatus === "PICKED_UP"
                                ? { status: "IN_TRANSIT", label: t("driver.startTrip") }
                                : orderStatus === "IN_TRANSIT"
                                  ? {
                                      status:
                                        dashboard.activeJob.service === "taxi"
                                          ? "COMPLETED"
                                          : "DELIVERED",
                                      label: t("driver.completeTrip"),
                                    }
                                  : null;
                      if (
                        orderStatus === "ARRIVED_AT_PICKUP" &&
                        dashboard.activeJob.pickupVerificationRequired
                      ) {
                        return (
                          <TouchableOpacity
                            accessibilityRole="button"
                            disabled={actionRequestId !== null}
                            onPress={() => setPickupScannerOrderId(dashboard.activeJob!.requestId)}
                            style={styles.scanPickupButton}
                          >
                            <Ionicons name="qr-code-outline" size={20} color={tokens.colors.onPrimary} />
                            <Text style={styles.scanPickupText}>Scan Store Pickup QR</Text>
                          </TouchableOpacity>
                        );
                      }
                      if (!nextStep) return null;
                      return (
                        <RidePhaseSlider
                          key={nextStep.status}
                          label={nextStep.label}
                          disabled={actionRequestId !== null}
                          onComplete={() =>
                            handleNavigationPhase(
                              dashboard.activeJob!,
                              [nextStep.status],
                            )
                          }
                        />
                      );
                    })()}
                  </View>
                </View>
              </View>
            ) : null}

            {dashboard.driver.online &&
            (!dashboard.activeJob || visibleOffers.length > 0) ? (
              <View style={styles.section}>
                <View style={styles.sectionHeadingRow}>
                  <Text style={styles.sectionTitle}>{t("driver.incoming")}</Text>
                  <Text style={styles.feedCount}>
                    {visibleOffers.length} {t("driver.nearby")}
                  </Text>
                </View>
                {visibleOffers.length && dashboard.activeJob ? (
                  visibleOffers.slice(0, 1).map((offer) => (
                    <OfferCard
                      key={offer.requestId}
                      offer={offer}
                      disabled={actionRequestId !== null}
                      onAccept={handleAccept}
                      onReject={handleReject}
                    />
                  ))
                ) : (
                  <View style={styles.emptyCard}>
                    {visibleOffers.length ? (
                      <View style={styles.emptyIcon}>
                        <Ionicons name="notifications-outline" size={24} color={tokens.colors.textMuted} />
                      </View>
                    ) : (
                      <OfferRadar />
                    )}
                    <Text style={styles.emptyTitle}>
                      {visibleOffers.length ? "Incoming request" : t("driver.scanning")}
                    </Text>
                    <Text style={styles.emptyText}>
                      {visibleOffers.length
                        ? "Review the live request and respond before its 15-second timer expires."
                        : t("driver.noRequests")}
                    </Text>
                  </View>
                )}
              </View>
            ) : null}

            <View style={styles.section}>
              <View style={styles.sectionHeadingRow}>
                <Text style={styles.sectionTitle}>{t("driver.recentTrips")}</Text>
                <Text style={styles.feedCount}>
                  {dashboard.recentTrips.length}
                </Text>
              </View>
              <ScreenState
                empty={
                  dashboard.recentTrips.length === 0
                    ? {
                        title: t("driver.recentTrips"),
                        description: t("driver.completedTrips"),
                        icon: "receipt-outline",
                      }
                    : null
                }
              >
                {dashboard.recentTrips.map((trip) => (
                  <View key={trip.requestId} style={styles.tripCard}>
                    <View style={styles.tripIcon}>
                      <MobilityArtwork
                        type={serviceDetails[trip.service].artwork}
                        size={29}
                      />
                    </View>
                    <View style={styles.tripDetails}>
                      <Text style={styles.tripService}>
                        {t(serviceDetails[trip.service].label)}
                      </Text>
                      <Text numberOfLines={1} style={styles.tripRoute}>
                        {trip.pickupLabel} → {trip.dropoffLabel}
                      </Text>
                      <Text style={styles.tripTime}>
                        {new Date(trip.completedAt).toLocaleTimeString("hy-AM", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </Text>
                    </View>
                    <Text style={styles.tripFare}>{formatAmd(trip.fareAmd)}</Text>
                  </View>
                ))}
              </ScreenState>
            </View>
          </>
        ) : (
          <ScreenState
            error={{
              title: t("driver.unavailable"),
              description: error ?? t("driver.authorized"),
              onRetry: () => {
                setLoading(true);
                return refreshDashboard();
              },
              retryLabel: t("driver.retry"),
            }}
          >
            {null}
          </ScreenState>
        )}
      </InteractiveSheet>
      {dashboard && !dashboard.activeJob ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("driver.availability")}
          accessibilityState={{
            checked: dashboard.driver.online,
            disabled: availabilityBusy,
          }}
          disabled={availabilityBusy}
          onPress={() => {
            selectionHaptic();
            void handleAvailability(!dashboard.driver.online);
          }}
          style={[
            styles.cockpitAvailabilityAction,
            { bottom: Math.max(insets.bottom, 16) + 12 },
          ]}
        >
          {availabilityBusy ? (
            <ActivityIndicator color={tokens.colors.onPrimary} />
          ) : (
            <Text style={styles.cockpitAvailabilityActionLabel}>
              {t(dashboard.driver.online ? "driver.offline" : "driver.online")}
            </Text>
          )}
        </TouchableOpacity>
      ) : null}
      {dashboard?.activeJob ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t(
            partnerRole === "cargo_driver"
              ? "driver.returnToActiveCargo"
              : partnerRole === "moped_courier"
                ? "driver.returnToActiveDelivery"
                : "driver.returnToActiveRide",
          )}
          onPress={openActiveRide}
          style={[
            styles.activeJobBanner,
            styles.activeJobQuickReturn,
            { bottom: Math.max(insets.bottom, 12) + 10 },
          ]}
        >
          <View style={styles.activeJobBannerIcon}>
            <Ionicons name="navigate" size={17} color={tokens.colors.textMuted} />
          </View>
          <View style={styles.activeJobBannerCopy}>
            <Text style={styles.activeJobBannerTitle}>
              {t(statusDetails[dashboard.activeJob.status])} · {t(serviceDetails[dashboard.activeJob.service].label)}
            </Text>
            <Text numberOfLines={1} style={styles.activeJobBannerSubtitle}>
              {dashboard.activeJob.status === "in_progress"
                ? dashboard.activeJob.dropoff.label
                : dashboard.activeJob.pickup.label}
            </Text>
          </View>
          <Text style={styles.activeJobReturnLabel}>
            {t(
              partnerRole === "cargo_driver"
                ? "driver.returnToActiveCargo"
                : partnerRole === "moped_courier"
                  ? "driver.returnToActiveDelivery"
                  : "driver.returnToActiveRide",
            )}
          </Text>
          <Ionicons name="chevron-forward" size={18} color={tokens.colors.textMuted} />
        </TouchableOpacity>
      ) : null}
      <Modal
        animationType="slide"
        onRequestClose={() => {
          const offer = offers[0];
          if (offer) void handleReject(offer);
        }}
        transparent
        visible={
          authenticated === true &&
          dashboard?.driver.online === true &&
          !dashboard.activeJob &&
          offers.length > 0
        }
      >
        <View style={styles.requestModalBackdrop}>
          <ModalAtmosphere />
          <View style={styles.requestModalCard}>
            <View style={styles.requestModalHeader}>
              <View style={styles.requestModalIcon}>
                <Ionicons name="navigate" size={18} color={tokens.colors.textMuted} />
              </View>
              <View style={styles.requestModalCopy}>
                <Text style={styles.requestModalTitle}>New live request</Text>
                <Text style={styles.requestModalSubtitle}>
                  Respond within 15 seconds
                </Text>
              </View>
            </View>
            {offers[0] ? (
              <ScrollView
                bounces={false}
                contentContainerStyle={styles.requestModalContent}
                showsVerticalScrollIndicator={false}
              >
                <OfferCard
                  offer={offers[0]}
                  disabled={actionRequestId !== null}
                  flat
                  onAccept={handleAccept}
                  onReject={handleReject}
                />
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>
      <Dialog
        visible={dialog !== null}
        title={dialog?.title ?? ""}
        description={dialog?.description}
        onClose={() => setDialog(null)}
      >
        <View style={{ flexDirection: "row", gap: tokens.spacing.sm, marginTop: tokens.spacing.md }}>
          {dialog?.onConfirm ? (
            <>
              <SecondaryButton
                label="Keep ride"
                onPress={() => setDialog(null)}
                style={{ flex: 1 }}
              />
              <DangerButton
                label={dialog.confirmLabel ?? "Confirm"}
                onPress={dialog.onConfirm}
                style={{ flex: 1 }}
              />
            </>
          ) : (
            <PrimaryButton label="Okay" onPress={() => setDialog(null)} />
          )}
        </View>
      </Dialog>
      <PickupQrScanner
        key={pickupScannerOrderId ?? "closed"}
        visible={pickupScannerOrderId !== null}
        busy={actionRequestId !== null}
        error={error}
        onClose={() => setPickupScannerOrderId(null)}
        onScan={(payload) =>
          pickupScannerOrderId
            ? handleStorePickupScan(pickupScannerOrderId, payload)
            : Promise.resolve()
        }
      />
      <Modal
        animationType="slide"
        transparent
        visible={vehiclePickerVehicles !== null}
        onRequestClose={() => setVehiclePickerVehicles(null)}
      >
        <View style={styles.requestModalBackdrop}>
          <ModalAtmosphere />
          <View style={styles.requestModalCard}>
            <View style={styles.requestModalHeader}>
              <View style={styles.requestModalIcon}>
                <Ionicons name="car-sport-outline" size={18} color={tokens.colors.textMuted} />
              </View>
              <View style={styles.requestModalCopy}>
                <Text style={styles.requestModalTitle}>Choose your vehicle</Text>
                <Text style={styles.requestModalSubtitle}>
                  Select the vehicle for this shift
                </Text>
              </View>
            </View>
            <ScrollView
              bounces={false}
              contentContainerStyle={styles.requestModalContent}
              showsVerticalScrollIndicator={false}
            >
              {(vehiclePickerVehicles ?? []).map((vehicle) => (
                <TouchableOpacity
                  key={vehicle.id}
                  accessibilityRole="button"
                  disabled={vehiclePickerBusy}
                  onPress={() => void handleVehiclePick(vehicle.id)}
                  style={styles.vehiclePickRow}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.vehiclePickTitle}>
                      {vehicle.makeModel}
                      {vehicle.color ? ` · ${vehicle.color}` : ""}
                    </Text>
                    <Text style={styles.vehiclePickSubtitle}>
                      {[vehicle.serviceType, vehicle.vehicleClass, vehicle.plateNumber]
                        .filter(Boolean)
                        .join(" · ")}
                      {vehicle.isMine ? " · Yours" : ""}
                    </Text>
                  </View>
                  {vehiclePickerBusy ? (
                    <ActivityIndicator size="small" color={tokens.colors.textMuted} />
                  ) : (
                    <Ionicons name="chevron-forward" size={18} color={tokens.colors.muted} />
                  )}
                </TouchableOpacity>
              ))}
              <SecondaryButton
                label="Cancel"
                onPress={() => setVehiclePickerVehicles(null)}
                style={{ marginTop: tokens.spacing.sm }}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function useDriverTheme() {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  return { tokens, styles: createStyles(tokens) };
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: tokens.colors.background,
  },
  pickupScannerBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    padding: 12,
    backgroundColor: "transparent",
  },
  requestModalBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    padding: 12,
    backgroundColor: "transparent",
  },
  requestModalCard: {
    maxHeight: "90%",
    gap: 12,
    padding: 14,
    borderRadius: 24,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: "rgba(59,130,246,0.28)",
  },
  requestModalHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  requestModalIcon: { alignItems: "center", justifyContent: "center" },
  requestModalCopy: { flex: 1, gap: 2 },
  requestModalTitle: { color: tokens.colors.text, fontSize: 16, fontWeight: "700" },
  requestModalSubtitle: { color: tokens.colors.muted, fontSize: 11 },
  requestModalContent: { paddingBottom: 4 },
  vehiclePickRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    marginBottom: 8,
  },
  vehiclePickTitle: { color: tokens.colors.text, fontSize: 14, fontWeight: "700" },
  vehiclePickSubtitle: { color: tokens.colors.muted, fontSize: 11, marginTop: 2 },
  pickupScannerCard: {
    gap: 14,
    padding: 16,
    borderRadius: 24,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: "rgba(59,130,246,0.28)",
  },
  pickupScannerHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  pickupScannerCopy: { flex: 1, gap: 4 },
  pickupScannerTitle: { color: tokens.colors.text, fontSize: 18, fontWeight: "700" },
  pickupScannerSubtitle: {
    color: tokens.colors.muted,
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
  },
  pickupScannerCamera: {
    width: "100%",
    height: 330,
    overflow: "hidden",
    borderRadius: 19,
  },
  pickupScannerPermission: {
    minHeight: 220,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    padding: 22,
    borderRadius: 19,
    backgroundColor: tokens.colors.soft,
  },
  pickupScannerError: {
    color: tokens.colors.danger,
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
  },
  scanPickupButton: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    paddingHorizontal: 16,
    borderRadius: 15,
    backgroundColor: tokens.colors.blue,
  },
  scanPickupText: { color: tokens.colors.onPrimary, fontSize: 13, fontWeight: "700" },
  discussionButton: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    alignSelf: "flex-start",
  },
  discussionButtonText: { color: tokens.colors.textMuted, fontSize: 13, fontWeight: "700" },
  dispatchScreen: {
    flex: 1,
    backgroundColor: tokens.colors.background,
  },
  fullscreenNavigation: {
    flex: 1,
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    backgroundColor: tokens.colors.background,
  },
  navigationLoading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    paddingHorizontal: 24,
  },
  navigationHud: {
    position: "absolute",
    left: 0,
    right: 0,
    justifyContent: "space-between",
  },
  navigationTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    paddingHorizontal: 14,
  },
  navigationBackButton: {
    width: 46,
    height: 46,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  navigationManeuver: {
    position: "relative",
    flex: 1,
    minHeight: 82,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    overflow: "hidden",
  },
  navigationManeuverIcon: { alignItems: "center", justifyContent: "center" },
  navigationManeuverCopy: {
    flex: 1,
    gap: 4,
  },
  navigationManeuverDistance: {
    color: tokens.colors.textMuted,
    fontSize: 18,
    fontWeight: "700",
    lineHeight: 21,
  },
  navigationInstruction: {
    color: tokens.colors.text,
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 19,
  },
  navigationStreet: {
    color: tokens.colors.muted,
    fontSize: 11,
    fontWeight: "600",
  },
  navigationControls: {
    alignItems: "center",
    gap: 7,
  },
  speedBadge: {
    width: 54,
    minHeight: 55,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  speedValue: {
    color: tokens.colors.text,
    fontSize: 19,
    fontWeight: "700",
    lineHeight: 21,
  },
  speedUnit: {
    color: tokens.colors.muted,
    fontSize: 9,
    fontWeight: "700",
  },
  navigationIconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  activeJobBanner: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 2,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  activeJobQuickReturn: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 20,
    elevation: 12,
    marginHorizontal: 0,
    marginTop: 0,
    marginBottom: 0,
  },
  activeJobBannerIcon: { alignItems: "center", justifyContent: "center" },
  activeJobBannerCopy: { flex: 1, gap: 3 },
  activeJobBannerTitle: { color: tokens.colors.text, fontSize: 12, fontWeight: "700" },
  activeJobBannerSubtitle: { color: tokens.colors.muted, fontSize: 10, fontWeight: "600" },
    activeJobReturnLabel: { color: tokens.colors.textMuted, fontSize: 10, fontWeight: "700" },
  navigationRecenter: {
    position: "absolute",
    right: 15,
    top: 174,
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 17,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  tripSummaryToggle: {
    position: "relative",
    paddingRight: 22,
    gap: 9,
  },
  tripDetailsChevron: {
    position: "absolute",
    top: 0,
    right: 0,
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  navigationTripDetails: {
    gap: 10,
    paddingTop: 12,
    paddingBottom: 3,
  },
  tripAddressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  tripPickupDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: tokens.colors.surfaceMuted,
  },
  tripDropoffDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: tokens.colors.textSubtle,
  },
  tripAddressCopy: {
    flex: 1,
    gap: 3,
  },
  tripAddressLabel: {
    color: tokens.colors.muted,
    fontSize: 10,
    fontWeight: "600",
  },
  tripAddress: {
    color: tokens.colors.text,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "600",
  },
  tripRouteLine: {
    height: 14,
    marginLeft: 4,
    borderLeftWidth: 1,
    borderStyle: "dashed",
    borderColor: tokens.colors.border,
  },
  tripDetailsDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: tokens.colors.border,
    marginVertical: 1,
  },
  tripDetailMetric: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  tripDetailValue: {
    color: tokens.colors.text,
    fontSize: 12,
    fontWeight: "700",
  },
  tripFareValue: {
    color: tokens.colors.text,
    fontSize: 14,
    fontWeight: "700",
  },
  passengerContact: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: tokens.colors.soft,
  },
  passengerContactLabel: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: 12,
    fontWeight: "700",
  },
  cancelTripButton: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 12,
    backgroundColor: tokens.colors.soft,
  },
  cancelTripLabel: {
    color: tokens.colors.text,
    fontSize: 12,
    fontWeight: "700",
  },
  navigationStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  pickupWaitTimer: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: tokens.colors.surfaceMuted,
  },
  pickupWaitTimerCharged: {
    backgroundColor: tokens.colors.surfaceMuted,
  },
  pickupWaitTimerText: {
    color: tokens.colors.text,
    fontSize: 12,
    fontWeight: "700",
  },
  navigationDestination: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  navigationMetrics: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  navigationMetricCopy: {
    flex: 1,
    gap: 3,
  },
  navigationMetricPrimary: {
    color: tokens.colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  navigationMetric: {
    color: tokens.colors.muted,
    fontSize: 11,
    fontWeight: "700",
  },
  navigationFare: {
    marginLeft: "auto",
    color: tokens.colors.text,
    fontSize: 14,
    fontWeight: "700",
  },
  navigationError: {
    color: tokens.colors.danger,
    fontSize: 11,
    lineHeight: 15,
  },
  navigationCompleted: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 15,
    backgroundColor: tokens.colors.successSoft,
  },
  navigationCompletedText: {
    color: tokens.colors.success,
    fontSize: 13,
    fontWeight: "700",
  },
  navigationWaitingText: {
    color: tokens.colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  phaseSlider: {
    height: 58,
    justifyContent: "center",
    overflow: "hidden",
    borderRadius: 17,
    backgroundColor: tokens.colors.blue,
  },
  phaseSliderDisabled: {
    opacity: 0.55,
  },
  phaseSliderLabel: {
    paddingHorizontal: 60,
    color: tokens.colors.onPrimary,
    fontSize: 13,
    fontWeight: "700",
    textAlign: "center",
  },
  phaseSliderThumb: {
    position: "absolute",
    left: 4,
    top: 4,
    width: 50,
    height: 50,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: tokens.colors.background,
  },
  openNavigationButton: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.blueSoft,
  },
  openNavigationLabel: {
    color: tokens.colors.textMuted,
    fontSize: 12,
    fontWeight: "700",
  },
  dispatchHeader: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 14,
    backgroundColor: tokens.colors.background,
  },
  dispatchBack: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: tokens.colors.white,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  dispatchHeaderCopy: { flex: 1, gap: 3 },
  maneuverCopy: { flex: 1, gap: 3 },
  maneuverDetail: { color: tokens.colors.muted, fontSize: 10, lineHeight: 14 },
  navigationEta: {
    color: tokens.colors.textMuted,
    fontSize: 12,
    fontWeight: "700",
    paddingTop: 3,
  },
  mapRecenterButton: {
    position: "absolute",
    top: 12,
    right: 12,
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  dispatchRideNotes: {
    position: "absolute",
    top: 58,
    left: 12,
    right: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: tokens.colors.surface,
  },
  dispatchRecenterButton: { top: undefined, bottom: 84 },
  rideNotesText: {
    color: tokens.colors.text,
    fontSize: 11,
    fontWeight: "700",
    lineHeight: 15,
  },
  dispatchMapCard: {
    position: "relative",
    overflow: "hidden",
    marginHorizontal: 12,
    borderRadius: 20,
    backgroundColor: tokens.colors.soft,
  },
  routeOptionsCard: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 10,
  },
  routeOptionChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.25)",
    backgroundColor: "rgba(10,10,10,0.55)",
  },
  routeOptionChipActive: {
    backgroundColor: tokens.colors.blue,
    borderColor: tokens.colors.blue,
  },
  routeOptionText: { color: "#E2E8F0", fontSize: 11, fontWeight: "700" },
  routeOptionTextActive: { color: tokens.colors.onPrimary },
  maneuverVoiceButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.14)",
    marginLeft: 8,
  },
  maneuverCard: {
    position: "absolute",
    left: 10,
    right: 10,
    bottom: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    padding: 12,
    borderRadius: 15,
    backgroundColor: tokens.colors.white,
  },
  trafficBadge: {
    position: "absolute",
    top: 10,
    right: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: tokens.colors.dangerSoft,
  },
  trafficBadgeText: { color: tokens.colors.danger, fontSize: 10, fontWeight: "700" },
  maneuverTitle: { color: tokens.colors.text, fontSize: 12, fontWeight: "700" },
  dispatchOfferPane: {
    flex: 1,
    justifyContent: "center",
    padding: 12,
    gap: 8,
  },
  offerTimer: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  timerTrack: {
    ...StyleSheet.absoluteFill,
    borderRadius: 18,
    borderWidth: 3,
    borderColor: tokens.colors.border,
  },
  timerSweep: {
    ...StyleSheet.absoluteFill,
    borderRadius: 18,
    borderWidth: 3,
    borderColor: tokens.colors.blue,
    borderBottomColor: "transparent",
    borderLeftColor: "transparent",
  },
  timerValue: { color: tokens.colors.text, fontSize: 11, fontWeight: "700" },
  queuedJobText: {
    color: tokens.colors.muted,
    fontSize: 10,
    fontWeight: "700",
    paddingHorizontal: 5,
  },
  timerLabel: {
    alignSelf: "center",
    color: tokens.colors.muted,
    fontSize: 9,
    fontWeight: "700",
    marginRight: "auto",
  },
  topBar: {
    minHeight: 84,
    paddingHorizontal: 20,
    paddingVertical: 15,
    backgroundColor: tokens.colors.background,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  brand: {
    color: tokens.colors.textMuted,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.5,
  },
  greeting: {
    color: tokens.colors.text,
    fontSize: 21,
    fontWeight: "700",
    marginTop: 3,
  },
  signOutButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: tokens.colors.soft,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
    gap: 12,
  },
  cockpitLivePill: {
    alignSelf: "flex-end",
    maxWidth: "92%",
    marginHorizontal: 16,
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    gap: 2,
  },
  cockpitPillValue: {
    color: tokens.colors.text,
    fontSize: 16,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  cockpitPillLabel: {
    color: tokens.colors.muted,
    fontSize: 10,
    lineHeight: 14,
  },
  cockpitAvailabilityAction: {
    position: "absolute",
    left: 16,
    right: 16,
    minHeight: 54,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.primary,
    zIndex: 20,
  },
  cockpitAvailabilityActionLabel: {
    color: tokens.colors.onPrimary,
    fontSize: 15,
    fontWeight: "700",
  },
  scrollContentWithActiveJob: {
    paddingBottom: 112,
  },
  availabilityCard: {
    minHeight: 80,
    paddingHorizontal: 18,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: tokens.colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    gap: 14,
  },
  availabilityCardActive: {
    borderColor: tokens.colors.blue,
  },
  onlineIndicator: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: tokens.colors.muted,
  },
  onlineIndicatorActive: {
    backgroundColor: tokens.colors.blue,
  },
  availabilityText: {
    flex: 1,
  },
  availabilityTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  availabilityTitleActive: { color: tokens.colors.text },
  availabilitySubtitle: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    marginTop: 3,
  },
  availabilitySubtitleActive: { color: tokens.colors.muted },
  mutedNote: {
    color: tokens.colors.muted,
    fontSize: 12,
    marginTop: -9,
    marginLeft: 3,
  },
  earningsCard: {
    padding: 18,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  earningsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cardEyebrow: {
    color: tokens.colors.textMuted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.1,
  },
  earningsAmount: {
    color: tokens.colors.text,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: "700",
    marginTop: 5,
  },
  earningsIcon: { alignItems: "center", justifyContent: "center" },
  earningsDivider: {
    height: 1,
    marginVertical: 12,
    backgroundColor: tokens.colors.border,
  },
  earningsStats: {
    flexDirection: "row",
    gap: 12,
  },
  earningsStat: {
    flex: 1,
    gap: 3,
  },
  earningsStatValue: {
    color: tokens.colors.text,
    fontSize: 18,
    lineHeight: 23,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  earningsStatLabel: {
    color: tokens.colors.muted,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "500",
  },
  earningsFooter: {
    flexDirection: "row",
    alignItems: "center",
  },
  radar: {
    width: 92,
    height: 92,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginVertical: 6,
  },
  radarRing: {
    position: "absolute",
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 1.5,
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.blueSoft,
  },
  radarCore: {
    width: 46,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 23,
    backgroundColor: tokens.colors.blue,
  },
  driverWalletCard: {
    gap: 12,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  walletHeading: { flexDirection: "row", alignItems: "center", gap: 10 },
  walletIcon: { alignItems: "center", justifyContent: "center" },
  walletHeadingCopy: { flex: 1, gap: 3 },
  walletTitle: { color: tokens.colors.text, fontSize: 14, fontWeight: "700" },
  walletSubtitle: { color: tokens.colors.muted, fontSize: 11, fontWeight: "500" },
  walletRefreshButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: tokens.colors.blueSoft,
  },
  walletBalanceRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
  },
  walletLabel: { color: tokens.colors.muted, fontSize: 11, fontWeight: "600" },
  walletBalance: { color: tokens.colors.text, fontSize: 23, fontWeight: "700", marginTop: 3 },
  walletLimitCopy: { alignItems: "flex-end", gap: 3 },
  walletLimit: { color: tokens.colors.text, fontSize: 12, fontWeight: "700" },
  walletProgressTrack: {
    height: 7,
    overflow: "hidden",
    borderRadius: 4,
    backgroundColor: tokens.colors.soft,
  },
  walletProgressFill: {
    height: "100%",
    borderRadius: 4,
    backgroundColor: tokens.colors.success,
  },
  walletProgressBlocked: { backgroundColor: tokens.colors.danger },
  cashDebtWarning: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 11,
    borderRadius: 13,
    backgroundColor: tokens.colors.dangerSoft,
  },
  cashDebtWarningText: {
    flex: 1,
    color: tokens.colors.danger,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: "700",
  },
  walletNote: { color: tokens.colors.muted, fontSize: 11, lineHeight: 16 },
  walletExportButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    minHeight: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.blueSoft,
  },
  walletExportText: { color: tokens.colors.textMuted, fontSize: 12, fontWeight: "700" },
  walletError: { color: tokens.colors.danger, fontSize: 11, lineHeight: 16 },
  walletFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    paddingTop: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: tokens.colors.border,
  },
  walletUpdated: { color: tokens.colors.muted, fontSize: 10, textAlign: "right" },
  connectionLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  connectionDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: tokens.colors.textSubtle,
  },
  connectionDotActive: {
    backgroundColor: tokens.colors.blue,
  },
  connectionText: {
    color: tokens.colors.muted,
    fontSize: 11,
  },
  section: {
    gap: 10,
  },
  sectionHeadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 3,
  },
  sectionTitle: {
    color: tokens.colors.text,
    fontSize: 17,
    fontWeight: "700",
  },
  feedCount: {
    color: tokens.colors.muted,
    fontSize: 12,
    fontWeight: "600",
  },
  offerCard: {
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  offerCardFlat: {
    padding: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
  },
  offerHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  serviceIcon: { alignItems: "center", justifyContent: "center" },
  offerTitleBlock: {
    flex: 1,
  },
  offerService: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  offerSubline: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    marginTop: 3,
  },
  offerOrderBadge: { alignSelf: "flex-start", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, marginTop: 4 },
  offerOrderNumber: { fontSize: 11, fontWeight: "700", letterSpacing: 0.4 },
  offerPayout: {
    alignItems: "flex-end",
    gap: 2,
  },
  offerPayoutLabel: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
  },
  offerFare: {
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle.fontSize,
    lineHeight: tokens.typography.sectionTitle.lineHeight,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  offerMap: {
    height: 160,
    overflow: "hidden",
    marginBottom: 13,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.background,
  },
  stops: {
    minHeight: 86,
    flexDirection: "row",
    marginTop: 12,
  },
  stopRail: {
    width: 20,
    alignItems: "center",
    paddingTop: 5,
    paddingBottom: 19,
  },
  pickupDot: {
    width: 9,
    height: 9,
    borderWidth: 2,
    borderColor: tokens.colors.textMuted,
    borderRadius: 5,
  },
  stopLine: {
    flex: 1,
    width: 1,
    marginVertical: 3,
    backgroundColor: tokens.colors.border,
  },
  dropoffDot: {
    width: 9,
    height: 9,
    borderRadius: 2,
    backgroundColor: tokens.colors.mapDestination,
  },
  stopLabels: {
    flex: 1,
    justifyContent: "space-between",
    paddingLeft: 5,
    paddingVertical: 1,
  },
  stopPrimary: {
    color: tokens.colors.text,
    fontSize: 12,
    fontWeight: "600",
  },
  stopSecondary: {
    color: tokens.colors.muted,
    fontSize: 12,
  },
  offerActions: {
    flexDirection: "row",
    gap: 9,
    marginTop: 13,
  },
  rejectButton: {
    minHeight: 52,
    minWidth: 95,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: 12,
    backgroundColor: tokens.colors.surface,
  },
  rejectLabel: {
    color: tokens.colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  acceptButton: {
    flex: 1,
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: tokens.colors.blue,
  },
  acceptLabel: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  buttonBusy: {
    opacity: 0.55,
  },
  emptyCard: {
    padding: 22,
    alignItems: "center",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  emptyIcon: { alignItems: "center", justifyContent: "center" },
  emptyTitle: {
    color: tokens.colors.text,
    fontSize: 14,
    fontWeight: "700",
    marginTop: 12,
  },
  emptyText: {
    color: tokens.colors.muted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 5,
  },
  mapCard: {
    position: "relative",
    overflow: "hidden",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  map: {
    height: 260,
  },
  activePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: tokens.colors.successSoft,
  },
  activePillDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: tokens.colors.success,
  },
  activePillText: {
    color: tokens.colors.success,
    fontSize: 10,
    fontWeight: "700",
  },
  routeSummary: {
    paddingHorizontal: 13,
    paddingVertical: 11,
    gap: 8,
  },
  routeStop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  routeStopText: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: 12,
    fontWeight: "600",
  },
  rideInstructions: {
    color: tokens.colors.muted,
    fontSize: 11,
    lineHeight: 16,
    paddingLeft: 23,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: tokens.colors.danger,
    borderRadius: 12,
    backgroundColor: tokens.colors.dangerSoft,
  },
  errorBannerText: {
    flex: 1,
    color: tokens.colors.danger,
    fontSize: 11,
    lineHeight: 16,
  },
  retryLabel: {
    color: tokens.colors.textMuted,
    fontSize: 12,
    fontWeight: "700",
  },
  tripCard: {
    minHeight: 75,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: tokens.colors.surface,
  },
  tripIcon: { alignItems: "center", justifyContent: "center" },
  tripDetails: {
    flex: 1,
  },
  tripService: {
    color: tokens.colors.text,
    fontSize: 12,
    fontWeight: "700",
  },
  tripRoute: {
    color: tokens.colors.muted,
    fontSize: 11,
    marginTop: 3,
  },
  tripTime: {
    color: tokens.colors.muted,
    fontSize: 10,
    marginTop: 3,
  },
  tripFare: {
    color: tokens.colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  signInWrap: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 24,
    backgroundColor: tokens.colors.surface,
  },
  brandMark: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: tokens.colors.soft,
  },
  signInTitle: {
    color: tokens.colors.text,
    fontSize: 25,
    fontWeight: "700",
    marginTop: 22,
  },
  signInDescription: {
    color: tokens.colors.muted,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 7,
    marginBottom: 24,
  },
  fieldLabel: {
    color: tokens.colors.text,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1,
    marginBottom: 7,
  },
  input: {
    minHeight: 50,
    paddingHorizontal: 14,
    marginBottom: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    borderRadius: 12,
    color: tokens.colors.text,
    fontSize: 16,
    backgroundColor: tokens.colors.surface,
  },
  otpInfo: {
    color: tokens.colors.muted,
    fontSize: 12,
    marginTop: -6,
    marginBottom: 15,
  },
  errorText: {
    color: tokens.colors.danger,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 12,
  },
  primaryButton: {
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: tokens.colors.blue,
  },
  primaryButtonText: {
    color: tokens.colors.onPrimary,
    fontSize: 14,
    fontWeight: "700",
  },
  textButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  textButtonLabel: {
    color: tokens.colors.textMuted,
    fontSize: 13,
    fontWeight: "700",
  },
  diagnosticBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 14,
    borderRadius: 16,
    backgroundColor: tokens.colors.warningSoft,
    borderWidth: 1,
    borderColor: tokens.colors.warning,
    marginBottom: 12,
  },
  diagnosticCopy: { flex: 1, gap: 3 },
  diagnosticTitle: {
    color: tokens.colors.warning,
    fontSize: 13,
    fontWeight: "700",
  },
  diagnosticText: {
    color: tokens.colors.warning,
    fontSize: 12,
    lineHeight: 17,
  },
  zoneCard: {
    padding: 16,
    borderRadius: 16,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  zoneHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  zoneIcon: { alignItems: "center", justifyContent: "center" },
  zoneCopy: { flex: 1 },
  zoneName: {
    color: tokens.colors.text,
    fontSize: 15,
    fontWeight: "700",
  },
  zoneSubtitle: {
    color: tokens.colors.muted,
    fontSize: 12,
    marginTop: 1,
  },
  surgeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: tokens.colors.blue,
  },
  surgeBadgeText: {
    color: tokens.colors.onPrimary,
    fontSize: 11,
    fontWeight: "700",
  },
  zoneMetrics: {
    flexDirection: "row",
    marginTop: 14,
    gap: 8,
  },
  zoneMetric: {
    flex: 1,
    alignItems: "flex-start",
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: tokens.colors.soft,
  },
  zoneMetricValue: {
    color: tokens.colors.text,
    fontSize: 16,
    fontWeight: "700",
  },
  zoneMetricLabel: {
    color: tokens.colors.muted,
    fontSize: 11,
    fontWeight: "600",
    marginTop: 2,
  },
  tierRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 12,
  },
  tierChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: tokens.colors.blueSoft,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  tierChipText: {
    color: tokens.colors.textMuted,
    fontSize: 11,
    fontWeight: "600",
  },
  tierChipCount: {
    color: tokens.colors.textMuted,
    fontSize: 11,
    fontWeight: "700",
  },
  workModeCard: {
    padding: 16,
    borderRadius: 16,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  workModeHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  workModeTitle: {
    color: tokens.colors.text,
    fontSize: 14,
    fontWeight: "700",
  },
  partnerBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: tokens.colors.blueSoft,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  partnerBadgeText: {
    color: tokens.colors.textMuted,
    fontSize: 11,
    fontWeight: "600",
  },
  workModeRow: { flexDirection: "row", gap: 10 },
  modeOption: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  modeOptionActive: {
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.blueSoft,
  },
  modeLabel: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  modeLabelActive: { color: tokens.colors.textMuted },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: tokens.colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  radioOuterActive: { borderColor: tokens.colors.blue },
  radioInner: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: tokens.colors.blue,
  },
  addonRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 12,
  },
  addonChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  addonChipActive: {
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.blueSoft,
  },
  addonLabel: {
    color: tokens.colors.textMuted,
    fontSize: 12,
    fontWeight: "600",
  },
  addonLabelActive: { color: tokens.colors.textMuted },
});
