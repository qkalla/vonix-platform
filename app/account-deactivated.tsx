import { StatusBar } from "expo-status-bar";
import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { AppText, PrimaryButton } from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import type { DesignTokens } from "@/constants/tokens";
import { useAppTheme } from "@/services/theme";

export default function AccountDeactivatedScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();
  const router = useRouter();

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <View style={styles.body}>
        <AppText variant="screenTitle" weight="bold">
          {tt("ui.deactivated.title")}
        </AppText>
        <AppText variant="body" tone="muted">
          {tt("ui.deactivated.body")}
        </AppText>
        <PrimaryButton
          label={tt("ui.deactivated.goHome")}
          fullWidth
          onPress={() => router.replace("/(tabs)" as never)}
        />
      </View>
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: tokens.colors.background,
      justifyContent: "center",
    },
    body: {
      paddingHorizontal: tokens.spacing.screen,
      gap: tokens.spacing.lg,
    },
  });
