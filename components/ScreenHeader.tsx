import React, { type ReactNode } from "react";
import { I18nManager, StyleSheet, View } from "react-native";
import { useTokens } from "@/components/ui/useTokens";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { PartnerProfileMenuButton } from "@/components/PartnerProfileMenuButton";
import { AppText as Text, IconButton, useSafeBack } from "@/components/ui";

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
  buttonMode?: "back" | "close" | "none";
  forceDark?: boolean;
  onClose?: () => void;
}) {
  const tokens = useTokens();
  const { darkMode } = useAppTheme();
  const { t } = useLanguage();
  const handleBack = useSafeBack();
  const isDark = forceDark || darkMode;
  const surfaceColor = isDark ? tokens.colors.surface : tokens.colors.background;
  const borderColor = tokens.colors.divider;

  const backIcon =
    buttonMode === "close"
      ? "close"
      : I18nManager.isRTL
        ? "arrow-forward"
        : "arrow-back";

  const closeButton = buttonMode === "none" ? null : (
    <IconButton
      accessibilityLabel={buttonMode === "back" ? "Go back" : t("nav.close")}
      icon={backIcon}
      tone="ghost"
      onPress={() => {
        selectionHaptic();
        if (onClose) {
          onClose();
        } else {
          handleBack();
        }
      }}
    />
  );

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: surfaceColor,
          borderBottomColor: borderColor,
          paddingHorizontal: tokens.spacing.md,
          gap: tokens.spacing.sm,
        },
      ]}
    >
      {closeSide === "left" ? closeButton : null}
      <View style={styles.copy}>
        <Text variant="cardTitle" weight="semibold" numberOfLines={1}>
          {title}
        </Text>
      </View>
      <View style={[styles.rightActions, { gap: tokens.spacing.xs }]}>
        {right}
        <PartnerProfileMenuButton />
      </View>
      {closeSide === "right" ? closeButton : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    minHeight: 64,
    paddingTop: 8,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  copy: { flex: 1 },
  rightActions: { flexDirection: "row", alignItems: "center" },
});
