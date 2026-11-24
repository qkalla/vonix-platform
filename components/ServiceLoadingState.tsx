import { AppText as Text } from "@/components/ui";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import React, { useEffect, useState } from "react";
import {
  Animated,
  StyleSheet,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

type Props = {
  offline?: boolean;
  compact?: boolean;
  onRetry?: () => void;
};

function SkeletonBlock({
  opacity,
  colors,
  style,
}: {
  opacity: Animated.AnimatedInterpolation<number> | Animated.Value;
  colors: ThemePalette;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Animated.View
      style={[
        styles.skeletonBlock,
        { backgroundColor: colors.soft, opacity },
        style,
      ]}
    />
  );
}

export function ServiceLoadingState({
  offline = false,
  compact = false,
  onRetry,
}: Props) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const [opacity] = useState(() => new Animated.Value(0.55));

  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 850,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0.55,
          duration: 850,
          useNativeDriver: true,
        }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [opacity]);

  return (
    <View
      accessibilityLabel={
        offline ? t("connectivity.offline") : t("food.loading")
      }
      accessibilityRole="progressbar"
      style={styles.container}
    >
      {offline ? (
        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.offlineNotice,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          <View style={[styles.offlineDot, { backgroundColor: colors.blue }]} />
          <Text style={[styles.offlineText, { color: colors.text }]}>
            {t("connectivity.offline")}
          </Text>
          {onRetry ? (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={onRetry}
              style={styles.retry}
            >
              <Text style={[styles.retryText, { color: colors.blue }]}>
                {t("connectivity.retry")}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
      <View
        style={[
          styles.skeletonCard,
          compact && styles.compactCard,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        {compact ? (
          <>
            <SkeletonBlock opacity={opacity} colors={colors} style={styles.shortLine} />
            <SkeletonBlock opacity={opacity} colors={colors} style={styles.longLine} />
          </>
        ) : (
          <>
            <SkeletonBlock opacity={opacity} colors={colors} style={styles.hero} />
            <SkeletonBlock opacity={opacity} colors={colors} style={styles.titleLine} />
            <SkeletonBlock opacity={opacity} colors={colors} style={styles.subtitleLine} />
            <View style={styles.footerRow}>
              <SkeletonBlock opacity={opacity} colors={colors} style={styles.badge} />
              <SkeletonBlock opacity={opacity} colors={colors} style={styles.badge} />
            </View>
          </>
        )}
      </View>
      {!compact ? (
        <>
          <View
            style={[
              styles.skeletonCard,
              styles.secondaryCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <SkeletonBlock opacity={opacity} colors={colors} style={styles.rowIcon} />
            <View style={styles.rowCopy}>
              <SkeletonBlock opacity={opacity} colors={colors} style={styles.titleLine} />
              <SkeletonBlock opacity={opacity} colors={colors} style={styles.subtitleLine} />
            </View>
          </View>
          <View
            style={[
              styles.skeletonCard,
              styles.secondaryCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <SkeletonBlock opacity={opacity} colors={colors} style={styles.rowIcon} />
            <View style={styles.rowCopy}>
              <SkeletonBlock opacity={opacity} colors={colors} style={styles.titleLine} />
              <SkeletonBlock opacity={opacity} colors={colors} style={styles.subtitleLine} />
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: Theme.spacing.sm, width: "100%" },
  offlineNotice: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xs,
    paddingHorizontal: Theme.spacing.md,
    paddingVertical: Theme.spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Theme.radii.input,
  },
  offlineDot: { width: 8, height: 8, borderRadius: 4 },
  offlineText: {
    flex: 1,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
  },
  retry: { minHeight: Theme.touchTarget, justifyContent: "center" },
  retryText: { fontSize: Theme.typography.metadata.fontSize, fontWeight: "700" },
  skeletonCard: {
    gap: Theme.spacing.sm,
    padding: Theme.spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Theme.radii.card,
    overflow: "hidden",
  },
  compactCard: { minHeight: 44, justifyContent: "center", gap: Theme.spacing.xs },
  secondaryCard: {
    minHeight: 84,
    flexDirection: "row",
    alignItems: "center",
  },
  skeletonBlock: { borderRadius: Theme.radii.pill },
  hero: { width: "100%", height: 112, borderRadius: Theme.radii.inner },
  titleLine: { width: "64%", height: 14 },
  subtitleLine: { width: "42%", height: 10 },
  shortLine: { width: "38%", height: 10 },
  longLine: { width: "72%", height: 13 },
  footerRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 2 },
  badge: { width: 74, height: 21, borderRadius: Theme.radii.pill },
  rowIcon: { width: 44, height: 44, borderRadius: Theme.radii.inner },
  rowCopy: { flex: 1, gap: Theme.spacing.xs },
});