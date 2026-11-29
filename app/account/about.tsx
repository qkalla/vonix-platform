import Constants from "expo-constants";
import { StatusBar } from "expo-status-bar";
import React, { useMemo } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText, Divider, ListRow, TopBar } from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import { VonixLogo } from "@/components/VonixLogo";
import type { DesignTokens } from "@/constants/tokens";
import { useAppTheme } from "@/services/theme";

export default function AboutScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();
  const version = Constants.expoConfig?.version ?? "1.0.0";

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title={tt("ui.about.title")} fallbackRoute="/(tabs)/account" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.brandHeader}>
          <VonixLogo size={42} showWordmark />
          <AppText variant="bodyCompact" tone="muted" style={styles.subtitle}>
            {tt("ui.about.platform")}
          </AppText>
        </View>
        <Divider />
        <ListRow
          icon="information-circle-outline"
          title={tt("ui.about.version")}
          value={version}
          showChevron={false}
          showDivider
        />
        <ListRow
          icon="globe-outline"
          title="Region"
          value="Armenia"
          showChevron={false}
        />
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
      gap: tokens.spacing.md,
    },
    brandHeader: {
      alignItems: "flex-start",
      gap: tokens.spacing.sm,
      paddingVertical: tokens.spacing.sm,
    },
    subtitle: {
      maxWidth: 320,
    },
  });
