import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { ActivityIndicator, StyleSheet, TouchableOpacity, View, type StyleProp, type ViewStyle } from "react-native";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { selectionHaptic } from "@/services/haptics";

export function PinpointPanel({
  targetLabel,
  address,
  resolving,
  onConfirm,
  onCancel,
  onUseCurrentLocation,
  locating = false,
  style,
}: {
  targetLabel: string;
  address: string | null;
  resolving: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  onUseCurrentLocation?: () => void;
  locating?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const confirmDisabled = resolving || !address;

  return (
    <View style={[styles.wrap, style]}>
      <View
        style={[
          styles.card,
          {
            backgroundColor: darkMode ? "rgba(10,10,10,0.96)" : "rgba(255,255,255,0.96)",
            borderColor: tokens.colors.border,
          },
        ]}
      >
        <View style={styles.targetRow}>
          <View style={styles.targetChip}>
            <Ionicons
              name="location"
              size={13}
              color={tokens.colors.blue}
            />
            <Text style={styles.targetText}>{targetLabel}</Text>
          </View>
          <View style={styles.dragHint}>
            <Ionicons
              name="move"
              size={13}
              color={tokens.colors.muted}
            />
            <Text style={styles.dragHintText}>{t("pinpoint.dragHint")}</Text>
          </View>
        </View>
        <View style={styles.addressRow}>
          {resolving ? (
            <ActivityIndicator size="small" color={tokens.colors.blue} />
          ) : (
            <Ionicons
              name="location-outline"
              size={18}
              color={tokens.colors.blue}
            />
          )}
          <Text numberOfLines={2} style={styles.addressText}>
            {resolving
              ? t("locationPicker.resolving")
              : (address ?? t("pinpoint.dragHint"))}
          </Text>
          {onUseCurrentLocation ? (
            <TouchableOpacity
              accessibilityLabel={t("booking.useCurrentLocation")}
              accessibilityRole="button"
              disabled={locating}
              onPress={onUseCurrentLocation}
              style={styles.locateButton}
            >
              {locating ? (
                <ActivityIndicator size="small" color={tokens.colors.blue} />
              ) : (
                <Ionicons
                  name="locate-outline"
                  size={20}
                  color={tokens.colors.blue}
                />
              )}
            </TouchableOpacity>
          ) : null}
        </View>
        <View style={styles.actions}>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => {
              selectionHaptic();
              onCancel();
            }}
            style={[styles.cancelButton, { borderColor: tokens.colors.border }]}
          >
            <Text style={[styles.cancelText, { color: tokens.colors.text }]}>
              {t("pinpoint.cancel")}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityState={{ disabled: confirmDisabled }}
            disabled={confirmDisabled}
            onPress={() => {
              selectionHaptic();
              onConfirm();
            }}
            style={[styles.confirmButton, confirmDisabled && styles.disabled]}
          >
            <Text style={styles.confirmText}>{t("locationPicker.confirm")}</Text>
            <Ionicons name="arrow-forward" size={17} color={tokens.colors.onPrimary} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  wrap: { flex: 1, justifyContent: "flex-end" },
  card: {
    marginHorizontal: tokens.spacing.md,
    marginBottom: tokens.spacing.md,
    padding: tokens.spacing.md,
    gap: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    ...tokens.shadows.floating,
  },
  targetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: tokens.spacing.sm,
  },
  targetChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    minHeight: tokens.sizes.touchTarget,
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.primarySoft,
  },
  targetText: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  dragHint: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
  },
  dragHintText: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "500",
  },
  addressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
  },
  addressText: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "500",
    lineHeight: tokens.typography.caption.lineHeight,
  },
  locateButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  actions: { flexDirection: "row", gap: tokens.spacing.sm },
  cancelButton: {
    flex: 1,
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    borderWidth: 1,
  },
  cancelText: {
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  confirmButton: {
    flex: 2,
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.xs,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  confirmText: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  disabled: { opacity: 0.45 },
});
