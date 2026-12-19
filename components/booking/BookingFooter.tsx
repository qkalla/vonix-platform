import { Ionicons } from "@expo/vector-icons";
import React, { useCallback } from "react";
import { Pressable, StyleSheet, TouchableOpacity, View } from "react-native";
import { type DesignTokens } from "@/constants/tokens";
import { useTokens } from "@/components/ui/useTokens";
import { AppText, Divider } from "@/components/ui/primitives";
import { PrimaryButton } from "@/components/ui/buttons";

type BookingFooterProps = {
  routeSummary: string;
  paymentMethod: string;
  paymentLabel: string;
  promoLabel: string;
  prefsLabel: string;
  onPaymentPress: () => void;
  onPromoPress: () => void;
  onPrefsPress: () => void;
  onConfirmPress: () => void;
  confirmLabel: string;
  confirmDisabled?: boolean;
  confirmLoading?: boolean;
  fareAmd?: number;
};

export function BookingFooter({
  routeSummary,
  paymentMethod,
  paymentLabel,
  promoLabel,
  prefsLabel,
  onPaymentPress,
  onPromoPress,
  onPrefsPress,
  onConfirmPress,
  confirmLabel,
  confirmDisabled = false,
  confirmLoading = false,
  fareAmd,
}: BookingFooterProps) {
  const tokens = useTokens();
  const styles = useMemoStyles(tokens);

  const handlePaymentPress = useCallback(() => {
    onPaymentPress();
  }, [onPaymentPress]);

  const handleConfirmPress = useCallback(() => {
    onConfirmPress();
  }, [onConfirmPress]);

  return (
    <View style={styles.container}>
      <Divider style={styles.divider} />
      <View style={styles.row}>
        <AppText variant="caption" tone="muted" style={styles.routeSummary}>
          {routeSummary}
        </AppText>
        <View style={styles.paymentRow}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={paymentLabel}
            onPress={handlePaymentPress}
            style={styles.paymentPill}
          >
            <AppText variant="caption" style={styles.paymentLabel}>
              {paymentMethod}
            </AppText>
            <Ionicons name="chevron-down" size={14} color={tokens.colors.textMuted} />
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={promoLabel}
            onPress={onPromoPress}
            style={styles.iconButton}
            hitSlop={8}
          >
            <Ionicons name="pricetag-outline" size={16} color={tokens.colors.monochrome} />
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={prefsLabel}
            onPress={onPrefsPress}
            style={styles.iconButton}
            hitSlop={8}
          >
            <Ionicons name="settings-outline" size={16} color={tokens.colors.monochrome} />
          </TouchableOpacity>
        </View>
      </View>
      <PrimaryButton
        label={confirmLabel}
        onPress={handleConfirmPress}
        disabled={confirmDisabled}
        loading={confirmLoading}
        fullWidth
        accessibilityLabel={confirmLabel}
      />
      {fareAmd != null ? (
        <AppText variant="captionSmall" tone="subtle" style={styles.fareHint}>
          {fareAmd} ֏
        </AppText>
      ) : null}
    </View>
  );
}

function useMemoStyles(tokens: ReturnType<typeof useTokens>) {
  return StyleSheet.create({
    container: {
      paddingHorizontal: tokens.spacing.md,
      paddingTop: tokens.spacing.xs,
      paddingBottom: tokens.spacing.sm,
      backgroundColor: tokens.colors.surface,
    },
    divider: {
      opacity: 0.5,
    },
    row: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      gap: tokens.spacing.sm,
      paddingBottom: tokens.spacing.xs,
    },
    routeSummary: {
      color: tokens.colors.textMuted,
      flex: 1,
      fontSize: 13,
    },
    paymentRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
    },
    paymentPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
      paddingHorizontal: tokens.spacing.sm,
      paddingVertical: tokens.spacing.xxs,
      borderRadius: tokens.radii.pill,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    paymentLabel: {
      color: tokens.colors.text,
      fontSize: 13,
    },
    iconButton: {
      minWidth: 36,
      minHeight: 36,
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.surfaceMuted,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: tokens.colors.border,
    },
    fareHint: {
      marginTop: tokens.spacing.xs,
      color: tokens.colors.textSubtle,
    },
  });
}
