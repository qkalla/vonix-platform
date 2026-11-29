import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { AppText, ListRow, TopBar } from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import { useLockedPress } from "@/components/useLockedPress";
import type { DesignTokens } from "@/constants/tokens";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";
import { AIAssistantSheet } from "@/components/AIAssistantSheet";
import { useLanguage } from "@/services/language";

export default function AssistScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();
  const { language } = useLanguage();
  const router = useRouter();
  const [visible, setVisible] = useState(true);
  const { run: openAssistant } = useLockedPress(() => {
    selectionHaptic();
    setVisible(true);
  });

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title={tt("ui.help.title")} fallbackRoute="/(tabs)/account" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tt("ui.help.chatButton")}
          onPress={() => void openAssistant()}
          style={styles.hero}
        >
          <Ionicons name="sparkles-outline" size={24} color={tokens.colors.primary} />
          <View style={styles.heroCopy}>
            <AppText variant="body" weight="semibold">
              {tt("ui.help.chatButton")}
            </AppText>
            <AppText variant="caption" tone="muted">
              {tt("ui.help.contactEmail")}
            </AppText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={tokens.colors.textSubtle} />
        </Pressable>

        <ListRow
          icon="chatbubbles-outline"
          title={tt("ui.help.contactEmail")}
          onPress={() => router.push("/support" as never)}
          showDivider
        />
      </ScrollView>
      <AIAssistantSheet
        visible={visible}
        initialLanguage={language}
        onClose={() => {
          setVisible(false);
          router.back();
        }}
        onStageItems={async (result) => {
          setVisible(false);
          router.push({
            pathname: "/services/food",
            params: { assistantResult: JSON.stringify(result) },
          });
        }}
        onProceedToCheckout={() => {
          setVisible(false);
          router.push("/services/food");
        }}
      />
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: tokens.colors.background },
    content: {
      paddingHorizontal: tokens.spacing.screen,
      paddingTop: tokens.spacing.lg,
      paddingBottom: tokens.spacing.xxl,
      gap: tokens.spacing.md,
    },
    hero: {
      minHeight: 72,
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.md,
      padding: tokens.spacing.md,
      borderRadius: tokens.radii.card,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    heroCopy: { flex: 1, gap: 2 },
  });
