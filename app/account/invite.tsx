import { StatusBar } from "expo-status-bar";
import React, { useMemo } from "react";
import { ScrollView, Share, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { EmptyState, PrimaryButton, TopBar } from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import type { DesignTokens } from "@/constants/tokens";
import { useAppTheme } from "@/services/theme";

export default function InviteFriendsScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();

  const handleShare = async () => {
    try {
      await Share.share({
        message: "Try Vonix for rides, delivery, food, and everyday orders: https://vonixride.live",
      });
    } catch {
      // user cancelled share sheet
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title={tt("ui.invite.title")} fallbackRoute="/(tabs)/account" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <EmptyState
          icon="gift-outline"
          title={tt("ui.invite.headline")}
          description={tt("ui.invite.body")}
          action={
            <PrimaryButton label={tt("ui.invite.share")} onPress={handleShare} />
          }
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
      flexGrow: 1,
      justifyContent: "center",
      paddingHorizontal: tokens.spacing.screen,
      paddingBottom: tokens.spacing.xxl,
    },
  });
