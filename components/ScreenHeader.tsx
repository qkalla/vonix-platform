import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { type ReactNode } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Theme } from "@/constants/Theme";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { PartnerProfileMenuButton } from "@/components/PartnerProfileMenuButton";

export function ScreenHeader({
  title,
  right,
  closeSide = "left",
  buttonMode = "back",
  forceDark = false,
  onClose,
}: {
  title: string;
  right?: ReactNode;
  closeSide?: "left" | "right";
  buttonMode?: "back" | "close";
  forceDark?: boolean;
  onClose?: () => void;
}) {
  const router = useRouter();
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const isDark = forceDark || darkMode;

  const closeButton = (
    <TouchableOpacity
        accessibilityLabel={buttonMode === "back" ? "Go back" : t("nav.close")}
        accessibilityRole="button"
        hitSlop={8}
        onPress={() => {
          selectionHaptic();
          if (onClose) {
            onClose();
          } else if (buttonMode === "back" && router.canGoBack()) {
            router.back();
          } else if (buttonMode === "back") {
            router.replace(IS_BUSINESS_APP ? "/driver" : "/(tabs)");
          } else {
            router.replace(IS_BUSINESS_APP ? "/driver" : "/(tabs)");
          }
        }}
        style={[
          styles.closeButton,
          closeSide === "right" && styles.closeButtonCircle,
          isDark && {
            backgroundColor: Theme.search.surface,
            borderWidth: 0,
            borderColor: "transparent",
          },
        ]}
      >
        <Ionicons
          name={buttonMode === "back" ? "arrow-back" : "close"}
          size={22}
          color={isDark ? "#FFFFFF" : Theme.colors.blue}
        />
      </TouchableOpacity>
  );

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: isDark ? "rgba(10,10,10,0.95)" : "rgba(255,255,255,0.95)" },
      ]}
    >
      {closeSide === "left" ? closeButton : null}
      <View style={styles.copy}>
        <Text
          numberOfLines={1}
          style={[styles.title, isDark && { color: Theme.search.text }]}
        >
          {title}
        </Text>
      </View>
      <View style={styles.rightActions}>
        {right}
        <PartnerProfileMenuButton />
      </View>
      {closeSide === "right" ? closeButton : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 6,
    backgroundColor: Theme.surfaces.glass,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Theme.surfaces.glassBorder,
  },
  closeButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.surface,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  closeButtonCircle: { borderRadius: 12 },
  copy: { flex: 1 },
  rightActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { color: Theme.colors.text, fontSize: 15, fontWeight: "800" },
});
