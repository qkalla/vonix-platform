import { StatusBar } from "expo-status-bar";
import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText, Divider, TabBar, TopBar } from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import type { DesignTokens } from "@/constants/tokens";
import { useAppTheme } from "@/services/theme";

export default function LegalScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();
  const [tab, setTab] = useState<"privacy" | "terms">("privacy");

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title={tt("ui.legal.title")} fallbackRoute="/(tabs)/account" />
      <TabBar
        activeKey={tab}
        onChange={(key) => setTab(key as "privacy" | "terms")}
        tabs={[
          { key: "privacy", label: tt("ui.legal.privacyTab") },
          { key: "terms", label: tt("ui.legal.termsTab") },
        ]}
      />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {tab === "privacy" ? (
          <View style={styles.section}>
            <AppText variant="sectionTitle" weight="semibold">
              {tt("account.privacy", "Privacy information")}
            </AppText>
            <AppText variant="body" tone="muted">
              {tt(
                "account.privacyDescription",
                "Saved places, search history, appearance, and trip history are stored on your device. Coordinates and order details are sent to Vonix services only when you request a ride or delivery.",
              )}
            </AppText>
          </View>
        ) : (
          <View style={styles.section}>
            <AppText variant="sectionTitle" weight="semibold">
              {tt("account.terms", "Service and fare information")}
            </AppText>
            <AppText variant="body" tone="muted">
              {tt(
                "account.termsDescription",
                "Route estimates and order totals are supplied by Vonix services. Confirmed fares, availability, and delivery fulfillment are determined by dispatch when you place a request.",
              )}
            </AppText>
          </View>
        )}
        <Divider />
        <AppText variant="caption" tone="muted">
          {tt(
            "account.legalNotice",
            "This summary is informational and accompanies Vonix’s official terms and privacy policy.",
          )}
        </AppText>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: tokens.colors.background,
    },
    content: {
      paddingHorizontal: tokens.spacing.screen,
      paddingTop: tokens.spacing.lg,
      paddingBottom: tokens.spacing.xxl,
      gap: tokens.spacing.lg,
    },
    section: {
      gap: tokens.spacing.sm,
    },
  });
