import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Smooth3DVehicleMarker } from "@/components/map/Smooth3DVehicleMarker";
import { VonixMap } from "@/components/map/VonixMap";
import {
  AppScreen,
  InfoRow,
  OfflineNotice,
  PlateBadge,
  ScreenState,
  Section,
} from "@/components/ui/kit";
import { formatCurrencyAMD } from "@/components/ui/format";
import { AppText } from "@/components/ui/primitives";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import type { Coordinate } from "@/type";
import {
  createFleetVehicle,
  fetchFleetDashboard,
  updateFleetDriverSplit,
  type FleetDashboardData,
  type FleetDriverEarnings,
  type FleetVehicle,
  type NewFleetVehicle,
} from "@/services/fleetApi";
import { signOutPartner } from "@/services/partnerOnboarding";

const YEREVAN: Coordinate = { lat: 40.1792, lng: 44.4991 };
const VEHICLE_TYPES: { value: NewFleetVehicle["serviceType"]; label: string }[] = [
  { value: "CAR", label: "Car" },
  { value: "MOPED", label: "Moped" },
  { value: "VAN", label: "Van" },
  { value: "TRUCK", label: "Truck" },
];

function serviceLabel(value: string): string {
  const labels: Record<string, string> = {
    CAR: "Car",
    MOPED: "Moped",
    MOTORCYCLE: "Motorcycle",
    VAN: "Van",
    TRUCK: "Truck",
    SPRINTER: "Sprinter",
  };
  return labels[value] ?? "Vehicle";
}

function verificationLabel(value: string): string {
  const normalized = value.toUpperCase();
  if (normalized === "APPROVED" || normalized === "VERIFIED") return "Verified";
  if (normalized === "REJECTED") return "Rejected";
  return "Under review";
}

function vehicleMarkerCategory(value: string): "car" | "moped" | "cargo" {
  const normalized = value.toUpperCase();
  if (normalized === "MOPED" || normalized === "MOTORCYCLE") return "moped";
  if (normalized === "CAR") return "car";
  return "cargo";
}

function formatSplit(value: number): string {
  return `${value}%`;
}

export function FleetOwnerDashboard() {
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<FleetDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [operationError, setOperationError] = useState("");
  const [operationPending, setOperationPending] = useState(false);
  const [showVehicleForm, setShowVehicleForm] = useState(false);
  const [vehicleType, setVehicleType] = useState<NewFleetVehicle["serviceType"]>("CAR");
  const [makeModel, setMakeModel] = useState("");
  const [plateNumber, setPlateNumber] = useState("");
  const [editingDriverId, setEditingDriverId] = useState<string | null>(null);
  const [splitDraft, setSplitDraft] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const next = await fetchFleetDashboard();
      setData(next);
    } catch (cause) {
      console.error("Could not load Fleet Owner portal data.", cause);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchFleetDashboard()
      .then((next) => {
        if (active) setData(next);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        console.error("Could not load Fleet Owner portal data.", cause);
        setLoadError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const performOperation = useCallback(
    async (operation: () => Promise<void>, success?: () => void) => {
      setOperationPending(true);
      setOperationError("");
      try {
        await operation();
        success?.();
        await loadData();
      } catch (cause) {
        console.error("Fleet Owner action failed.", cause);
        setOperationError(
          "That update could not be completed. Check your connection and try again.",
        );
      } finally {
        setOperationPending(false);
      }
    },
    [loadData],
  );

  const submitVehicle = () => {
    const vehicle: NewFleetVehicle = {
      serviceType: vehicleType,
      makeModel: makeModel.trim(),
      ...(plateNumber.trim() ? { plateNumber: plateNumber.trim() } : {}),
    };
    void performOperation(
      () => createFleetVehicle(vehicle),
      () => {
        setMakeModel("");
        setPlateNumber("");
        setShowVehicleForm(false);
      },
    );
  };

  const submitSplit = (driver: FleetDriverEarnings) => {
    const parsedShare = Number(splitDraft);
    if (!Number.isInteger(parsedShare) || parsedShare < 1 || parsedShare > 95) {
      setOperationError("Enter a whole-number driver share from 1% to 95%.");
      return;
    }
    void performOperation(
      () => updateFleetDriverSplit(driver.driverProfileId, parsedShare),
      () => {
        setEditingDriverId(null);
        setSplitDraft("");
      },
    );
  };

  const signOut = async () => {
    try {
      await signOutPartner();
      router.replace("/driver");
    } catch (cause) {
      console.error("Could not sign out of Fleet Owner portal.", cause);
      setOperationError("Sign out could not be completed. Please try again.");
    }
  };
  const vehicleByDriver = new Map(
    (data?.mapVehicles ?? []).map((mapVehicle) => [
      mapVehicle.driverId,
      mapVehicle.vehicle,
    ] as const),
  );

  return (
    <AppScreen
      scroll
      contentStyle={[
        styles.content,
        { paddingBottom: Math.max(insets.bottom, 16) + 12 },
      ]}
    >
      <OfflineNotice style={styles.offlineNotice} />
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <AppText variant="captionSmall" tone="primary" weight="bold">
            VONIX BUSINESS
          </AppText>
          <AppText variant="screenTitle">Fleet operations</AppText>
          <AppText variant="bodyCompact" tone="muted">
            {data?.overview.fleet.name ?? "Fleet Owner"}
          </AppText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          onPress={() => void signOut()}
          style={styles.iconButton}
        >
          <Ionicons name="log-out-outline" size={20} color={tokens.colors.text} />
        </Pressable>
      </View>

      <ScreenState
        loading={loading}
        loadingRows={5}
        error={
          loadError
            ? {
                title: "Fleet data is unavailable",
                description: "We couldn't load your fleet workspace. Check your connection and try again.",
                onRetry: loadData,
                retryLabel: "Try again",
              }
            : null
        }
      >
        {data ? (
          <>
            <Section title="Fleet snapshot" subtitle={data.overview.fleet.sector}>
              <View style={styles.metricsPanel}>
                <Metric label="Online" value={data.overview.stats.onlineNow} />
                <Metric label="Drivers" value={data.overview.stats.totalDrivers} />
                <Metric label="Active orders" value={data.overview.stats.activeOrders} />
                <Metric label="Completed trips" value={data.overview.stats.tripsCompleted} />
              </View>
            </Section>

            <Section
              title="Live fleet"
              subtitle={`${data.mapVehicles.length} online ${data.mapVehicles.length === 1 ? "vehicle" : "vehicles"} reporting location`}
            >
              <View style={styles.mapFrame}>
                <VonixMap
                  darkMode={tokens.darkMode}
                  initialCenter={data.mapVehicles[0]
                    ? { lat: data.mapVehicles[0].lat, lng: data.mapVehicles[0].lng }
                    : YEREVAN}
                  initialZoom={data.mapVehicles.length ? 12.5 : 11.5}
                  style={StyleSheet.absoluteFill}
                >
                  {data.mapVehicles.map((vehicle) => (
                    <Smooth3DVehicleMarker
                      key={vehicle.driverId}
                      category={vehicleMarkerCategory(vehicle.vehicleType)}
                      coordinate={{ lat: vehicle.lat, lng: vehicle.lng }}
                      title={vehicle.name}
                      description={
                        vehicle.vehicle
                          ? `${vehicle.vehicle.makeModel}${vehicle.onTrip ? " · On trip" : " · Online"}`
                          : vehicle.onTrip
                            ? "On trip"
                            : "Online"
                      }
                    />
                  ))}
                </VonixMap>
                <View pointerEvents="none" style={styles.mapLivePill}>
                  <View style={styles.mapLiveDot} />
                  <AppText variant="captionSmall" weight="bold">
                    {data.overview.stats.onlineNow} online
                  </AppText>
                  <AppText variant="captionSmall" tone="muted">
                    · {data.overview.stats.activeOrders} active
                  </AppText>
                </View>
                {data.mapVehicles.length === 0 ? (
                  <View pointerEvents="none" style={styles.mapEmpty}>
                    <AppText variant="caption" tone="muted">
                      No online vehicle locations are available right now.
                    </AppText>
                  </View>
                ) : null}
              </View>
            </Section>

            <Section
              title="Vehicles"
              subtitle="Compliance and live shift status"
              action={
                <Pressable
                  accessibilityRole="button"
                  disabled={operationPending}
                  onPress={() => {
                    setOperationError("");
                    setShowVehicleForm((visible) => !visible);
                  }}
                  style={styles.textAction}
                >
                  <AppText variant="label" tone="primary">
                    {showVehicleForm ? "Cancel" : "Add vehicle"}
                  </AppText>
                </Pressable>
              }
            >
              {showVehicleForm ? (
                <View style={styles.form}>
                  <AppText variant="label">Vehicle type</AppText>
                  <View style={styles.choiceRow}>
                    {VEHICLE_TYPES.map((option) => (
                      <Pressable
                        key={option.value}
                        accessibilityRole="button"
                        accessibilityState={{ selected: vehicleType === option.value }}
                        onPress={() => setVehicleType(option.value)}
                        style={[
                          styles.choice,
                          vehicleType === option.value && styles.choiceSelected,
                        ]}
                      >
                        <AppText
                          variant="captionSmall"
                          tone={vehicleType === option.value ? "primary" : "muted"}
                        >
                          {option.label}
                        </AppText>
                      </Pressable>
                    ))}
                  </View>
                  <TextInput
                    accessibilityLabel="Vehicle make and model"
                    onChangeText={setMakeModel}
                    placeholder="Make and model"
                    placeholderTextColor={tokens.colors.textSubtle}
                    style={styles.input}
                    value={makeModel}
                  />
                  <TextInput
                    accessibilityLabel="Vehicle plate number"
                    autoCapitalize="characters"
                    onChangeText={setPlateNumber}
                    placeholder="Plate number (optional)"
                    placeholderTextColor={tokens.colors.textSubtle}
                    style={styles.input}
                    value={plateNumber}
                  />
                  <ActionButton
                    label="Save vehicle"
                    pending={operationPending}
                    onPress={submitVehicle}
                    tokens={tokens}
                  />
                </View>
              ) : null}
              <ScreenState
                empty={
                  data.vehicles.length === 0
                    ? {
                        title: "No vehicles registered",
                        description: "Add a fleet vehicle to start managing its compliance and shift status.",
                      }
                    : null
                }
              >
                {data.vehicles.map((vehicle, index) => (
                  <VehicleRow
                    key={vehicle.id}
                    index={index}
                    vehicle={vehicle}
                    tokens={tokens}
                  />
                ))}
              </ScreenState>
              <AppText variant="caption" tone="muted" style={styles.note}>
                Drivers start and end their own shifts. This workspace shows current active shifts but cannot assign a vehicle to a driver.
              </AppText>
            </Section>

            <Section
              title="Drivers"
              subtitle={`${data.overview.stats.verified} verified`}
            >
              <ScreenState
                empty={
                  data.overview.drivers.length === 0
                    ? {
                        title: "No assigned drivers",
                        description: "Assigned fleet drivers will appear here when the partner account is linked.",
                      }
                    : null
                }
              >
                {data.overview.drivers.map((driver, index) => (
                  <View key={driver.assignmentId}>
                    {index > 0 ? <View style={styles.divider} /> : null}
                    <View style={styles.driverRow}>
                      <View style={styles.vehicleCopy}>
                        <AppText variant="cardTitleCompact">{driver.name}</AppText>
                        <AppText variant="caption" tone="muted">
                          {driver.vehicleType
                            ? serviceLabel(driver.vehicleType)
                            : "Fleet driver"}
                          {" · "}
                          {driver.isVerified ? "Verified" : "Verification pending"}
                        </AppText>
                      </View>
                      <View style={styles.statusInline}>
                        {vehicleByDriver.get(driver.driverId)?.plateNumber ? (
                          <PlateBadge
                            plateNumber={
                              vehicleByDriver.get(driver.driverId)?.plateNumber ?? ""
                            }
                          />
                        ) : null}
                        <View
                          style={[
                            styles.statusDot,
                            {
                              backgroundColor: driver.isOnline
                                ? tokens.colors.success
                                : tokens.colors.textSubtle,
                            },
                          ]}
                        />
                        <AppText variant="captionSmall" tone="muted">
                          {driver.isOnline ? "Online" : "Offline"}
                        </AppText>
                      </View>
                    </View>
                  </View>
                ))}
              </ScreenState>
            </Section>

            <Section
              title="Fleet earnings"
              subtitle={`Last ${data.earnings.days} days · server-calculated settlement`}
            >
              <View style={styles.earningsSummary}>
                <AppText variant="caption" tone="muted">Fleet share</AppText>
                <AppText variant="sectionTitle" weight="bold" tabular>
                  {formatCurrencyAMD(data.earnings.totals.fleetAmd)}
                </AppText>
                <View style={styles.earningsMeta}>
                  <AppText variant="caption" tone="muted">
                    Gross {formatCurrencyAMD(data.earnings.totals.grossAmd)}
                  </AppText>
                  <AppText variant="caption" tone="muted">
                    {data.earnings.totals.trips} completed trips
                  </AppText>
                </View>
              </View>
              <ScreenState
                empty={
                  data.earnings.drivers.length === 0
                    ? {
                        title: "No completed trips in this period",
                        description: "Driver and fleet settlements will appear after completed fleet trips.",
                      }
                    : null
                }
              >
                {data.earnings.drivers.map((driver, index) => (
                  <View key={driver.driverProfileId}>
                    {index > 0 ? <View style={styles.divider} /> : null}
                    <View style={styles.earningRow}>
                      <View style={styles.earningHeader}>
                        <View style={styles.vehicleCopy}>
                          <AppText variant="cardTitleCompact">{driver.name}</AppText>
                          <AppText variant="caption" tone="muted">
                            {driver.trips} trips · driver share {formatSplit(driver.driverSharePercent)}
                          </AppText>
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          disabled={operationPending}
                          onPress={() => {
                            setOperationError("");
                            setEditingDriverId((current) =>
                              current === driver.driverProfileId
                                ? null
                                : driver.driverProfileId,
                            );
                            setSplitDraft(String(driver.driverSharePercent));
                          }}
                          style={styles.textAction}
                        >
                          <AppText variant="captionSmall" tone="primary">
                            {editingDriverId === driver.driverProfileId ? "Cancel" : "Adjust"}
                          </AppText>
                        </Pressable>
                      </View>
                      <View style={styles.earningTotals}>
                        <InfoRow
                          label="Driver"
                          value={formatCurrencyAMD(driver.driverAmd)}
                        />
                        <InfoRow
                          label="Fleet"
                          value={formatCurrencyAMD(driver.fleetAmd)}
                        />
                      </View>
                      {editingDriverId === driver.driverProfileId ? (
                        <View style={styles.splitEditor}>
                          <TextInput
                            accessibilityLabel={`Driver share for ${driver.name}`}
                            keyboardType="number-pad"
                            onChangeText={setSplitDraft}
                            style={[styles.input, styles.splitInput]}
                            value={splitDraft}
                          />
                          <AppText variant="caption" tone="muted">%</AppText>
                          <ActionButton
                            label="Save"
                            pending={operationPending}
                            onPress={() => submitSplit(driver)}
                            tokens={tokens}
                          />
                        </View>
                      ) : null}
                    </View>
                  </View>
                ))}
              </ScreenState>
            </Section>

            <Section title="Revenue split availability">
              <AppText variant="bodyCompact" tone="muted">
                Split adjustments are available for drivers with completed trips in the selected earnings period. The current partner API does not return split settings for drivers without earnings in that period.
              </AppText>
            </Section>
          </>
        ) : null}
      </ScreenState>
      {operationError ? (
        <AppText accessibilityRole="alert" variant="caption" tone="danger">
          {operationError}
        </AppText>
      ) : null}
    </AppScreen>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  const tokens = useTokens();
  const styles = createStyles(tokens);
  return (
    <View style={styles.metric}>
      <AppText variant="sectionTitle" tabular>{value}</AppText>
      <AppText variant="caption" tone="muted">{label}</AppText>
    </View>
  );
}

function VehicleRow({
  vehicle,
  index,
  tokens,
}: {
  vehicle: FleetVehicle;
  index: number;
  tokens: DesignTokens;
}) {
  const styles = createStyles(tokens);
  return (
    <View>
      {index > 0 ? <View style={styles.divider} /> : null}
      <View style={styles.vehicleRow}>
        <View style={styles.vehicleCopy}>
          <AppText variant="cardTitleCompact">{vehicle.makeModel}</AppText>
          <AppText variant="caption" tone="muted">
            {serviceLabel(vehicle.serviceType)} · {verificationLabel(vehicle.verificationStatus)}
            {vehicle.docsExpired ? " · Documents expired" : ""}
          </AppText>
          <AppText variant="captionSmall" tone="muted">
            {vehicle.activeShifts === 0
              ? "No active shift"
              : `${vehicle.activeShifts} active ${vehicle.activeShifts === 1 ? "shift" : "shifts"}`}
            {" · "}
            {vehicle.isActive ? "Enabled" : "Inactive"}
          </AppText>
        </View>
        {vehicle.plateNumber ? <PlateBadge plateNumber={vehicle.plateNumber} /> : null}
      </View>
    </View>
  );
}

function ActionButton({
  label,
  pending,
  onPress,
  tokens,
}: {
  label: string;
  pending: boolean;
  onPress: () => void;
  tokens: DesignTokens;
}) {
  const styles = createStyles(tokens);
  return (
    <Pressable
      accessibilityRole="button"
      disabled={pending}
      onPress={onPress}
      style={[styles.primaryButton, pending && styles.buttonDisabled]}
    >
      <AppText variant="label" tone="onPrimary">
        {pending ? "Saving…" : label}
      </AppText>
    </Pressable>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    content: {
      paddingHorizontal: tokens.spacing.screen,
      paddingTop: tokens.spacing.md,
      paddingBottom: tokens.spacing.xxl,
      gap: tokens.spacing.lg,
    },
    offlineNotice: { marginHorizontal: -tokens.spacing.screen },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: tokens.spacing.md,
    },
    headerCopy: { flex: 1, gap: tokens.spacing.xxs },
    iconButton: {
      minWidth: tokens.sizes.touchTarget,
      minHeight: tokens.sizes.touchTarget,
      borderRadius: tokens.radii.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    metricsPanel: {
      flexDirection: "row",
      flexWrap: "wrap",
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      borderRadius: tokens.radii.card,
      backgroundColor: tokens.colors.surface,
      paddingVertical: tokens.spacing.md,
    },
    metric: {
      width: "50%",
      minHeight: tokens.sizes.listRowHeight,
      justifyContent: "center",
      paddingHorizontal: tokens.spacing.md,
      paddingVertical: tokens.spacing.xs,
      gap: tokens.spacing.xxs,
    },
    mapFrame: {
      height: 280,
      overflow: "hidden",
      borderRadius: tokens.radii.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    mapLivePill: {
      position: "absolute",
      top: tokens.spacing.sm,
      left: tokens.spacing.sm,
      minHeight: tokens.sizes.smallButtonHeight,
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
      paddingHorizontal: tokens.spacing.sm,
      borderRadius: tokens.radii.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
    },
    mapLiveDot: {
      width: 7,
      height: 7,
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.success,
    },
    mapEmpty: {
      position: "absolute",
      left: tokens.spacing.md,
      right: tokens.spacing.md,
      bottom: tokens.spacing.md,
      alignItems: "center",
      padding: tokens.spacing.sm,
      borderRadius: tokens.radii.input,
      backgroundColor: tokens.colors.surface,
    },
    textAction: {
      minHeight: tokens.sizes.touchTarget,
      justifyContent: "center",
      paddingHorizontal: tokens.spacing.xs,
    },
    form: {
      gap: tokens.spacing.sm,
      paddingVertical: tokens.spacing.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: tokens.colors.divider,
    },
    choiceRow: { flexDirection: "row", flexWrap: "wrap", gap: tokens.spacing.xs },
    choice: {
      minHeight: tokens.sizes.smallButtonHeight,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: tokens.spacing.sm,
      borderRadius: tokens.radii.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
    },
    choiceSelected: { borderColor: tokens.colors.primary },
    input: {
      minHeight: tokens.sizes.inputHeight,
      paddingHorizontal: tokens.spacing.md,
      borderRadius: tokens.radii.input,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
      color: tokens.colors.text,
      fontFamily: tokens.fonts.regular,
      fontSize: tokens.typography.bodyCompact.fontSize,
    },
    primaryButton: {
      minHeight: tokens.sizes.buttonHeight,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: tokens.radii.button,
      backgroundColor: tokens.colors.primary,
      paddingHorizontal: tokens.spacing.lg,
    },
    buttonDisabled: { opacity: 0.6 },
    note: { marginTop: tokens.spacing.sm },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: tokens.colors.divider,
      marginVertical: tokens.spacing.sm,
    },
    vehicleRow: {
      minHeight: tokens.sizes.listRowHeight,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: tokens.spacing.md,
      paddingVertical: tokens.spacing.sm,
    },
    vehicleCopy: { flex: 1, gap: tokens.spacing.xxs },
    driverRow: {
      minHeight: tokens.sizes.listRowHeight,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: tokens.spacing.md,
      paddingVertical: tokens.spacing.sm,
    },
    statusInline: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
    },
    statusDot: {
      width: 7,
      height: 7,
      borderRadius: tokens.radii.pill,
    },
    earningsSummary: {
      padding: tokens.spacing.md,
      borderRadius: tokens.radii.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
      gap: tokens.spacing.xs,
    },
    earningsMeta: {
      flexDirection: "row",
      justifyContent: "space-between",
      flexWrap: "wrap",
      gap: tokens.spacing.sm,
    },
    earningRow: { paddingVertical: tokens.spacing.sm },
    earningHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: tokens.spacing.sm,
    },
    earningTotals: { marginTop: tokens.spacing.xs },
    splitEditor: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
      marginTop: tokens.spacing.sm,
    },
    splitInput: { width: 88 },
  });
