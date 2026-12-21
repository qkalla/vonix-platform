import { Linking } from "react-native";
import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, TouchableOpacity, View } from "react-native";
import { useSelector } from "react-redux";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { servicesMatch } from "@/services/serviceNormalization";
import { selectBooking, selectBookingService } from "@/store/vonixSlices";
import type { Driver, RequestStatus, RootState } from "@/type";

const requestProgression: readonly RequestStatus[] = [
  "matching",
  "driver_assigned",
  "en_route",
  "in_progress",
  "completed",
];

function statusTimelineIndex(status: RequestStatus | null): number {
  if (!status) return 0;
  const index = requestProgression.indexOf(status);
  return index < 0 ? 0 : index;
}

export function DriverStatusCard({
  driver,
  rematching = false,
  originLabel,
  destinationLabel,
  onCancel,
  service,
}: {
  driver: Driver | null;
  rematching?: boolean;
  originLabel?: string | null;
  destinationLabel?: string | null;
  onCancel?: () => void;
  /** Requested service of the screen ("taxi" | "cargo" | "moped"). The card is
   *  only rendered when the active order's service matches, preventing
   *  cross-service leaks (e.g. a cargo driver card never renders on Ride). */
  service?: string;
}) {
  const { t } = useLanguage();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const booking = useSelector(selectBooking);
  const bookingService = useSelector(selectBookingService);

  // Strict cross-service isolation: only render if the active order's service
  // matches the requested service. Return null to prevent cargo/moped/food
  // orders from leaking into the Ride screen (and vice versa).
  if (!booking.requestId || !servicesMatch(service, bookingService)) {
    return null;
  }

  const matching = driver === null;
  const searchStartedAtRef = useRef<number | null>(null);
  const [searchSeconds, setSearchSeconds] = useState(0);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsHeight = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (detailsOpen) {
      Animated.timing(detailsHeight, {
        toValue: 1,
        duration: 250,
        useNativeDriver: false,
      }).start();
    } else {
      Animated.timing(detailsHeight, {
        toValue: 0,
        duration: 250,
        useNativeDriver: false,
      }).start();
    }
  }, [detailsOpen, detailsHeight]);
  const progressAnim = useRef(new Animated.Value(0)).current;

  const progress = statusTimelineIndex(booking.requestStatus);

  useEffect(() => {
    if (!matching) return;
    if (searchStartedAtRef.current === null) {
      searchStartedAtRef.current = Date.now();
    }
    const interval = setInterval(() => {
      const start = searchStartedAtRef.current ?? Date.now();
      setSearchSeconds(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    }, 1000);
    return () => clearInterval(interval);
  }, [matching]);

  useEffect(() => {
    if (!matching) return;
    Animated.timing(progressAnim, {
      toValue: 1,
      duration: RIDE_SEARCH_TIMEOUT_MS,
      useNativeDriver: false,
    }).start();
    return () => {
      progressAnim.stopAnimation();
      progressAnim.setValue(0);
    };
  }, [matching, progressAnim]);

  const mm = String(Math.floor(searchSeconds / 60)).padStart(2, "0");
  const ss = String(searchSeconds % 60).padStart(2, "0");
  const timerText = `${mm}:${ss}`;

  const driverName = driver?.name ?? "?";
  const driverInitial = driverName.charAt(0).toUpperCase();

  const routeSummary =
    originLabel && destinationLabel
      ? `${originLabel} → ${destinationLabel}`
      : (originLabel ?? destinationLabel ?? null);

  const lockedFare = booking.lockedFareAmd != null
    ? booking.lockedFareAmd.toLocaleString("hy-AM", {
        maximumFractionDigits: 0,
      }) + " ֏"
    : null;

  // Driver assigned state
  if (driver) {
    return (
      <View style={styles.card}>
        <View style={styles.driverHeader}>
          <View style={styles.driverAvatar}>
            <Text style={styles.driverInitial}>{driverInitial}</Text>
          </View>
          <View style={styles.driverInfo}>
            <Text style={styles.driverName}>{driver.name}</Text>
            <View style={styles.driverMeta}>
              <Text style={styles.driverMetaText}>
                {driver.rating != null
                  ? `${driver.rating.toFixed(1)} · ${driver.vehicle}`
                  : driver.vehicle}
              </Text>
              <View style={styles.plateBadge}>
                <Text style={styles.plateBadgeText}>
                  {driver.plateNumber ?? driver.vehicleRegistration ?? "—"}
                </Text>
              </View>
            </View>
          </View>
          <View style={styles.driverActions}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t("booking.callDriver")}
              onPress={() => {
                const phone = driver.phone ?? driver.vehicleRegistration;
                if (phone) void Linking.openURL(`tel:${phone}`);
              }}
              style={styles.contactPill}
              hitSlop={8}
            >
              <Ionicons name="call-outline" size={18} color={tokens.colors.text} />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t("booking.chat")}
              onPress={() => {
                const phone = driver.phone ?? driver.vehicleRegistration;
                if (phone) {
                  void Linking.openURL(
                    `https://wa.me/${phone}?text=${encodeURIComponent(t("booking.chatMessage"))}`,
                  );
                }
              }}
              style={styles.contactPill}
              hitSlop={8}
            >
              <Ionicons name="chatbubble-outline" size={18} color={tokens.colors.text} />
            </TouchableOpacity>
            {onCancel && (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t("booking.cancel")}
                onPress={onCancel}
                style={[styles.contactPill, styles.cancelButton]}
                hitSlop={8}
              >
                <Ionicons name="close-circle-outline" size={18} color={tokens.colors.danger} />
              </TouchableOpacity>
            )}
          </View>
        </View>
        <View style={styles.simpleTimeline}>
          {requestProgression.map((status, index) => {
            const isCurrent = index === progress;
            const isCompleted = index < progress;
            return (
              <View key={status} style={styles.timelineItem}>
                <View
                  style={[
                    styles.timelineDot,
                    {
                      backgroundColor: isCurrent
                        ? tokens.colors.success
                        : isCompleted
                          ? tokens.colors.success
                          : tokens.colors.border,
                    },
                  ]}
                />
                <Text
                  style={[
                    styles.timelineLabel,
                    {
                      color: isCurrent || isCompleted
                        ? tokens.colors.text
                        : tokens.colors.muted,
                      fontWeight: isCurrent || isCompleted ? "600" : "400",
                    },
                  ]}
                >
                  {statusTimelineLabel(status, t)}
                </Text>
                {index < requestProgression.length - 1 && (
                  <View style={styles.timelineLine} />
                )}
              </View>
            );
          })}
        </View>
      </View>
    );
  }

  // Searching state - Yandex-Go monochrome layout
  return (
    <View style={styles.card}>
      {/* Row 1: Title + Timer */}
      <View style={styles.searchRow}>
        <View style={styles.searchLeft}>
          <Text style={styles.searchTitle} numberOfLines={2}>
            {rematching ? t("booking.searchingAgain") : t("booking.searchingTitle")}
          </Text>
          <Text style={styles.searchSubtitle} numberOfLines={2}>
            {t("booking.searchingSubtitle")}
          </Text>
        </View>
        <View style={styles.timerPill}>
          <Text style={styles.timerText} tabular>{timerText}</Text>
        </View>
      </View>

      {/* Row 2: Progress bar */}
      <View style={styles.progressTrack}>
        <Animated.View
          style={[
            styles.progressFill,
            {
              width: progressAnim.interpolate({
                inputRange: [0, 1],
                outputRange: ["0%", "100%"],
              }),
            },
          ]}
        />
      </View>

      {/* Row 3: Route & locked fare */}
      <View style={styles.routeFareRow}>
        <Text style={styles.routeText} numberOfLines={1}>
          {routeSummary}
        </Text>
        <Text style={styles.fareText} tabular>
          {lockedFare ?? t("booking.searchingFare")}
        </Text>
      </View>

      {/* Row 4: Cancel + Details buttons */}
      <View style={styles.actionRow}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("booking.cancel")}
          onPress={onCancel}
          style={styles.actionButton}
          hitSlop={8}
        >
          <Ionicons name="close-circle-outline" size={18} color={tokens.colors.danger} />
          <Text style={styles.actionButtonText}>{t("booking.cancel")}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("booking.details")}
          onPress={() => setDetailsOpen((v) => !v)}
          style={styles.actionButton}
          hitSlop={8}
        >
          <Ionicons name="grid-outline" size={18} color={tokens.colors.text} />
          <Text style={styles.actionButtonText}>{t("booking.details")}</Text>
        </TouchableOpacity>
      </View>

      <Animated.View
        style={[
          styles.detailsPanelContainer,
          {
            opacity: detailsHeight,
            maxHeight: detailsHeight.interpolate({
              inputRange: [0, 1],
              outputRange: [0, 200],
            }),
          },
        ]}
      >
        {detailsOpen && (
          <View style={styles.detailsPanel}>
            <Text style={styles.detailsTitle}>{t("booking.details")}</Text>
            {originLabel && (
              <View style={styles.detailsRoute}>
                <Text style={styles.detailsTitle}>{t("booking.pickup")}</Text>
                <Text style={styles.detailsValue}>{originLabel}</Text>
              </View>
            )}
            {destinationLabel && (
              <View style={styles.detailsRoute}>
                <Text style={styles.detailsTitle}>{t("booking.dropoff")}</Text>
                <Text style={styles.detailsValue}>{destinationLabel}</Text>
              </View>
            )}
            {lockedFare && (
              <View style={styles.detailsRoute}>
                <Text style={styles.detailsTitle}>{t("booking.lockedFare")}</Text>
                <Text style={styles.detailsValue}>{lockedFare}</Text>
              </View>
            )}
          </View>
        )}
      </Animated.View>
    </View>
  );
}

function statusTimelineLabel(
  status: RequestStatus,
  t: (key: string) => string,
): string {
  switch (status) {
    case "matching":
      return t("tracking.findingCourier");
    case "driver_assigned":
      return t("tracking.findingCourier");
    case "en_route":
      return t("tracking.step.inTransit");
    case "in_progress":
      return t("tracking.step.inTransit");
    case "completed":
      return t("tracking.step.delivered");
    default:
      return t("tracking.findingCourier");
  }
}

const RIDE_SEARCH_TIMEOUT_MS = 8 * 60 * 1000;

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  card: {
    backgroundColor: tokens.colors.surface,
    borderRadius: 20,
    padding: 16,
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  driverHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  driverAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: tokens.colors.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  driverInitial: {
    color: tokens.colors.text,
    fontSize: 18,
    fontWeight: "700",
  },
  driverInfo: {
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  driverName: {
    color: tokens.colors.text,
    fontSize: 16,
    fontWeight: "600",
  },
  driverMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  driverMetaText: {
    color: tokens.colors.muted,
    fontSize: 13,
  },
  driverActions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 4,
  },
  contactPill: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  cancelButton: {
    borderColor: tokens.colors.danger,
    backgroundColor: tokens.colors.dangerSoft,
  },
  // Searching state styles
  searchRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  searchLeft: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  searchTitle: {
    color: tokens.colors.text,
    fontSize: 18,
    fontWeight: "700",
    lineHeight: 24,
  },
  searchSubtitle: {
    color: tokens.colors.muted,
    fontSize: 13,
    lineHeight: 18,
  },
  timerPill: {
    flexShrink: 0,
    backgroundColor: tokens.colors.monochrome,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  timerText: {
    color: tokens.colors.onMonochrome,
    fontSize: 13,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: tokens.colors.surfaceMuted,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    backgroundColor: tokens.colors.monochrome,
  },
  routeFareRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  routeText: {
    flex: 1,
    minWidth: 0,
    color: tokens.colors.muted,
    fontSize: 13,
    lineHeight: 18,
  },
  fareText: {
    flexShrink: 0,
    color: tokens.colors.text,
    fontSize: 15,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  actionRow: {
    flexDirection: "row",
    gap: 10,
  },
  actionButton: {
    flex: 1,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surfaceMuted,
  },
  actionButtonText: {
    color: tokens.colors.text,
    fontSize: 15,
    fontWeight: "600",
  },
  cancelButtonText: {
    color: tokens.colors.danger,
  },
  detailsToggle: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.xxs },
  detailsToggleText: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  detailsPanelContainer: {
    overflow: "hidden",
  },
  detailsPanel: {
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.xs,
    gap: tokens.spacing.xs,
  },
  detailsTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "700",
  },
  detailsRoute: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    marginVertical: tokens.spacing.xxs,
  },
  // Simple timeline styles
  simpleTimeline: {
    flexDirection: "column",
    gap: 8,
    marginTop: 8,
  },
  timelineItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  timelineLabel: {
    color: tokens.colors.text,
    fontSize: 13,
    lineHeight: 18,
    flex: 1,
    minWidth: 0,
  },
  timelineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 2,
    flexShrink: 0,
  },
  timelineLine: {
    position: "absolute",
    left: 3,
    top: 12,
    bottom: -4,
    width: 1,
    borderLeftWidth: 1,
    borderStyle: "dashed",
    borderColor: tokens.colors.border,
  },
  detailsValue: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    textAlign: "right",
    flex: 1,
    marginLeft: 12,
  },
  plateBadge: {
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  plateBadgeText: {
    color: tokens.colors.text,
    fontSize: 11,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
});
