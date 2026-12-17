import { AppText as Text } from "@/components/ui";
import {
  useTokens,
  type ColorTokens,
  type DesignTokens,
} from "@/components/ui/useTokens";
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
  colors: ColorTokens;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Animated.View
      style={[
        { backgroundColor: colors.soft, opacity, borderRadius: 9999 },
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
  const tokens = useTokens();
  const styles = createStyles(tokens);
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
              backgroundColor: tokens.colors.surface,
              borderColor: tokens.colors.border,
            },
          ]}
        >
          <View style={[styles.offlineDot, { backgroundColor: tokens.colors.textMuted }]} />
          <Text style={[styles.offlineText, { color: tokens.colors.text }]}>
            {t("connectivity.offline")}
          </Text>
          {onRetry ? (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={onRetry}
              style={styles.retry}
            >
              <Text style={[styles.retryText, { color: tokens.colors.textMuted }]}>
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
            backgroundColor: tokens.colors.surface,
            borderColor: tokens.colors.border,
          },
        ]}
      >
        {compact ? (
          <>
            <SkeletonBlock opacity={opacity} colors={tokens.colors} style={styles.shortLine} />
            <SkeletonBlock opacity={opacity} colors={tokens.colors} style={styles.longLine} />
          </>
        ) : (
          <>
            <SkeletonBlock opacity={opacity} colors={tokens.colors} style={styles.hero} />
            <SkeletonBlock opacity={opacity} colors={tokens.colors} style={styles.titleLine} />
            <SkeletonBlock opacity={opacity} colors={tokens.colors} style={styles.subtitleLine} />
            <View style={styles.footerRow}>
              <SkeletonBlock opacity={opacity} colors={tokens.colors} style={styles.badge} />
              <SkeletonBlock opacity={opacity} colors={tokens.colors} style={styles.badge} />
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
              { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border },
            ]}
          >
            <SkeletonBlock opacity={opacity} colors={tokens.colors} style={styles.rowIcon} />
            <View style={styles.rowCopy}>
              <SkeletonBlock opacity={opacity} colors={tokens.colors} style={styles.titleLine} />
              <SkeletonBlock opacity={opacity} colors={tokens.colors} style={styles.subtitleLine} />
            </View>
          </View>
          <View
            style={[
              styles.skeletonCard,
              styles.secondaryCard,
              { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border },
            ]}
          >
            <SkeletonBlock opacity={opacity} colors={tokens.colors} style={styles.rowIcon} />
            <View style={styles.rowCopy}>
              <SkeletonBlock opacity={opacity} colors={tokens.colors} style={styles.titleLine} />
              <SkeletonBlock opacity={opacity} colors={tokens.colors} style={styles.subtitleLine} />
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  container: { gap: tokens.spacing.sm, width: "100%" },
  offlineNotice: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: tokens.radii.input,
  },
  offlineDot: { width: 8, height: 8, borderRadius: 4 },
  offlineText: {
    flex: 1,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  retry: { minHeight: tokens.sizes.touchTarget, justifyContent: "center" },
  retryText: { fontSize: tokens.typography.caption.fontSize, fontWeight: "700" },
  skeletonCard: {
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: tokens.radii.card,
    overflow: "hidden",
  },
  compactCard: { minHeight: 44, justifyContent: "center", gap: tokens.spacing.xs },
  secondaryCard: {
    minHeight: 84,
    flexDirection: "row",
    alignItems: "center",
  },
  skeletonBlock: { borderRadius: tokens.radii.pill },
  hero: { width: "100%", height: 112, borderRadius: tokens.radii.inner },
  titleLine: { width: "64%", height: 14 },
  subtitleLine: { width: "42%", height: 10 },
  shortLine: { width: "38%", height: 10 },
  longLine: { width: "72%", height: 13 },
  footerRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 2 },
  badge: { width: 74, height: 21, borderRadius: tokens.radii.pill },
  rowIcon: { width: 44, height: 44, borderRadius: tokens.radii.inner },
  rowCopy: { flex: 1, gap: tokens.spacing.xs },
});