import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { ActivityIndicator, StyleSheet, TouchableOpacity, View, type StyleProp, type ViewStyle } from "react-native";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { selectionHaptic } from "@/services/haptics";

export function PinpointPanel({
  targetLabel,
  address,
  resolving,
  onConfirm,
  onCancel,
  style,
}: {
  targetLabel: string;
  address: string | null;
  resolving: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const themeColors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(themeColors);
  const confirmDisabled = resolving || !address;

  return (
    <View style={[styles.wrap, style]}>
      <View
        style={[
          styles.card,
          {
            backgroundColor: darkMode ? "rgba(10,10,10,0.96)" : "rgba(255,255,255,0.96)",
            borderColor: themeColors.border,
          },
        ]}
      >
        <View style={styles.targetRow}>
          <View style={styles.targetChip}>
            <Ionicons
              name="location"
              size={13}
              color={themeColors.blue}
            />
            <Text style={styles.targetText}>{targetLabel}</Text>
          </View>
          <View style={styles.dragHint}>
            <Ionicons
              name="move"
              size={13}
              color={themeColors.muted}
            />
            <Text style={styles.dragHintText}>{t("pinpoint.dragHint")}</Text>
          </View>
        </View>
        <View style={styles.addressRow}>
          {resolving ? (
            <ActivityIndicator size="small" color={themeColors.blue} />
          ) : (
            <Ionicons
              name="location-outline"
              size={18}
              color={themeColors.blue}
            />
          )}
          <Text numberOfLines={2} style={styles.addressText}>
            {resolving
              ? t("locationPicker.resolving")
              : (address ?? t("pinpoint.dragHint"))}
          </Text>
        </View>
        <View style={styles.actions}>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => {
              selectionHaptic();
              onCancel();
            }}
            style={[styles.cancelButton, { borderColor: themeColors.border }]}
          >
            <Text style={[styles.cancelText, { color: themeColors.text }]}>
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
            <Ionicons name="arrow-forward" size={17} color={Theme.brand.white} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const createStyles = (themeColors: ThemePalette) => StyleSheet.create({
  wrap: { flex: 1, justifyContent: "flex-end" },
  card: {
    marginHorizontal: Theme.spacing.md,
    marginBottom: Theme.spacing.md,
    padding: Theme.spacing.md,
    gap: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    ...Theme.card,
  },
  targetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Theme.spacing.sm,
  },
  targetChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xs,
    minHeight: Theme.touchTarget,
    paddingHorizontal: Theme.spacing.sm,
    paddingVertical: Theme.spacing.xs,
    borderRadius: Theme.radii.input,
    backgroundColor: themeColors.blueTint,
  },
  targetText: {
    color: themeColors.blue,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
  },
  dragHint: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xs,
  },
  dragHintText: {
    color: themeColors.muted,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "500",
  },
  addressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.sm,
  },
  addressText: {
    flex: 1,
    color: themeColors.text,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "500",
    lineHeight: Theme.typography.bodySmall.lineHeight,
  },
  actions: { flexDirection: "row", gap: Theme.spacing.sm },
  cancelButton: {
    flex: 1,
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.button,
    borderWidth: 1,
  },
  cancelText: {
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
  },
  confirmButton: {
    flex: 2,
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Theme.spacing.xs,
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.blue,
  },
  confirmText: {
    color: Theme.brand.white,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
  },
  disabled: { opacity: 0.45 },
});
