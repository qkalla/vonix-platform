import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Theme, type ThemePalette } from "@/constants/Theme";
import type { PartnerRole } from "@/services/partnerOnboarding";
import { useConnectivity } from "@/services/connectivity";
import { useAppTheme } from "@/services/theme";

type Props = {
  role?: PartnerRole | null;
  applicationId?: string | null;
  verificationType?: "identity" | "business";
  offline?: boolean;
};

export function PartnerVerificationBlock({
  role,
  applicationId,
  verificationType = "identity",
  offline = false,
}: Props) {
  const router = useRouter();
  const { darkMode } = useAppTheme();
  const themeColors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(themeColors);
  const { retry } = useConnectivity();
  const [retrying, setRetrying] = useState(false);

  const openPathway = (pathway: "online" | "office") => {
    if (verificationType === "business") {
      router.replace({
        pathname: "/restaurant/business-onboarding",
        params: { pathway },
      });
      return;
    }

    router.replace({
      pathname: "/verification",
      params: {
        ...(applicationId ? { applicationId } : {}),
        ...(role ? { role } : {}),
        pathway,
      },
    });
  };

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <ScreenHeader title="Partner access" />
      <View style={styles.content}>
        <View style={styles.icon}>
          <Ionicons
            name="lock-closed-outline"
            size={28}
            color={themeColors.blue}
          />
        </View>
        <Text style={styles.title}>
          {offline ? "Vonix connection unavailable" : "Active account required"}
        </Text>
        <Text accessibilityRole="alert" style={styles.message}>
          {offline
            ? "Vonix could not be reached from this device. Check the phone’s network connection and try again."
            : "Active account required. Please complete your identity/business verification to unlock full access to all Vonix services and start receiving orders."}
        </Text>
        {offline ? (
          <TouchableOpacity
            accessibilityRole="button"
            disabled={retrying}
            onPress={async () => {
              setRetrying(true);
              try {
                await retry();
              } finally {
                setRetrying(false);
              }
            }}
            style={styles.primaryButton}
          >
            {retrying ? (
              <ActivityIndicator color={Theme.brand.white} />
            ) : (
              <Ionicons name="refresh-outline" size={19} color={Theme.brand.white} />
            )}
            <Text style={styles.primaryLabel}>
              {retrying ? "Reconnecting…" : "Retry connection"}
            </Text>
          </TouchableOpacity>
        ) : (
          <>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => openPathway("online")}
              style={styles.primaryButton}
            >
              <Ionicons name="scan-outline" size={19} color={Theme.brand.white} />
              <Text style={styles.primaryLabel}>
                Start Instant In-App Verification
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => openPathway("office")}
              style={styles.secondaryButton}
            >
              <Ionicons
                name="business-outline"
                size={19}
                color={themeColors.blue}
              />
              <Text style={styles.secondaryLabel}>
                View In-Office Verification Guide & Account ID
              </Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const createStyles = (themeColors: ThemePalette) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: themeColors.background },
  content: {
    flex: 1,
    justifyContent: "center",
    padding: Theme.spacing.screen,
    gap: Theme.spacing.lg,
  },
  icon: {
    width: 68,
    height: 68,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.card,
    backgroundColor: themeColors.blueSoft,
  },
  title: { color: themeColors.text, fontSize: Theme.typography.heading.fontSize, lineHeight: Theme.typography.heading.lineHeight, fontWeight: "700" },
  message: {
    padding: Theme.spacing.lg,
    overflow: "hidden",
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: themeColors.blue,
    backgroundColor: themeColors.blueTint,
    color: themeColors.text,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
    lineHeight: Theme.typography.bodySmall.lineHeight,
  },
  primaryButton: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Theme.spacing.sm,
    paddingHorizontal: Theme.spacing.md,
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.blue,
  },
  primaryLabel: {
    color: Theme.brand.white,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
    textAlign: "center",
  },
  secondaryButton: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Theme.spacing.sm,
    paddingHorizontal: Theme.spacing.md,
    borderRadius: Theme.radii.button,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.white,
  },
  secondaryLabel: {
    flexShrink: 1,
    color: themeColors.text,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
    textAlign: "center",
  },
});
