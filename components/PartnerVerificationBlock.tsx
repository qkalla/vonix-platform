import React from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { AppText } from "@/components/ui/primitives";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import { TopBar } from "@/components/ui/navigationChrome";
import { useTokens } from "@/components/ui/useTokens";
import { useLockedPress } from "@/components/useLockedPress";
import { useConnectivity } from "@/services/connectivity";
import { useLanguage } from "@/services/language";
import type { PartnerRole } from "@/services/partnerOnboarding";
import type { DesignTokens } from "@/constants/tokens";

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
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const { t } = useLanguage();
  const { retry } = useConnectivity();
  const { run: retryConnection, busy: retrying } = useLockedPress(async () => {
    await retry();
  });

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
      <TopBar title={t("landing.partnerAccess")} fallbackRoute="/(tabs)" />
      <View style={styles.content}>
        <View style={styles.iconBox}>
          <Ionicons
            name={offline ? "wifi-outline" : "lock-closed-outline"}
            size={28}
            color={tokens.colors.textMuted}
          />
        </View>
        <AppText variant="sectionTitle" weight="semibold">
          {offline
            ? t("connectivity.unavailable")
            : t("landing.accountRequired")}
        </AppText>
        <View style={styles.infoCard} accessibilityRole="alert">
          <AppText variant="bodyCompact" style={{ color: tokens.colors.text }}>
            {offline
              ? t("connectivity.checkNetwork")
              : t("landing.verificationMessage")}
          </AppText>
        </View>
        {offline ? (
          <PrimaryButton
            label={retrying ? t("connectivity.reconnecting") : t("connectivity.retry")}
            onPress={() => void retryConnection()}
            loading={retrying}
            disabled={retrying}
            fullWidth
            icon={
              !retrying ? (
                <Ionicons
                  name="refresh-outline"
                  size={19}
                  color={tokens.colors.onPrimary}
                />
              ) : undefined
            }
          />
        ) : (
          <>
            <PrimaryButton
              label={t("landing.startVerification")}
              onPress={() => openPathway("online")}
              fullWidth
              icon={
                <Ionicons
                  name="scan-outline"
                  size={19}
                  color={tokens.colors.onPrimary}
                />
              }
            />
            <SecondaryButton
              label={t("landing.officeVerification")}
              onPress={() => openPathway("office")}
              fullWidth
              icon={
                <Ionicons
                  name="business-outline"
                  size={19}
                  color={tokens.colors.text}
                />
              }
            />
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: tokens.colors.background },
    content: {
      flex: 1,
      justifyContent: "center",
      paddingHorizontal: tokens.spacing.screen,
      gap: tokens.spacing.md,
    },
    iconBox: {
      width: 64,
      height: 64,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: tokens.radii.card,
      backgroundColor: tokens.colors.primarySoft,
    },
    infoCard: {
      padding: tokens.spacing.md,
      borderRadius: tokens.radii.card,
      borderWidth: 1,
      borderColor: tokens.colors.primary,
      backgroundColor: tokens.colors.primarySoft,
    },
  });
