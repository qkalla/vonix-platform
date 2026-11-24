import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import type { Driver } from "@/type";

export function DriverStatusCard({
  driver,
  rematching = false,
}: {
  driver: Driver | null;
  rematching?: boolean;
}) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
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

  return (
    <View style={styles.card}>
      <View style={styles.iconContainer}>
        {matching ? (
          <>
            <Animated.View style={[styles.pulseRing, ringStyle]} />
            <Ionicons name="navigate" size={19} color={colors.blue} />
          </>
        ) : (
          <Ionicons name="person" size={19} color={colors.blue} />
        )}
      </View>
      <View style={styles.copy}>
        <Text style={styles.title}>
          {matching
            ? rematching
              ? t("booking.searchingAgain")
              : t("radar.title")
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
  );
}

const createStyles = (colors: ThemePalette) => StyleSheet.create({
  card: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.md,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...Theme.card,
  },
  iconContainer: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.inner,
    backgroundColor: colors.soft,
  },
  pulseRing: {
    position: "absolute",
    width: 26,
    height: 26,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: colors.blue,
  },
  copy: { flex: 1, gap: Theme.spacing.xxs },
  title: { color: colors.text, fontSize: Theme.typography.body.fontSize, lineHeight: Theme.typography.body.lineHeight, fontWeight: "600" },
  subtitle: { color: colors.muted, fontSize: Theme.typography.bodySmall.fontSize, lineHeight: Theme.typography.bodySmall.lineHeight },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xxs,
    paddingHorizontal: Theme.spacing.sm,
    paddingVertical: Theme.spacing.xs,
    borderRadius: Theme.radii.pill,
    backgroundColor: colors.successSoft,
  },
  liveDot: { width: 8, height: 8, borderRadius: Theme.radii.pill, backgroundColor: colors.success },
  liveText: { color: colors.success, fontSize: Theme.typography.metadata.fontSize, fontWeight: "600" },
});
