import { AppText as Text, ShimmerBar } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, TouchableOpacity, View } from "react-native";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import type { Driver } from "@/type";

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
   *  only rendered when the active order belongs to the same service, preventing
   *  cross-service leaks (e.g. a cargo driver card never renders on Ride). */
  service?: string;
}) {
  const { t } = useLanguage();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [pulse] = useState(() => new Animated.Value(0));
  const matching = driver === null;
  const searchStartedAtRef = useRef<number | null>(null);
  const [searchSeconds, setSearchSeconds] = useState(0);
  const [detailsOpen, setDetailsOpen] = useState(false);

  useEffect(() => {
    if (!matching) {
      pulse.stopAnimation();
      pulse.setValue(1);
      return;
    }
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1400,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
    }, [matching, pulse]);

  useEffect(() => {
    if (matching) {
      if (searchStartedAtRef.current === null) {
        searchStartedAtRef.current = Date.now();
      }
      const interval = setInterval(() => {
        const start = searchStartedAtRef.current ?? Date.now();
        setSearchSeconds(Math.max(0, Math.floor((Date.now() - start) / 1000)));
      }, 1000);
      return () => clearInterval(interval);
    }
    searchStartedAtRef.current = null;
    setSearchSeconds(0);
  }, [matching]);

  const ringStyle = {
    opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.42, 0] }),
    transform: [
      { scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.55] }) },
    ],
  };

  const routeSummary =
    originLabel && destinationLabel
      ? `${originLabel} → ${destinationLabel}`
      : (originLabel ?? destinationLabel ?? null);

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.iconContainer}>
          {matching ? (
            <>
              <Animated.View style={[styles.pulseRing, ringStyle]} />
              <Ionicons name="navigate" size={19} color={tokens.colors.ink} />
            </>
          ) : (
            <Ionicons name="person" size={19} color={tokens.colors.ink} />
          )}
        </View>
        <View style={styles.copy}>
          <Text numberOfLines={2} style={styles.title}>
            {matching
              ? rematching
                ? t("booking.searchingAgain")
                : t("booking.searchingTitle")
              : driver.name}
          </Text>
          {driver ? (
            <Text numberOfLines={1} style={styles.subtitle}>
              {driver.vehicle}
            </Text>
          ) : (
            <Text numberOfLines={2} style={styles.subtitle}>
              {t("booking.searchingSubtitle")}
            </Text>
          )}
        </View>
        {matching ? (
          <>
            <View style={styles.topRow}>
              <View style={styles.livePill}>
                <View style={styles.liveDot} />
                <Text style={styles.liveText}>{t("activity.live")}</Text>
              </View>
              {searchSeconds > 0 && (
                <Text style={styles.timerText}>
                  {Math.floor(searchSeconds / 60)}:{String(searchSeconds % 60).padStart(2, "0")}
                </Text>
              )}
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => setDetailsOpen((v) => !v)}
              style={styles.detailsToggle}
            >
              <Ionicons
                name={detailsOpen ? "chevron-down" : "chevron-up"}
                size={16}
                color={tokens.colors.textMuted}
              />
              <Text style={styles.detailsToggleText}>
                {detailsOpen ? t("nav.close") : t("booking.routePageTitle")}
              </Text>
            </TouchableOpacity>
          </>
        ) : null}
      </View>
      {matching && detailsOpen && routeSummary ? (
        <View style={styles.detailsPanel}>
          <Text style={styles.detailsTitle}>{t("booking.routePageTitle")}</Text>
          <Text style={styles.detailsRoute}>{routeSummary}</Text>
        </View>
      ) : null}
      {matching ? (
        <>
          <ShimmerBar width="100%" height={6} />
          {routeSummary ? (
            <Text numberOfLines={1} style={styles.routeSummary}>
              {routeSummary}
            </Text>
          ) : null}
          {onCancel ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t("booking.cancel")}
              onPress={onCancel}
              style={[
                styles.cancelButton,
                { borderColor: tokens.colors.border },
              ]}
            >
              <Text style={styles.cancelText}>{t("booking.cancel")}</Text>
            </TouchableOpacity>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  card: {
    minHeight: 76,
    flexDirection: "column",
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: tokens.spacing.xs,
  },
  iconContainer: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  pulseRing: {
    position: "absolute",
    width: 26,
    height: 26,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: tokens.colors.ink,
  },
  copy: { flex: 1, minWidth: 0, flexShrink: 1, gap: tokens.spacing.xxs },
  title: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, lineHeight: tokens.typography.body.lineHeight, fontWeight: "600", flexShrink: 1, minWidth: 0 },
  subtitle: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xxs,
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.successSoft,
  },
  liveDot: { width: 8, height: 8, borderRadius: tokens.radii.pill, backgroundColor: tokens.colors.success },
  liveText: { color: tokens.colors.success, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600" },
  routeSummary: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  cancelButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    backgroundColor: tokens.colors.surfaceMuted,
  },
  cancelText: { color: tokens.colors.text, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  timerText: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  detailsToggle: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.xxs },
  detailsToggleText: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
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
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
  },
});
