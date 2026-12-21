import { Ionicons } from "@expo/vector-icons";
import React, { useCallback } from "react";
import { Pressable, StyleSheet, TouchableOpacity, View } from "react-native";
import { type DesignTokens } from "@/constants/tokens";
import { useTokens } from "@/components/ui/useTokens";
import { AppText, PrimaryButton } from "@/components/ui";
import { CenterPin, CENTER_PIN_HEIGHT } from "@/components/map/CenterPin";
import { useLanguage } from "@/services/language";

type PinPickerProps = {
  backLabel: string;
  pickupLabel: string;
  pickupSubtitle: string;
  confirmLabel: string;
  lifted: boolean;
  onBack: () => void;
  onUseAddress: () => void;
};

export function PinPicker({
  backLabel,
  pickupLabel,
  pickupSubtitle,
  confirmLabel,
  lifted,
  onBack,
  onUseAddress,
}: PinPickerProps) {
  const tokens = useTokens();
  const styles = useMemoStyles(tokens);

  const handleBack = useCallback(() => {
    onBack();
  }, [onBack]);

  const handleUseAddress = useCallback(() => {
    onUseAddress();
  }, [onUseAddress]);

  return (
    <View style={styles.container}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={backLabel}
        onPress={handleBack}
        style={styles.backButton}
        hitSlop={8}
      >
        <Ionicons name="chevron-back" size={20} color={tokens.colors.monochrome} />
      </TouchableOpacity>
      <View style={styles.centerPinWrap}>
        <CenterPin top={280} accent={tokens.colors.primary} lifted={lifted} />
      </View>
      <View style={styles.buttonSheet}>
        <AppText variant="bodyCompact" weight="semibold" style={styles.sheetTitle}>
          {pickupLabel}
        </AppText>
        <AppText variant="caption" tone="muted" style={styles.sheetSubtitle}>
          {pickupSubtitle}
        </AppText>
        <PrimaryButton
          label={confirmLabel}
          onPress={handleUseAddress}
          fullWidth
        />
      </View>
    </View>
  );
}

function useMemoStyles(tokens: ReturnType<typeof useTokens>) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: tokens.colors.background,
    },
    backButton: {
      position: "absolute",
      top: tokens.spacing.sm,
      left: tokens.spacing.sm,
      width: 40,
      height: 40,
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.surface,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      alignItems: "center",
      justifyContent: "center",
      zIndex: 10,
    },
    centerPinWrap: {
      position: "absolute",
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      alignItems: "center",
      justifyContent: "center",
      zIndex: 5,
    },
    buttonSheet: {
      position: "absolute",
      bottom: 0,
      left: 0,
      right: 0,
      backgroundColor: tokens.colors.surface,
      paddingHorizontal: tokens.spacing.md,
      paddingTop: tokens.spacing.md,
      paddingBottom: Math.max(tokens.spacing.xs, tokens.spacing.xs),
      borderTopLeftRadius: tokens.radii.sheet,
      borderTopRightRadius: tokens.radii.sheet,
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: -6 },
      shadowOpacity: 0.2,
      shadowRadius: 10,
      elevation: 10,
    },
    sheetTitle: {
      color: tokens.colors.text,
      marginBottom: tokens.spacing.xxs,
    },
    sheetSubtitle: {
      color: tokens.colors.textMuted,
      marginBottom: tokens.spacing.lg,
    },
  });
}
