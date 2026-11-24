import {
  AppText as Text,
  Dialog,
  PrimaryButton,
  SecondaryButton,
} from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { Marker } from "@maplibre/maplibre-react-native";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { VonixMap } from "@/components/map/VonixMap";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { api } from "@/services/api";
import { useAppTheme } from "@/services/theme";

type AdminCoordinate = number | string | null;
type AdminDriver = {
  id: string;
  vehicleType: string | null;
  serviceTier: string | null;
  latitude: AdminCoordinate;
  longitude: AdminCoordinate;
  cashDebtAmd: number;
  isVerified: boolean;
  dispatchBlockedUntil: string | null;
  user: { firstName: string; lastName: string };
};
type AdminOrder = {
  id: string;
  type: string;
  serviceTier: string | null;
  status: string;
  isOnHold: boolean;
  paymentMethod: string;
  fareAmd: number;
  pickupLabel: string;
  pickupLatitude: AdminCoordinate;
  pickupLongitude: AdminCoordinate;
  dropoffLabel: string;
  dropoffLatitude: AdminCoordinate;
  dropoffLongitude: AdminCoordinate;
  createdAt: string;
  driver: {
    id: string;
    latitude: AdminCoordinate;
    longitude: AdminCoordinate;
    vehicleType: string | null;
    user: { firstName: string; lastName: string };
  } | null;
  customer: { id: string; firstName: string; lastName: string };
  merchant: { id: string; businessName: string; acceptsOrders: boolean } | null;
};
type AdminOverview = {
  orders: AdminOrder[];
  drivers: AdminDriver[];
  merchants: {
    id: string;
    businessName: string;
    category: string;
    branches: {
      id: string;
      latitude: AdminCoordinate;
      longitude: AdminCoordinate;
      address: string;
    }[];
  }[];
  generatedAt: string;
};
type SupportTicket = {
  id: string;
  subject: string;
  message: string;
  status: "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";
  customer: { firstName: string; lastName: string };
  order: { id: string; status: string; type: string } | null;
};

const REFRESH_INTERVAL_MS = 15_000;
const numberValue = (value: AdminCoordinate) =>
  value === null ? null : Number(value);
const formatAmd = (value: number) =>
  `${new Intl.NumberFormat("hy-AM", { maximumFractionDigits: 0 }).format(value)} ֏`;
const displayName = (firstName: string, lastName: string) =>
  `${firstName} ${lastName}`;

export default function AdminDispatchScreen() {
  const { darkMode } = useAppTheme();
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState("");
  const [selectedDriverId, setSelectedDriverId] = useState("");
  const [reason, setReason] = useState("");
  const [settlementAmount, setSettlementAmount] = useState("");
  const [settlementReference, setSettlementReference] = useState("");
  const [verificationNote, setVerificationNote] = useState("");
  const [unblockReason, setUnblockReason] = useState("");
  const [resolutionNote, setResolutionNote] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [compensationCoins, setCompensationCoins] = useState("");
  const [compensationReason, setCompensationReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<{
    title: string;
    description: string;
    confirmLabel?: string;
    onConfirm?: () => void;
  } | null>(null);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (inFlight.current) {
      setRefreshing(false);
      return;
    }
    inFlight.current = true;
    try {
      const [nextOverview, ticketResult] = await Promise.all([
        api.get<AdminOverview>("/dispatch/admin/overview"),
        api.get<{ tickets: SupportTicket[] }>("/dispatch/admin/tickets"),
      ]);
      setOverview(nextOverview);
      setTickets(ticketResult.tickets);
      setError("");
    } catch {
      setError("Could not load the dispatch center.");
    } finally {
      inFlight.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
    const timer = setInterval(() => void load(), REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const runAction = async (
    key: string,
    action: () => Promise<unknown>,
    successMessage: string,
  ) => {
    setBusy(key);
    setError("");
    try {
      await action();
      setDialog({ title: "Dispatch center", description: successMessage });
      await load();
    } catch {
      setError("The dispatch action could not be completed.");
    } finally {
      setBusy("");
    }
  };

  const reassignOrder = () => {
    if (!selectedOrderId || !selectedDriverId || reason.trim().length < 5) {
      setError("Select an order and driver, then enter a reason of at least five characters.");
      return;
    }
    void runAction(
      "reassign",
      () =>
        api.post("/dispatch/admin/orders/reassign", {
          orderId: selectedOrderId,
          driverProfileId: selectedDriverId,
          reason: reason.trim(),
        }),
      "The order was reassigned and the new courier was notified.",
    );
  };

  const recordCashSettlement = (driver: AdminDriver) => {
    const amountAmd = Number(settlementAmount);
    if (
      !Number.isSafeInteger(amountAmd) ||
      amountAmd <= 0 ||
      settlementReference.trim().length < 6 ||
      verificationNote.trim().length < 5
    ) {
      setError("Enter a valid amount, verified receipt reference, and verification note.");
      return;
    }
    setDialog({
      title: "Confirm verified payment",
      description: `Record ${formatAmd(amountAmd)} as manually verified for ${displayName(driver.user.firstName, driver.user.lastName)}?`,
      confirmLabel: "Record settlement",
      onConfirm: () => {
        setDialog(null);
        void runAction(
          `settlement:${driver.id}`,
          () =>
            api.post(
              `/dispatch/admin/drivers/${encodeURIComponent(driver.id)}/cash-settlements`,
              {
                amountAmd,
                verifiedReceiptReference: settlementReference.trim(),
                verificationNote: verificationNote.trim(),
              },
            ),
          "The verified settlement was recorded.",
        );
      },
    });
  };

  const creditCompensation = () => {
    const amountCoins = Number(compensationCoins);
    if (
      !customerId.trim() ||
      !Number.isSafeInteger(amountCoins) ||
      amountCoins <= 0 ||
      compensationReason.trim().length < 5
    ) {
      setError("Enter a customer ID, a positive coin amount, and a reason.");
      return;
    }
    void runAction(
      "compensation",
      () =>
        api.post("/dispatch/admin/customers/compensation", {
          customerId: customerId.trim(),
          amountCoins,
          reason: compensationReason.trim(),
        }),
      "The Vonix Coin compensation was credited.",
    );
  };

  const updateTicket = (ticketId: string, status: SupportTicket["status"]) => {
    if (status === "RESOLVED" && resolutionNote.trim().length < 5) {
      setError("Enter a resolution note of at least five characters before resolving.");
      return;
    }
    void runAction(
      `ticket:${ticketId}`,
      () =>
        api.patch(`/dispatch/admin/tickets/${encodeURIComponent(ticketId)}`, {
          status,
          ...(status === "RESOLVED" ? { resolution: resolutionNote.trim() } : {}),
        }),
      `Support ticket marked ${status.toLowerCase().replace("_", " ")}.`,
    );
  };

  const unblockDriver = (driver: AdminDriver) => {
    if (unblockReason.trim().length < 5) {
      setError("Enter a reason of at least five characters before unblocking a driver.");
      return;
    }
    void runAction(
      `unblock:${driver.id}`,
      () =>
        api.post(
          `/dispatch/admin/drivers/${encodeURIComponent(driver.id)}/unblock`,
          { reason: unblockReason.trim() },
        ),
      "The suspension override was recorded. Cash debt restrictions still apply.",
    );
  };

  const point = (latitude: AdminCoordinate, longitude: AdminCoordinate) => {
    const lat = numberValue(latitude);
    const lng = numberValue(longitude);
    return lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng)
      ? { lat, lng }
      : null;
  };
  const background = darkMode ? "#0A0A0A" : "#F7F9FC";
  const card = darkMode ? "#121212" : Theme.brand.white;
  const foreground = darkMode ? Theme.brand.white : Theme.brand.ink;
  const muted = darkMode ? "#A1A1AA" : "#64748B";

  if (loading) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: background }]}>
        <ActivityIndicator color={colors.blue} size="large" />
        <Text style={[styles.loadingText, { color: muted }]}>Loading dispatch center…</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: background }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.blue}
            onRefresh={() => {
              setRefreshing(true);
              void load();
            }}
          />
        }
      >
        <View style={styles.header}>
          <View>
            <Text style={[styles.title, { color: foreground }]}>Dispatch center</Text>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Open partner verification queue"
              onPress={() => router.push("/admin-verification")}
              style={[styles.refreshButton, { backgroundColor: card }]}
            >
              <Ionicons name="shield-checkmark" size={20} color={colors.blue} />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Refresh dispatch data"
              onPress={() => {
                setRefreshing(true);
                void load();
              }}
              style={[styles.refreshButton, { backgroundColor: card }]}
            >
              <Ionicons name="refresh" size={20} color={colors.blue} />
            </TouchableOpacity>
          </View>
        </View>
        {error ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
        {!overview ? (
          <View style={[styles.card, { backgroundColor: card }]}>
            <Text style={[styles.body, { color: foreground }]}>
              Administrator data is unavailable. Sign in with an administrator account and retry.
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.metrics}>
              <MetricCard label="Active orders" value={overview.orders.length} card={card} foreground={foreground} muted={muted} colors={colors} />
              <MetricCard label="Online drivers" value={overview.drivers.length} card={card} foreground={foreground} muted={muted} colors={colors} />
              <MetricCard label="Open tickets" value={tickets.filter((ticket) => ticket.status === "OPEN").length} card={card} foreground={foreground} muted={muted} colors={colors} />
            </View>

            <View style={[styles.mapCard, { backgroundColor: card }]}>
              <View style={styles.sectionHeading}>
                <Text style={[styles.sectionTitle, { color: foreground }]}>Yerevan live fleet</Text>
                <Text style={[styles.muted, { color: muted }]}>Refreshes every 15 seconds</Text>
              </View>
              <View style={styles.map}>
                <VonixMap darkMode={darkMode} initialCenter={{ lat: 40.1792, lng: 44.5151 }} initialZoom={12.5} style={StyleSheet.absoluteFill}>
                  {overview.drivers.map((driver) => {
                    const coordinate = point(driver.latitude, driver.longitude);
                    return coordinate ? (
                      <Marker key={`driver-${driver.id}`} id={`driver-${driver.id}`} lngLat={[coordinate.lng, coordinate.lat]} anchor="center">
                        <View style={[styles.driverMarker, darkMode && styles.darkMarkerOutline]}>
                          <Ionicons name={driver.vehicleType === "CAR" ? "car" : driver.vehicleType === "VAN" || driver.vehicleType === "TRUCK" ? "cube" : "bicycle"} size={14} color={Theme.brand.white} />
                        </View>
                      </Marker>
                    ) : null;
                  })}
                  {overview.orders.map((order) => {
                    const coordinate = order.driver
                      ? point(order.driver.latitude, order.driver.longitude)
                      : point(order.pickupLatitude, order.pickupLongitude);
                    return coordinate ? (
                      <Marker key={`order-${order.id}`} id={`order-${order.id}`} lngLat={[coordinate.lng, coordinate.lat]} anchor="center">
                        <View style={[styles.orderMarker, darkMode && styles.darkMarkerOutline]}>
                          <Ionicons name="navigate" size={12} color={Theme.brand.white} />
                        </View>
                      </Marker>
                    ) : null;
                  })}
                  {overview.merchants.flatMap((merchant) =>
                    merchant.branches.map((branch) => {
                      const coordinate = point(branch.latitude, branch.longitude);
                      return coordinate ? (
                        <Marker key={`merchant-${branch.id}`} id={`merchant-${branch.id}`} lngLat={[coordinate.lng, coordinate.lat]} anchor="center">
                          <View style={[styles.merchantMarker, darkMode && styles.darkMarkerOutline]}>
                            <Ionicons name="storefront" size={12} color={Theme.brand.ink} />
                          </View>
                        </Marker>
                      ) : null;
                    }),
                  )}
                </VonixMap>
              </View>
              <Text style={[styles.mapLegend, { color: muted }]}>Blue: drivers · Red: active orders · Gold: open merchants</Text>
            </View>

            <View style={[styles.card, { backgroundColor: card }]}>
              <Text style={[styles.sectionTitle, { color: foreground }]}>Force reassign</Text>
              <Text style={[styles.muted, { color: muted }]}>Select an active order and an eligible online driver.</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {overview.orders.map((order) => (
                  <SelectChip
                    key={order.id}
                    colors={colors}
                    selected={selectedOrderId === order.id}
                    label={`${order.type.replaceAll("_", " ")} · ${order.id.slice(-6)}`}
                    onPress={() => setSelectedOrderId(order.id)}
                  />
                ))}
                {overview.orders.length === 0 ? <Text style={[styles.muted, { color: muted }]}>No active orders.</Text> : null}
              </ScrollView>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {overview.drivers.map((driver) => (
                  <SelectChip
                    key={driver.id}
                    colors={colors}
                    selected={selectedDriverId === driver.id}
                    label={`${driver.user.firstName} · ${driver.vehicleType ?? "vehicle"}`}
                    onPress={() => setSelectedDriverId(driver.id)}
                  />
                ))}
              </ScrollView>
              <TextInput
                accessibilityLabel="Reassignment reason"
                placeholder="Reason for reassignment"
                placeholderTextColor={muted}
                value={reason}
                onChangeText={setReason}
                style={[styles.input, { color: foreground, borderColor: colors.border }]}
              />
              <ActionButton
                colors={colors}
                label={busy === "reassign" ? "Reassigning…" : "Reassign order"}
                disabled={Boolean(busy)}
                onPress={reassignOrder}
              />
            </View>

            <View style={[styles.card, { backgroundColor: card }]}>
              <Text style={[styles.sectionTitle, { color: foreground }]}>Online drivers & cash debt</Text>
              {overview.drivers.map((driver) => (
                <View key={driver.id} style={[styles.driverRow, { borderColor: colors.border }]}>
                  <View style={styles.driverInfo}>
                    <Text style={[styles.bodyStrong, { color: foreground }]}>{displayName(driver.user.firstName, driver.user.lastName)}</Text>
                    <Text style={[styles.muted, { color: muted }]}>{driver.vehicleType ?? "Vehicle pending"} · debt {formatAmd(driver.cashDebtAmd)}{driver.dispatchBlockedUntil ? " · suspension override available" : ""}</Text>
                  </View>
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={Boolean(busy)}
                    onPress={() => recordCashSettlement(driver)}
                    style={styles.smallAction}
                  >
                    <Text style={styles.smallActionText}>Verify payment</Text>
                  </TouchableOpacity>
                  {driver.dispatchBlockedUntil ? (
                    <TouchableOpacity
                      accessibilityRole="button"
                      disabled={Boolean(busy)}
                      onPress={() => unblockDriver(driver)}
                      style={styles.smallAction}
                    >
                      <Text style={styles.smallActionText}>Unblock</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              ))}
              {overview.drivers.some((driver) => driver.dispatchBlockedUntil !== null) ? (
                <TextInput
                  accessibilityLabel="Driver unblock reason"
                  placeholder="Reason for removing a dispatch suspension"
                  placeholderTextColor={muted}
                  value={unblockReason}
                  onChangeText={setUnblockReason}
                  style={[styles.input, { color: foreground, borderColor: colors.border }]}
                />
              ) : null}
              <View style={styles.formGroup}>
                <TextInput
                  accessibilityLabel="Verified cash settlement amount"
                  keyboardType="number-pad"
                  placeholder="Verified settlement amount (AMD)"
                  placeholderTextColor={muted}
                  value={settlementAmount}
                  onChangeText={setSettlementAmount}
                  style={[styles.input, { color: foreground, borderColor: colors.border }]}
                />
                <TextInput
                  accessibilityLabel="Verified receipt reference"
                  placeholder="Verified receipt reference"
                  placeholderTextColor={muted}
                  value={settlementReference}
                  onChangeText={setSettlementReference}
                  style={[styles.input, { color: foreground, borderColor: colors.border }]}
                />
                <TextInput
                  accessibilityLabel="Settlement verification note"
                  placeholder="How was the receipt verified?"
                  placeholderTextColor={muted}
                  value={verificationNote}
                  onChangeText={setVerificationNote}
                  style={[styles.input, { color: foreground, borderColor: colors.border }]}
                />
              </View>
            </View>

            <View style={[styles.card, { backgroundColor: card }]}>
              <Text style={[styles.sectionTitle, { color: foreground }]}>Customer compensation</Text>
              <TextInput accessibilityLabel="Customer ID" placeholder="Customer ID" placeholderTextColor={muted} value={customerId} onChangeText={setCustomerId} style={[styles.input, { color: foreground, borderColor: colors.border }]} />
              <TextInput accessibilityLabel="Compensation coins" keyboardType="number-pad" placeholder="Vonix Coins" placeholderTextColor={muted} value={compensationCoins} onChangeText={setCompensationCoins} style={[styles.input, { color: foreground, borderColor: colors.border }]} />
              <TextInput accessibilityLabel="Compensation reason" placeholder="Compensation reason" placeholderTextColor={muted} value={compensationReason} onChangeText={setCompensationReason} style={[styles.input, { color: foreground, borderColor: colors.border }]} />
              <ActionButton colors={colors} label={busy === "compensation" ? "Crediting…" : "Credit Vonix Coins"} disabled={Boolean(busy)} onPress={creditCompensation} />
            </View>

            <View style={[styles.card, { backgroundColor: card }]}>
              <Text style={[styles.sectionTitle, { color: foreground }]}>Support & disputes</Text>
              {tickets.map((ticket) => (
                <View key={ticket.id} style={[styles.ticket, { borderColor: colors.border }]}>
                  <Text style={[styles.bodyStrong, { color: foreground }]}>{ticket.subject}</Text>
                  <Text style={[styles.muted, { color: muted }]}>{displayName(ticket.customer.firstName, ticket.customer.lastName)} · {ticket.status.replaceAll("_", " ")}</Text>
                  <Text style={[styles.body, { color: foreground }]} numberOfLines={3}>{ticket.message}</Text>
                  {ticket.order ? <Text style={[styles.muted, { color: muted }]}>Order {ticket.order.id} · {ticket.order.status}</Text> : null}
                  <TextInput
                    accessibilityLabel={`Resolution note for ${ticket.subject}`}
                    placeholder="Resolution note (required to resolve)"
                    placeholderTextColor={muted}
                    value={resolutionNote}
                    onChangeText={setResolutionNote}
                    style={[styles.input, { color: foreground, borderColor: colors.border }]}
                  />
                  <View style={styles.ticketActions}>
                    <TouchableOpacity accessibilityRole="button" onPress={() => updateTicket(ticket.id, "IN_PROGRESS")}><Text style={styles.linkText}>In progress</Text></TouchableOpacity>
                    <TouchableOpacity accessibilityRole="button" onPress={() => updateTicket(ticket.id, "RESOLVED")}><Text style={styles.linkText}>Resolve</Text></TouchableOpacity>
                  </View>
                </View>
              ))}
              {tickets.length === 0 ? <Text style={[styles.muted, { color: muted }]}>No support tickets.</Text> : null}
            </View>
            <Text style={[styles.lastUpdated, { color: muted }]}>
              Last updated {new Date(overview.generatedAt).toLocaleTimeString()}
            </Text>
          </>
        )}
      </ScrollView>
      <Dialog
        visible={dialog !== null}
        title={dialog?.title ?? ""}
        description={dialog?.description}
        onClose={() => setDialog(null)}
      >
        <View style={{ flexDirection: "row", gap: Theme.spacing.sm, marginTop: Theme.spacing.md }}>
          {dialog?.onConfirm ? (
            <>
              <SecondaryButton label="Keep pending" onPress={() => setDialog(null)} style={{ flex: 1 }} />
              <PrimaryButton label={dialog.confirmLabel ?? "Confirm"} onPress={dialog.onConfirm} style={{ flex: 1 }} />
            </>
          ) : (
            <PrimaryButton label="Okay" onPress={() => setDialog(null)} />
          )}
        </View>
      </Dialog>
    </SafeAreaView>
  );
}

function MetricCard({
  label,
  value,
  card,
  foreground,
  muted,
  colors,
}: {
  label: string;
  value: number;
  card: string;
  foreground: string;
  muted: string;
  colors: ThemePalette;
}) {
  const styles = createStyles(colors);
  return (
    <View style={[styles.metricCard, { backgroundColor: card }]}>
      <Text style={[styles.metricValue, { color: foreground }]}>{value}</Text>
      <Text style={[styles.metricLabel, { color: muted }]}>{label}</Text>
    </View>
  );
}

function SelectChip({
  label,
  selected,
  onPress,
  colors,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  colors: ThemePalette;
}) {
  const styles = createStyles(colors);
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.selectedChip]}
    >
      <Text style={[styles.chipText, selected && styles.selectedChipText]}>{label}</Text>
    </TouchableOpacity>
  );
}

function ActionButton({
  label,
  disabled,
  onPress,
  colors,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
  colors: ThemePalette;
}) {
  const styles = createStyles(colors);
  return (
    <TouchableOpacity
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.actionButton, disabled && styles.disabledButton]}
    >
      <Text style={styles.actionButtonText}>{label}</Text>
    </TouchableOpacity>
  );
}

const createStyles = (colors: ThemePalette) => StyleSheet.create({
  safeArea: { flex: 1 },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: Theme.spacing.md,
  },
  loadingText: { fontSize: Theme.typography.bodySmall.fontSize },
  content: {
    padding: Theme.spacing.screen,
    paddingBottom: Theme.spacing.xxl,
    gap: Theme.spacing.md,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerActions: { flexDirection: "row", gap: Theme.spacing.xs },
  eyebrow: {
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
    letterSpacing: 1,
  },
  title: {
    fontSize: Theme.typography.heading.fontSize,
    lineHeight: Theme.typography.heading.lineHeight,
    fontWeight: "700",
    marginTop: Theme.spacing.xs,
  },
  refreshButton: {
    width: Theme.touchTarget,
    height: Theme.touchTarget,
    borderRadius: Theme.radii.button,
    alignItems: "center",
    justifyContent: "center",
  },
  metrics: { flexDirection: "row", gap: Theme.spacing.sm },
  metricCard: {
    flex: 1,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.card,
  },
  metricValue: {
    fontSize: Theme.typography.section.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  metricLabel: {
    fontSize: Theme.typography.metadata.fontSize,
    marginTop: Theme.spacing.xs,
  },
  card: {
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    gap: Theme.spacing.md,
  },
  mapCard: {
    overflow: "hidden",
    borderRadius: Theme.radii.sheet,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: Theme.spacing.md,
    gap: Theme.spacing.sm,
    ...Theme.card,
  },
  sectionHeading: { gap: Theme.spacing.xs },
  sectionTitle: {
    fontSize: Theme.typography.title.fontSize,
    lineHeight: Theme.typography.title.lineHeight,
    fontWeight: "600",
  },
  muted: {
    fontSize: Theme.typography.metadata.fontSize,
    lineHeight: Theme.typography.bodySmall.lineHeight,
  },
  map: {
    height: 300,
    overflow: "hidden",
    borderRadius: Theme.radii.inner,
  },
  driverMarker: {
    width: 26,
    height: 26,
    borderRadius: Theme.radii.pill,
    backgroundColor: Theme.brand.blue,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: Theme.brand.white,
  },
  orderMarker: {
    width: 22,
    height: 22,
    borderRadius: Theme.radii.pill,
    backgroundColor: "#B42336",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: Theme.brand.white,
  },
  merchantMarker: {
    width: 20,
    height: 20,
    borderRadius: Theme.radii.pill,
    backgroundColor: Theme.brand.blue,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: Theme.brand.white,
  },
  darkMarkerOutline: { borderColor: "#FFFFFF" },
  mapLegend: { fontSize: Theme.typography.metadata.fontSize },
  chipRow: { gap: Theme.spacing.xs, paddingVertical: Theme.spacing.xs },
  chip: {
    minHeight: Theme.touchTarget,
    paddingHorizontal: Theme.spacing.md,
    paddingVertical: Theme.spacing.sm,
    borderRadius: Theme.radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  selectedChip: { backgroundColor: Theme.brand.blue, borderColor: Theme.brand.blue },
  chipText: {
    color: colors.text,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
  },
  selectedChipText: { color: Theme.brand.white },
  input: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: Theme.radii.input,
    paddingHorizontal: Theme.spacing.md,
    paddingVertical: Theme.spacing.sm,
    fontSize: Theme.typography.bodySmall.fontSize,
  },
  actionButton: {
    minHeight: 52,
    backgroundColor: Theme.brand.blue,
    borderRadius: Theme.radii.button,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Theme.spacing.md,
  },
  disabledButton: { opacity: 0.6 },
  actionButtonText: {
    color: Theme.brand.white,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
  },
  driverRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Theme.spacing.md,
  },
  driverInfo: { flex: 1, gap: Theme.spacing.xxs },
  body: {
    fontSize: Theme.typography.bodySmall.fontSize,
    lineHeight: Theme.typography.bodySmall.lineHeight,
  },
  bodyStrong: {
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
  },
  smallAction: {
    minHeight: Theme.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: Theme.spacing.sm,
    paddingHorizontal: Theme.spacing.md,
    backgroundColor: colors.blueSoft,
    borderRadius: Theme.radii.input,
  },
  smallActionText: {
    color: colors.blue,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
  },
  formGroup: { gap: Theme.spacing.xs },
  ticket: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Theme.spacing.md,
    gap: Theme.spacing.xs,
  },
  ticketActions: { flexDirection: "row", gap: Theme.spacing.lg },
  linkText: {
    color: Theme.brand.blue,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
  },
  errorBanner: {
    backgroundColor: colors.dangerSoft,
    borderRadius: Theme.radii.input,
    padding: Theme.spacing.md,
  },
  errorText: {
    color: colors.danger,
    fontSize: Theme.typography.bodySmall.fontSize,
    lineHeight: Theme.typography.bodySmall.lineHeight,
  },
  lastUpdated: {
    textAlign: "center",
    fontSize: Theme.typography.metadata.fontSize,
  },
});
