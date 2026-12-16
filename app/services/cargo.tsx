import { RideMap } from "@/components/RideMap";
import { DeliveryVehicleArtwork } from "@/components/DeliveryVehicleArtwork";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";
import { TapScale } from "@/components/ui/VonixMotion";
import { AppText, Divider, ShimmerBar, Timeline } from "@/components/ui/primitives";
import { Button } from "@/components/ui/buttons";
import { TextField, Switch } from "@/components/ui/inputs";
import { PlateBadge, Section, InfoRow, ScreenState } from "@/components/ui/kit";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBookingFlow } from "@/hooks/useBookingFlow";
import {
  requestRouteQuote,
  createBooking,
  getBookingStatus,
  type DeliveryBookingDetails,
} from "@/services/vonixApi";
import { RouteQuote, VonixPlace, CargoVehicleClass } from "@/type";
import {
  buildCargoDeliveryDetails,
  CARGO_LOADER_SURCHARGE_AMD,
  CARGO_PACKING_SURCHARGE_AMD,
  CARGO_SIZE_ORDER,
  CARGO_VEHICLE_SPECS,
  cargoAddOnFareAmd,
  type CargoSpecLocale,
} from "@/services/deliveryPricing";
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

type VehicleClass = CargoVehicleClass;

const SHEET_FRAC = 0.66;
const FOOTER_HEIGHT = 110;

function formatDistanceMeters(meters: number): string {
  return meters >= 1_000
    ? `${(meters / 1_000).toFixed(1)} km`
    : `${Math.round(meters)} m`;
}

export default function CargoScreen() {
  const { t, language } = useLanguage();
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

  const [vehicleClass, setVehicleClass] = useState<VehicleClass>("small_van");
  const [movers, setMovers] = useState<0 | 1 | 2>(0);
  const [packingMaterials, setPackingMaterials] = useState(false);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("+374");
  const [cargoNote, setCargoNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "card" | "business">("cash");
  const [scope, setScope] = useState<"inCity" | "intercity" | "pickupPoints">("inCity");
  const [expressVsScheduled, setExpressVsScheduled] = useState<"express" | "scheduled">("express");
  const [scheduledPickupAt, setScheduledPickupAt] = useState<string | undefined>(undefined);
  const [floor, setFloor] = useState("");
  const [entrance, setEntrance] = useState("");
  const [freightElevator, setFreightElevator] = useState(false);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const quoteRef = useRef<AbortController | null>(null);

  const locale = language as CargoSpecLocale;

  const deliveryDetails = useMemo<DeliveryBookingDetails>(() =>
    buildCargoDeliveryDetails({
      vehicleClass,
      movers,
      packingMaterials,
    }),
  [vehicleClass, movers, packingMaterials]);

  const addOnFareAmd = cargoAddOnFareAmd(movers, packingMaterials);

  const isValid = useMemo(() => {
    if (!origin || !destination) return false;
    return isValidE164Phone(contactPhone);
  }, [contactPhone, origin, destination]);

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

    const cargoDetails = {
      vehicleClass,
      movers,
      packingMaterials,
    };

    void requestRouteQuote(
      "cargo",
      origin,
      destination,
      signal,
      expressVsScheduled === "scheduled" ? scheduledPickupAt : undefined,
      "start",
      stops.filter((stop): stop is NonNullable<typeof stop> => stop !== null),
      undefined,
      undefined,
      cargoDetails,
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
    vehicleClass,
    movers,
    packingMaterials,
  ]);

  const fareAmd = quote?.fareAmd;
  const etaMinutes =
    quote?.etaMinutes ??
    (quote ? Math.max(1, Math.ceil(quote.durationSeconds / 60)) : undefined);
  const distanceMeters = quote?.distanceMeters;

  const totalFareAmd = fareAmd != null ? fareAmd + addOnFareAmd : null;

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
      { pickupNote: cargoNote },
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
    cargoNote,
    book,
  ]);

  const isTracking = Boolean(booking.requestId);
  const isFindingDriver =
    isTracking && booking.requestStatus === "matching" && !booking.driver;
  const driver = booking.driver;

  const trackingSteps = useMemo(() => {
    if (isFindingDriver) {
      return [
        { title: t("tracking.assigningVehicle"), current: true },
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

  const handleBack = useCallback(() => {
    // Navigate back via router
  }, []);

  const spec = vehicleClass ? CARGO_VEHICLE_SPECS[vehicleClass][locale] : null;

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
          <Ionicons name="arrow-back" size={20} color={tokens.colors.ink} />
        </TouchableOpacity>
        <AppText variant="screenTitle" weight="semibold" style={styles.headerTitle}>
          {t("delivery.cargoTitle")}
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
                    {isFindingDriver ? t("tracking.assigningVehicle") : t("tracking.findingCourier")}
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
                          onPress={() => {}}
                          icon={<Ionicons name="call-outline" size={18} color={tokens.colors.primary} />}
                          style={styles.textButton}
                        />
                        <Button
                          variant="text"
                          label={t("booking.chat")}
                          onPress={() => {}}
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
                <Section title={t("delivery.vehicleSize")}>
                  <View style={styles.scopeRow}>
                    {[
                      { id: "inCity", label: t("delivery.scope.inCity") },
                      { id: "intercity", label: t("delivery.scope.intercity") },
                      { id: "pickupPoints", label: t("delivery.scope.pickupPoints") },
                    ].map((item) => (
                      <TapScale
                        key={item.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected: scope === item.id }}
                        onPress={() => setScope(item.id as "inCity" | "intercity" | "pickupPoints")}
                        style={[styles.scopePill, scope === item.id && styles.scopePillActive]}
                      >
                        <AppText variant="label" weight="semibold" style={{ color: scope === item.id ? tokens.colors.onPrimary : tokens.colors.text }}>
                          {item.label}
                        </AppText>
                      </TapScale>
                    ))}
                  </View>
                </Section>

                <Divider style={styles.divider} />

                <Section title={t("delivery.vehicleSize")}>
                  <ScrollView horizontal contentContainerStyle={styles.vehicleTierRow} showsHorizontalScrollIndicator={false}>
                    {CARGO_SIZE_ORDER.map((tier) => {
                      const selected = vehicleClass === tier;
                      const specData = CARGO_VEHICLE_SPECS[tier][locale];
                      return (
                        <TapScale
                          key={tier}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          onPress={() => setVehicleClass(tier)}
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
                          <View style={styles.tierArtwork}>
                            <DeliveryVehicleArtwork
                              type={tier === "heavy_mover" ? "xl_sprinter" : tier}
                              photorealistic
                              transparent
                              style={styles.tierArtworkImage}
                            />
                          </View>
                          <AppText variant="label" weight="semibold" numberOfLines={1} style={{ color: tokens.colors.text, textAlign: "center" }}>
                            {t(`delivery.vehicle.${tier}`)}
                          </AppText>
                          <AppText variant="captionSmall" numberOfLines={2} style={{ color: tokens.colors.textMuted, textAlign: "center" }}>
                            {specData.dimensions}
                          </AppText>
                          <View style={styles.tierFooter}>
                            <AppText variant="bodyCompact" weight="bold" tabular style={{ color: tokens.colors.text, textAlign: "center" }}>
                              {specData.payload}
                            </AppText>
                          </View>
                          {selected && (
                            <View style={[styles.tierCheck, { backgroundColor: tokens.colors.primary }]} />
                          )}
                        </TapScale>
                      );
                    })}
                  </ScrollView>
                </Section>

                <Divider style={styles.divider} />

                <Section title={t("delivery.loaders")}>
                  <View style={styles.loadersRow}>
                    <View style={styles.loadersLabel}>
                      <AppText variant="label" weight="semibold" style={{ color: tokens.colors.text }}>
                        {t("delivery.loaders")}
                      </AppText>
                      <AppText variant="captionSmall" tabular style={{ color: tokens.colors.textMuted, marginTop: 2 }}>
                        {movers === 0 ? t("delivery.noLoadersHelp") : `+${formatAmd(CARGO_LOADER_SURCHARGE_AMD[movers])}`}
                      </AppText>
                    </View>
                    <View style={styles.counter}>
                      {([0, 1, 2] as const).map((count) => {
                        const active = movers === count;
                        return (
                          <TapScale
                            key={count}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                            onPress={() => setMovers(count)}
                            style={[
                              styles.counterOption,
                              active && styles.counterOptionActive,
                              {
                                backgroundColor: active ? (darkMode ? "#FFFFFF" : "#111827") : tokens.colors.surfaceMuted,
                                borderColor: active ? (darkMode ? "#111827" : tokens.colors.border) : tokens.colors.border,
                              },
                            ]}
                          >
                            <AppText variant="label" weight="semibold" tabular style={{ color: active ? (darkMode ? "#111827" : "#FFFFFF") : tokens.colors.text }}>
                              {count === 0 ? t("delivery.none") : `+${count}`}
                            </AppText>
                          </TapScale>
                        );
                      })}
                    </View>
                  </View>
                </Section>

                <Divider style={styles.divider} />

                <Switch
                  label={t("delivery.packing")}
                  subtitle={t("delivery.packingFare")}
                  value={packingMaterials}
                  onValueChange={setPackingMaterials}
                />

                <Divider style={styles.divider} />

                <Section title={t("delivery.recipient")}>
                  <TextField
                    label={t("cargo.recipientName")}
                    value={contactName}
                    onChangeText={setContactName}
                    placeholder={t("delivery.recipientNamePlaceholder")}
                    leftIcon="person-outline"
                  />
                  <PhoneNumberInput
                    accessibilityLabel={t("cargo.recipientPhone")}
                    autoComplete="tel"
                    onChangeText={setContactPhone}
                    placeholder="+374 XX XXX XXX"
                    placeholderTextColor={tokens.colors.textSubtle}
                    value={contactPhone}
                    style={[
                      styles.phoneInput,
                      { color: tokens.colors.text, backgroundColor: tokens.colors.surfaceMuted, borderColor: tokens.colors.border },
                    ]}
                  />
                  <TextField
                    label={t("delivery.noteLabel")}
                    value={cargoNote}
                    onChangeText={setCargoNote}
                    placeholder={t("delivery.notePlaceholder")}
                    leftIcon="chatbubble-outline"
                  />
                  {!deliveryValid ? (
                    <AppText variant="captionSmall" tone="danger">
                      {t("cargo.recipientRequired")}
                    </AppText>
                  ) : null}
                </Section>

                <Divider style={styles.divider} />

                <Section title="Access details">
                  <TextField
                    label={t("food.entrance")}
                    value={entrance}
                    onChangeText={setEntrance}
                    placeholder={t("booking.entrancePlaceholder")}
                    leftIcon="book-outline"
                  />
                  <TextField
                    label={t("food.floor")}
                    value={floor}
                    onChangeText={setFloor}
                    placeholder="Floor"
                    leftIcon="build-outline"
                  />
                  <Switch
                    label="Freight elevator"
                    value={freightElevator}
                    onValueChange={setFreightElevator}
                  />
                </Section>

                <Divider style={styles.divider} />

                <Section title={t("delivery.window.express") === t("delivery.window.express") ? "Pickup timing" : "Pickup timing"}>
                  <View style={styles.windowRow}>
                    <TapScale
                      accessibilityRole="button"
                      accessibilityState={{ selected: expressVsScheduled === "express" }}
                      onPress={() => setExpressVsScheduled("express")}
                      style={[styles.windowPill, expressVsScheduled === "express" && styles.windowPillActive]}
                    >
                      <AppText variant="label" weight="semibold" style={{ color: expressVsScheduled === "express" ? tokens.colors.onPrimary : tokens.colors.text }}>
                        In 5–30 min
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
                    {totalFareAmd != null ? formatAmd(totalFareAmd) : "—"}
                  </AppText>
                </View>
              </View>
              <Button
                label={t("cargo.orderCargo")}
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
  scopeRow: {
    flexDirection: "row",
    gap: 8,
  },
  scopePill: {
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
  scopePillActive: {
    backgroundColor: "#0066FF",
    borderColor: "#0066FF",
  },
  vehicleTierRow: {
    gap: 10,
    paddingVertical: 4,
  },
  packageTier: {
    width: 150,
    padding: 12,
    borderRadius: 16,
    gap: 6,
    borderWidth: 1,
    alignItems: "center",
  },
  packageTierSelected: {
    borderWidth: 1.5,
  },
  tierArtwork: {
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
  },
  tierArtworkImage: {
    width: 100,
    height: 56,
  },
  tierFooter: {
    marginTop: 4,
  },
  tierCheck: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  loadersRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
  },
  loadersLabel: {
    flex: 1,
    gap: 4,
  },
  counter: {
    flexDirection: "row",
    gap: 6,
  },
  counterOption: {
    minWidth: 44,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  counterOptionActive: {
    transform: [{ scale: 1.02 }],
  },
  phoneInput: {
    height: 50,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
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
