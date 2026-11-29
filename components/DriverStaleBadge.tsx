import { Ionicons } from "@expo/vector-icons";
import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { AppText as Text } from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import type { DesignTokens } from "@/constants/tokens";
import { useLanguage } from "@/services/language";

/**
 * Shown on live trackers when the driver's telemetry has gone quiet (>45s).
 * The marker keeps displaying the last known online position — the backend
 * releases and re-dispatches the order automatically after 5 minutes.
 */
export function DriverStaleBadge({ dark = false }: { dark?: boolean }) {
  const { t } = useLanguage();
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens, dark), [tokens, dark]);

  return (
    <View accessibilityRole="alert" style={styles.badge}>
      <Ionicons
        name="cloud-offline-outline"
        size={14}
        color={tokens.colors.warning}
      />
      <Text variant="captionSmall" weight="semibold" style={styles.text}>
        {t("tracking.driverDelayed")}
      </Text>
    </View>
  );
}

const createStyles = (tokens: DesignTokens, forceDark: boolean) =>
  StyleSheet.create({
    badge: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
      alignSelf: "center",
      paddingHorizontal: tokens.spacing.sm,
      paddingVertical: 7,
      borderRadius: tokens.radii.pill,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: forceDark ? tokens.colors.surfaceMuted : tokens.colors.surface,
      ...tokens.shadows.floating,
    },
    text: {
      color: tokens.colors.text,
    },
  });
