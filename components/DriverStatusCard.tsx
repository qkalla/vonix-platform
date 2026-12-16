import { AppText as Text, ShimmerBar } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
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
}: {
  driver: Driver | null;
  rematching?: boolean;
  originLabel?: string | null;
  destinationLabel?: string | null;
  onCancel?: () => void;
}) {
  const { t } = useLanguage();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [pulse] = useState(() => new Animated.Value(0));
  const matching = driver === null;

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
          <Text style={styles.title}>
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
            <Text numberOfLines={1} style={styles.subtitle}>
              {t("booking.searchingSubtitle")}
            </Text>
          )}
        </View>
        {matching ? (
          <View style={styles.livePill}>
            <View style={styles.liveDot} />
            <Text style={styles.liveText}>{t("activity.live")}</Text>
          </View>
        ) : null}
      </View>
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
  copy: { flex: 1, gap: tokens.spacing.xxs },
  title: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, lineHeight: tokens.typography.body.lineHeight, fontWeight: "600" },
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
});
