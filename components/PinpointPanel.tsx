import { Ionicons } from "@expo/vector-icons";
import React from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Theme } from "@/constants/Theme";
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
  const confirmDisabled = resolving || !address;

  return (
    <View style={[styles.wrap, style]}>
      <View
        style={[
          styles.card,
          {
            backgroundColor: darkMode ? "rgba(10,10,10,0.96)" : "rgba(255,255,255,0.96)",
            borderColor: Theme.search.border,
          },
        ]}
      >
        <View style={styles.targetRow}>
          <View style={styles.targetChip}>
            <Ionicons
              name="location"
              size={13}
              color={Theme.colors.amber}
            />
            <Text style={styles.targetText}>{targetLabel}</Text>
          </View>
          <View style={styles.dragHint}>
            <Ionicons
              name="move"
              size={13}
              color={Theme.search.muted}
            />
            <Text style={styles.dragHintText}>{t("pinpoint.dragHint")}</Text>
          </View>
        </View>
        <View style={styles.addressRow}>
          {resolving ? (
            <ActivityIndicator size="small" color={Theme.colors.amber} />
          ) : (
            <Ionicons
              name="location-outline"
              size={18}
              color={Theme.colors.amber}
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
            style={[styles.cancelButton, { borderColor: Theme.search.border }]}
          >
            <Text style={[styles.cancelText, { color: Theme.search.text }]}>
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
            <Ionicons name="arrow-forward" size={17} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: "flex-end" },
  card: {
    marginHorizontal: 14,
    marginBottom: 12,
    padding: 14,
    gap: 12,
    borderRadius: 20,
    borderWidth: 1,
    ...Theme.card,
  },
  targetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  targetChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: Theme.colors.amberSoft,
  },
  targetText: {
    color: Theme.colors.amber,
    fontSize: 12,
    fontWeight: "800",
  },
  dragHint: { flexDirection: "row", alignItems: "center", gap: 5 },
  dragHintText: {
    color: Theme.search.muted,
    fontSize: 10,
    fontWeight: "600",
  },
  addressRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  addressText: {
    flex: 1,
    color: Theme.search.text,
    fontSize: 14,
    fontWeight: "600",
    lineHeight: 19,
  },
  actions: { flexDirection: "row", gap: 10 },
  cancelButton: {
    flex: 1,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    borderWidth: 1,
  },
  cancelText: { fontSize: 13, fontWeight: "800" },
  confirmButton: {
    flex: 2,
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 14,
    backgroundColor: Theme.colors.amber,
  },
  confirmText: { color: "#0A0A0A", fontSize: 13, fontWeight: "900" },
  disabled: { opacity: 0.45 },
});
