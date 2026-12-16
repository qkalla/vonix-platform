import { RideMap } from "@/components/RideMap";
import {
  AppText,
  Button,
  Divider,
  PlateBadge,
  Section,
  ScreenState,
  ShimmerBar,
  Switch,
  TextField,
  Timeline,
} from "@/components/ui";
import { DeliveryVehicleArtwork } from "@/components/DeliveryVehicleArtwork";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { createBooking } from "@/services/vonixApi";
import {
  requestRouteQuote,
  type DeliveryBookingDetails,
} from "@/services/vonixApi";
import type { RouteQuote, VonixPlace } from "@/type";
import { getStoredPaymentMethod } from "@/services/paymentMethod";
import {
  selectOrigin,
  selectDestination,
  selectRouteStops,
  selectBooking,
  selectQuote,
} from "@/store/vonixSlices";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch } from "@/store/store";
import {
  buildMopedDeliveryDetails,
  isMopedDeliveryComplete,
  MOPED_PACKAGE_OPTIONS,
  type MopedPackageType,
} from "@/services/deliveryPricing";
import { formatAmd } from "@/services/orderTotals";
import { isValidE164Phone, normalizePhoneInput } from "@/services/phoneNumber";
import { Ionicons } from "@expo/vector-icons";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
  View,
  ScrollView,
  Dimensions,
} from "react-native";
import { useBookingFlow } from "@/hooks/useBookingFlow";

type DeliveryMode = "send" | "receive";

const DIRECTION_MODES: readonly DeliveryMode[] = ["send", "receive"];

const SHEET_FRAC = 0.66;
const FOOTER_HEIGHT = 110;

function formatDistanceMeters(meters: number): string {
  return meters >= 1_000
    ? `${(meters / 1_000).toFixed(1)} km`
    : `${Math.round(meters)} m`;
}

export default function MopedScreen() {
  const { t } = useLanguage();
  const tokens = useTokens();
  const { darkMode } = useAppTheme();
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch<AppDispatch>();
  const { height: windowHeight } = Dimensions.get("window");
  const sheetHeight = Math.round(windowHeight * SHEET_FRAC);

  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const stops = useSelector(selectRouteStops);
  const quote = useSelector(selectQuote);
  const booking = useSelector(selectBooking);
  const { book, isSubmitting } = useBookingFlow();

  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("send");
  const [packageType, setPackageType] = useState<MopedPackageType>("envelope");
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("+374");
  const [note, setNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "card" | "business">("cash");
  const [doorToDoor, setDoorToDoor] = useState(true);
  const [thermalBag, setThermalBag] = useState(false);
  const [expressVsScheduled, setExpressVsScheduled] = useState<"express" | "scheduled">("express");
  const [restrictedGoodsConfirmed, setRestrictedGoodsConfirmed] = useState(false);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [scheduledPickupAt, setScheduledPickupAt] = useState<string | undefined>(undefined);

  const quoteRef = useRef<AbortController | null>(null);

  const deliveryDetails = useMemo<Extract<DeliveryBookingDetails, { service: "moped" }>>(() => {
    const base = buildMopedDeliveryDetails({
      packageType,
      recipientName: recipientName.trim(),
      recipientPhone: normalizePhoneInput(recipientPhone),
      note,
    });
    return {
      ...base,
      doorToDoor,
      ...(thermalBag ? { packageType: "thermal_bag" as MopedPackageType } : {}),
    };
  }, [doorToDoor, note, packageType, recipientName, recipientPhone, thermalBag]);

  const isValid = useMemo(() => {
    if (!origin || !destination) return false;
    if (deliveryMode === "send") {
      return (
        isMopedDeliveryComplete("send", recipientName, recipientPhone) &&
        isValidE164Phone(recipientPhone) &&
        restrictedGoodsConfirmed
      );
    }
    return restrictedGoodsConfirmed;
  }, [deliveryMode, recipientName, recipientPhone, restrictedGoodsConfirmed, origin, destination]);

  const deliveryValid = isValid;

  useEffect(() => {
    let active = true;
    void getStoredPaymentMethod().then((method) => {
      if (active) setPaymentMethod(method);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!origin || !destination || booking.requestId) return;
    if (stops.some((stop) => stop === null)) return;

    quoteRef.current = new AbortController();
    const signal = quoteRef.current.signal;
    setQuoteLoading(true);
    setQuoteError(null);

    const deliveryCapacity =
      deliveryDetails.service === "moped"
        ? {
            packageType: deliveryDetails.packageType,
          }
        : undefined;

    void requestRouteQuote(
      "moped",
      origin,
      destination,
      signal,
      expressVsScheduled === "scheduled" ? scheduledPickupAt : undefined,
      "start",
      stops.filter((stop): stop is NonNullable<typeof stop> => stop !== null),
      deliveryCapacity,
    )
      .then((result: RouteQuote) => {
        if (signal.aborted) return;
        setQuoteLoading(false);
      })
      .catch((cause: unknown) => {
        if (signal.aborted) return;
        setQuoteLoading(false);
        setQuoteError(cause instanceof Error ? cause.message : "Quote failed.");
      });

    return () => {
      quoteRef.current?.abort();
    };
  }, [
    origin,
    destination,
    stops,
    booking.requestId,
    expressVsScheduled,
    scheduledPickupAt,
    deliveryDetails.packageType,
  ]);

  const fareAmd = quote?.fareAmd;
  const etaMinutes =
    quote?.etaMinutes ??
    (quote ? Math.max(1, Math.ceil(quote.durationSeconds / 60)) : undefined);
  const distanceMeters = quote?.distanceMeters;

  const canBook =
    deliveryValid &&
    Boolean(quote) &&
    !isSubmitting &&
    !booking.requestId;

  const handleBook = useCallback(() => {
    if (!canBook || !origin || !destination || !quote) return;
    setQuoteError(null);
    void book(
      undefined,
      deliveryDetails,
      expressVsScheduled === "scheduled" ? scheduledPickupAt : undefined,
      undefined,
      { pickupNote: note },
      undefined,
      undefined,
    );
  }, [
    canBook,
    origin,
    destination,
    quote,
    deliveryDetails,
    expressVsScheduled,
    scheduledPickupAt,
    note,
    book,
  ]);

  const isTracking = Boolean(booking.requestId);
  const isFindingDriver =
    isTracking && booking.requestStatus === "matching" && !booking.driver;
  const driver = booking.driver;

  const trackingSteps = useMemo(() => {
    if (isFindingDriver) {
      return [
        { title: t("tracking.findingCourier"), current: true },
        { title: t("tracking.step.pickup") },
        { title: t("tracking.step.inTransit") },
        { title: t("tracking.step.delivered") },
      ];
    }
    if (driver) {
      return [
        { title: t("tracking.step.pickup"), complete: true },
        { title: t("tracking.step.inTransit"), current: true },
        { title: t("tracking.step.delivered") },
        { title: t("tracking.step.delivered") },
      ];
    }
    return [
      { title: t("tracking.assigningVehicle"), current: true },
      { title: t("tracking.step.pickup") },
      { title: t("tracking.step.inTransit") },
      { title: t("tracking.step.delivered") },
    ];
  }, [isFindingDriver, driver, t]);

  const handleCancel = useCallback(() => {
    if (!booking.requestId) return;
    void createBooking as never;
  }, [booking.requestId]);

  const handleBack = useCallback(() => {
    // Navigate back via router
  }, []);

  return (
    <View style={styles.container}>
      <RideMap
        showsUserLocation={false}
        deliveryPins
        showMetrics={true}
        bottomPadding={sheetHeight + FOOTER_HEIGHT + insets.bottom + 24}
        forceDarkMap={darkMode}
      />
      <View style={styles.floatingHeader}>
        <TouchableOpacity
          accessibilityLabel="Go back"
          accessibilityRole="button"
          hitSlop={8}
          onPress={handleBack}
          style={styles.backButton}
        >
          <Ionicons
            name="arrow-back"
            size={20}
            color={tokens.colors.ink}
          />
        </TouchableOpacity>
        <AppText
          variant="screenTitle"
          weight="semibold"
          style={styles.headerTitle}
        >
          {t("delivery.mopedTitle")}
        </AppText>
        <View style={styles.headerSpacer} />
      </View>
      {isTracking ? (
        <View style={styles.trackingOverlay}>
          <ScreenState
            loading={isFindingDriver && !driver}
            loadingRows={2}
            error={booking.bookingError ? { title: t("error.title"), description: booking.bookingError, onRetry: handleBook, retryLabel: t("error.retry") } : null}
            children={
              <View style={styles.trackingCard}>
                <View style={styles.trackingHeader}>
                  <AppText variant="sectionTitle" weight="semibold">
                    {isFindingDriver ? t("tracking.findingCourier") : t("tracking.assigningVehicle")}
                  </AppText>
                </View>
                {isFindingDriver && !driver ? (
                  <View style={styles.trackingShimmer}>
                    <ShimmerBar width="100%" height={10} radius={tokens.radii.pill} />
                    <ShimmerBar width="70%" height={10} radius={tokens.radii.pill} style={styles.shimmerSecond} />
                    <ShimmerBar width="40%" height={10} radius={tokens.radii.pill} style={styles.shimmerThird} />
                  </View>
                ) : driver ? (
                  <>
                    <View style={styles.driverCard}>
                      <View style={styles.driverAvatar}>
                        <AppText weight="semibold" style={{ color: tokens.colors.primary }}>
                          {driver.name.charAt(0).toUpperCase()}
                        </AppText>
                      </View>
                      <View style={styles.driverCopy}>
                        <AppText variant="bodyCompact" weight="semibold" style={{ color: tokens.colors.text }}>
                          {driver.name}
                        </AppText>
                        <View style={styles.driverMeta}>
                          <AppText variant="captionSmall" tone="muted">
                            {driver.rating != null ? `${driver.rating.toFixed(1)} · ${driver.vehicle}` : driver.vehicle}
                          </AppText>
                          <PlateBadge plateNumber={driver.plateNumber ?? driver.vehicleRegistration ?? "—"} />
                        </View>
                      </View>
                      <View style={styles.driverActions}>
                        <Button
                          variant="text"
                          label={t("booking.callDriver")}
                          onPress={() => {
                            // Call driver
                          }}
                          icon={<Ionicons name="call-outline" size={18} color={tokens.colors.primary} />}
                          style={styles.textButton}
                        />
                        <Button
                          variant="text"
                          label={t("booking.chat")}
                          onPress={() => {
                            // Chat with driver
                          }}
                          icon={<Ionicons name="chatbubble-outline" size={18} color={tokens.colors.primary} />}
                          style={styles.textButton}
                        />
                      </View>
                    </View>
                    <Timeline items={trackingSteps} />
                  </>
                ) : null}
              </View>
            }
          />
        </View>
      ) : (
        <View style={styles.bottomSheet}>
          <View style={styles.sheetSurface}>
            <View style={styles.sheetHandle} />
            <ScrollView
              contentContainerStyle={styles.sheetContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.formSection}>
                <Section title={t("delivery.direction")}>
                  <View style={styles.directionRow}>
                    {DIRECTION_MODES.map((mode) => {
                      const active = deliveryMode === mode;
                      return (
                        <TapScale
                          key={mode}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          onPress={() => setDeliveryMode(mode)}
                          style={[
                            styles.directionCard,
                            active && styles.directionCardActive,
                            {
                              borderColor: active ? tokens.colors.primary : tokens.colors.border,
                              backgroundColor: active ? tokens.colors.primarySoft : tokens.colors.surfaceMuted,
                              borderWidth: active ? 1.5 : 1,
                            },
                          ]}
                        >
                          <Ionicons
                            name={mode === "send" ? "paper-plane-outline" : "arrow-down-circle-outline"}
                            size={22}
                            color={active ? tokens.colors.onPrimary : tokens.colors.textMuted}
                          />
                          <View style={styles.directionCopy}>
                            <AppText variant="bodyCompact" weight="semibold" style={{ color: active ? tokens.colors.onPrimary : tokens.colors.text }}>
                              {t(mode === "send" ? "delivery.sendPackage" : "delivery.receivePackage")}
                            </AppText>
                            <AppText variant="captionSmall" style={{ color: active ? tokens.colors.onPrimaryMuted : tokens.colors.textMuted }}>
                              {t(mode === "send" ? "delivery.sendHint" : "delivery.receiveHint")}
                            </AppText>
                          </View>
                        </TapScale>
                      );
                    })}
                  </View>
                </Section>

                <Divider style={styles.divider} />

                <Section title={t("delivery.packageSize")}>
                  <ScrollView horizontal contentContainerStyle={styles.packageTierRow} showsHorizontalScrollIndicator={false}>
                    {MOPED_PACKAGE_OPTIONS.map((option) => {
                      const selected = packageType === option.id;
                      const quotedFare = selected && typeof fareAmd === "number" && fareAmd > 0 ? fareAmd : undefined;
                      const quotedEta = selected && typeof etaMinutes === "number" && etaMinutes > 0 ? etaMinutes : undefined;
                      return (
                        <TapScale
                          key={option.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          onPress={() => setPackageType(option.id)}
                          style={[
                            styles.packageTier,
                            selected && styles.packageTierSelected,
                            {
                              backgroundColor: tokens.colors.surface,
                              borderColor: selected ? tokens.colors.primary : tokens.colors.border,
                              borderWidth: selected ? 1.5 : 1,
                            },
                          ]}
                        >
                          <Ionicons name={option.icon} size={22} color={selected ? tokens.colors.primary : tokens.colors.textMuted} />
                          <AppText variant="label" weight="semibold" numberOfLines={1} style={{ color: tokens.colors.text }}>
                            {t(option.titleKey)}
                          </AppText>
                          <AppText variant="captionSmall" numberOfLines={1} style={{ color: tokens.colors.textMuted }}>
                            {t(option.detailKey)}
                          </AppText>
                          {quotedFare !== undefined || quotedEta !== undefined ? (
                            <View style={styles.tierFooter}>
                              {quotedFare !== undefined ? (
                                <AppText variant="bodyCompact" weight="bold" tabular style={{ color: tokens.colors.text }}>
                                  {formatAmd(quotedFare)}
                                </AppText>
                              ) : null}
                              {quotedEta !== undefined ? (
                                <AppText variant="captionSmall" tabular style={{ color: tokens.colors.textMuted }}>
                                  {`${quotedEta} min`}
                                </AppText>
                              ) : null}
                            </View>
                          ) : selected ? (
                            <View style={styles.tierFooter}>
                              <ShimmerBar width={64} height={14} />
                            </View>
                          ) : null}
                        </TapScale>
                      );
                    })}
                  </ScrollView>
                </Section>

                {deliveryMode === "send" ? (
                  <>
                    <Divider style={styles.divider} />
                    <Section title={t("delivery.recipient")}>
                      <TextField
                        label={t("delivery.recipientName")}
                        value={recipientName}
                        onChangeText={setRecipientName}
                        placeholder={t("delivery.recipientNamePlaceholder")}
                        leftIcon="person-outline"
                      />
                      <PhoneNumberInput
                        accessibilityLabel={t("delivery.recipientPhone")}
                        autoComplete="tel"
                        onChangeText={setRecipientPhone}
                        placeholder="+374 XX XXX XXX"
                        placeholderTextColor={tokens.colors.textSubtle}
                        value={recipientPhone}
                        style={[
                          styles.phoneInput,
                          { color: tokens.colors.text, backgroundColor: tokens.colors.surfaceMuted, borderColor: tokens.colors.border },
                        ]}
                      />
                      <TextField
                        label={t("delivery.noteLabel")}
                        value={note}
                        onChangeText={setNote}
                        placeholder={t("delivery.notePlaceholder")}
                        leftIcon="chatbubble-outline"
                      />
                      {!deliveryValid && deliveryMode === "send" ? (
                        <AppText variant="captionSmall" tone="danger">
                          {t("delivery.recipientRequired")}
                        </AppText>
                      ) : null}
                    </Section>
                  </>
                ) : (
                  <View style={styles.receiveHintSection}>
                    <AppText variant="bodyCompact" tone="muted">
                      {t("delivery.receiveHint")}
                    </AppText>
                  </View>
                )}

                <Divider style={styles.divider} />

                <Section title={t("delivery.window.express") === t("delivery.window.express") ? "Delivery window" : "Delivery window"}>
                  <View style={styles.windowRow}>
                    <TapScale
                      accessibilityRole="button"
                      accessibilityState={{ selected: expressVsScheduled === "express" }}
                      onPress={() => setExpressVsScheduled("express")}
                      style={[styles.windowPill, expressVsScheduled === "express" && styles.windowPillActive]}
                    >
                      <AppText variant="label" weight="semibold" style={{ color: expressVsScheduled === "express" ? tokens.colors.onPrimary : tokens.colors.text }}>
                        {t("delivery.window.express")}
                      </AppText>
                    </TapScale>
                    <TapScale
                      accessibilityRole="button"
                      accessibilityState={{ selected: expressVsScheduled === "scheduled" }}
                      onPress={() => setExpressVsScheduled("scheduled")}
                      style={[styles.windowPill, expressVsScheduled === "scheduled" && styles.windowPillActive]}
                    >
                      <AppText variant="label" weight="semibold" style={{ color: expressVsScheduled === "scheduled" ? tokens.colors.onPrimary : tokens.colors.text }}>
                        {t("delivery.window.scheduled")}
                      </AppText>
                    </TapScale>
                  </View>
                  {expressVsScheduled === "scheduled" ? (
                    <TextField
                      label={t("booking.scheduledFor")}
                      value={String(scheduledPickupAt ?? "")}
                      onChangeText={setScheduledPickupAt}
                      placeholder={t("reserve.chooseTime")}
                      leftIcon="time-outline"
                    />
                  ) : null}
                </Section>

                <Divider style={styles.divider} />

                <Section title={t("delivery.optionsTitle")}>
                  <Switch
                    label={t("delivery.doorToDoorOption")}
                    value={doorToDoor}
                    onValueChange={setDoorToDoor}
                  />
                  <Switch
                    label={t("delivery.thermalBagOption")}
                    value={packageType === "thermal_bag"}
                    onValueChange={(v) => setThermalBag(v)}
                  />
                  <Switch
                    label={t("booking.prohibitedGoodsTitle")}
                    subtitle={t("booking.prohibitedGoodsDescription")}
                    value={restrictedGoodsConfirmed}
                    onValueChange={setRestrictedGoodsConfirmed}
                  />
                </Section>
              </View>
            </ScrollView>
            <View style={styles.stickyFooter}>
              <View style={styles.footerRow}>
                <View style={styles.paymentPillRow}>
                  <Ionicons name={paymentMethod === "cash" ? "cash-outline" : paymentMethod === "card" ? "card-outline" : "business-outline"} size={20} color={tokens.colors.textMuted} />
                  <AppText variant="label" weight="semibold" style={{ color: tokens.colors.text, marginLeft: tokens.spacing.xs }}>
                    {t(`payment.${paymentMethod}`)}
                  </AppText>
                </View>
                <View style={styles.totalRow}>
                  <AppText variant="label" weight="semibold" tone="muted">
                    {t("delivery.fareTotal")}
                  </AppText>
                  <AppText variant="cardTitleCompact" weight="bold" tabular style={{ color: tokens.colors.text }}>
                    {fareAmd != null ? formatAmd(fareAmd) : "—"}
                  </AppText>
                </View>
              </View>
              <Button
                label={t("delivery.orderDelivery")}
                onPress={handleBook}
                fullWidth
                disabled={!canBook}
                loading={isSubmitting}
              />
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#000000",
  },
  floatingHeader: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingTop: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: "600",
    color: "#111827",
  },
  headerSpacer: {
    width: 44,
  },
  trackingOverlay: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingBottom: 24,
  },
  trackingCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    marginHorizontal: 16,
  },
  trackingHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  trackingShimmer: {
    gap: 8,
    marginBottom: 16,
  },
  shimmerSecond: {
    marginTop: 4,
  },
  shimmerThird: {
    marginTop: 4,
  },
  driverCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 8,
  },
  driverAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#EBF3FF",
    alignItems: "center",
    justifyContent: "center",
  },
  driverCopy: {
    flex: 1,
    gap: 4,
  },
  driverMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  driverActions: {
    flexDirection: "row",
    gap: 10,
  },
  textButton: {
    flex: 1,
  },
  bottomSheet: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: 700,
  },
  sheetSurface: {
    backgroundColor: "#FFFFFF",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#E5E7EB",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: "hidden",
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#E5E7EB",
    alignSelf: "center",
    marginVertical: 8,
  },
  sheetContent: {
    paddingHorizontal: 16,
    paddingBottom: FOOTER_HEIGHT + 24,
    gap: 16,
  },
  formSection: {
    gap: 8,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "#E5E7EB",
    marginVertical: 4,
  },
  directionRow: {
    flexDirection: "row",
    gap: 10,
  },
  directionCard: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  directionCardActive: {
    borderWidth: 1.5,
  },
  directionCopy: {
    gap: 2,
  },
  packageTierRow: {
    gap: 10,
    paddingVertical: 4,
  },
  packageTier: {
    width: 176,
    padding: 14,
    borderRadius: 16,
    gap: 6,
    borderWidth: 1,
    alignItems: "center",
  },
  packageTierSelected: {
    borderWidth: 1.5,
  },
  tierFooter: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginTop: 6,
  },
  phoneInput: {
    height: 50,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  receiveHintSection: {
    paddingVertical: 8,
  },
  windowRow: {
    flexDirection: "row",
    gap: 8,
  },
  windowPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#F3F4F6",
  },
  windowPillActive: {
    backgroundColor: "#0066FF",
    borderColor: "#0066FF",
  },
  stickyFooter: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "#FFFFFF",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#E5E7EB",
    paddingHorizontal: 16,
    paddingVertical: 12,
    paddingBottom: 24,
  },
  footerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  paymentPillRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  totalRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
  },
});
