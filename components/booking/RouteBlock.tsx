import { Ionicons } from "@expo/vector-icons";
import React, { useCallback } from "react";
import { Pressable, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { type DesignTokens } from "@/constants/tokens";
import { useTokens } from "@/components/ui/useTokens";
import { AppText, Divider } from "@/components/ui/primitives";
import { useLanguage } from "@/services/language";

type RouteBlockProps = {
  origin: { description: string | null } | null;
  destination: { description: string | null } | null;
  onPickupPress: () => void;
  onDestinationPress: () => void;
  onSwapPress: () => void;
  disabled?: boolean;
};

export function RouteBlock({
  origin,
  destination,
  onPickupPress,
  onDestinationPress,
  onSwapPress,
  disabled = false,
}: RouteBlockProps) {
  const tokens = useTokens();
  const { t } = useLanguage();
  const styles = useMemoStyles(tokens);

  const originLabel = origin?.description ?? t("booking.reasonPickup");
  const destinationLabel = destination?.description ?? t("booking.reasonDropoff");

  const handlePickupPress = useCallback(() => {
    if (!disabled) onPickupPress();
  }, [disabled, onPickupPress]);

  const handleDestinationPress = useCallback(() => {
    if (!disabled) onDestinationPress();
  }, [disabled, onDestinationPress]);

  const handleSwapPress = useCallback(() => {
    if (!disabled) onSwapPress();
  }, [disabled, onSwapPress]);

  return (
    <View style={styles.container}>
      <View style={styles.routeRail}>
        <View style={styles.pickupDot} />
        <View style={styles.routeLine} />
        <View style={styles.dropoffDot} />
      </View>
      <View style={styles.points}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("booking.pickup")}
          disabled={disabled}
          onPress={handlePickupPress}
          style={styles.routePoint}
        >
          <AppText variant="bodyCompact" weight="semibold" style={styles.routePointLabel}>
            {t("booking.pickup")}
          </AppText>
          <AppText variant="caption" tone="muted" numberOfLines={2} style={styles.routePointValue}>
            {originLabel}
          </AppText>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("booking.dropoff")}
          disabled={disabled}
          onPress={handleDestinationPress}
          style={styles.routePoint}
        >
          <AppText variant="bodyCompact" weight="semibold" style={styles.routePointLabel}>
            {t("booking.dropoff")}
          </AppText>
          <AppText variant="caption" tone="muted" numberOfLines={2} style={styles.routePointValue}>
            {destinationLabel}
          </AppText>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("booking.swap")}
          disabled={disabled}
          onPress={handleSwapPress}
          style={styles.swapButton}
          hitSlop={8}
        >
          <Ionicons name="swap-vertical" size={16} color={tokens.colors.monochrome} />
        </TouchableOpacity>
      </View>
      <Divider style={styles.divider} />
    </View>
  );
}

function useMemoStyles(tokens: ReturnType<typeof useTokens>) {
  return StyleSheet.create({
    container: {
      paddingHorizontal: tokens.spacing.md,
      paddingTop: tokens.spacing.xs,
      paddingBottom: tokens.spacing.xs,
      backgroundColor: tokens.colors.surface,
    },
    routeRail: {
      position: "absolute",
      left: 14,
      top: tokens.spacing.xs,
      bottom: tokens.spacing.xs,
      width: 2,
      alignItems: "center",
    },
    pickupDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: tokens.colors.primary,
      borderWidth: 2,
      borderColor: tokens.colors.white,
    },
    routeLine: {
      flex: 1,
      width: 2,
      backgroundColor: tokens.colors.divider,
    },
    dropoffDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: tokens.colors.mapDestination,
    },
    points: {
      flexDirection: "row",
      flex: 1,
      paddingHorizontal: tokens.spacing.md,
      gap: tokens.spacing.md,
      alignItems: "center",
    },
    routePoint: {
      flex: 1,
      minWidth: 0,
      gap: tokens.spacing.xs,
    },
    routePointLabel: {
      color: tokens.colors.text,
    },
    routePointValue: {
      color: tokens.colors.textMuted,
      flex: 1,
    },
    swapButton: {
      minWidth: tokens.sizes.touchTarget,
      minHeight: tokens.sizes.touchTarget,
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.surfaceMuted,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: tokens.colors.border,
    },
    divider: {
      marginVertical: tokens.spacing.xs,
      opacity: 0.5,
    },
  });
}
