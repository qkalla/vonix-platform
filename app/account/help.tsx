import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import React, { useMemo, useState } from "react";
import { Linking, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  AppText,
  Divider,
  ListRow,
  PrimaryButton,
  SectionHeader,
  Toast,
  TopBar,
  useLockedNavigation,
} from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import type { DesignTokens } from "@/constants/tokens";
import { useAppTheme } from "@/services/theme";

const FAQ_ITEMS = [
  {
    id: "payment",
    question: "Which payment methods are accepted?",
    answer: "Cash is supported for all rides, courier deliveries, and orders. Corporate billing is available for authorized Vonix Business accounts.",
  },
  {
    id: "cancel",
    question: "How do I cancel a ride or order?",
    answer: "Open your active trip or order screen and select Cancel. If a driver or courier is already assigned, any applicable cancellation fee notice is shown before confirming.",
  },
  {
    id: "safety",
    question: "How do trusted contacts and emergency calls work?",
    answer: "You can save trusted contacts and call Armenia emergency services (112) directly from the Safety section.",
  },
  {
    id: "language",
    question: "How do I change the app language or dark mode?",
    answer: "Open Account, then choose Language or Appearance to switch instantly between Light, Dark, or your device setting.",
  },
] as const;

const externalSupportUrl = process.env.EXPO_PUBLIC_SUPPORT_URL?.trim() ?? "";
const supportEmail = process.env.EXPO_PUBLIC_SUPPORT_EMAIL?.trim() ?? "";
const validSupportUrl = (() => {
  try {
    const parsed = new URL(externalSupportUrl);
    return parsed.protocol === "https:" ? parsed.toString() : "";
  } catch {
    return "";
  }
})();
const validSupportEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(supportEmail)
  ? supportEmail
  : "";

export default function HelpScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();
  const { push } = useLockedNavigation();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const openContact = async () => {
    const target =
      validSupportUrl ||
      (validSupportEmail ? `mailto:${encodeURIComponent(validSupportEmail)}` : "");
    if (!target) return;
    try {
      await Linking.openURL(target);
    } catch {
      setToast("Could not open support link.");
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title={tt("ui.help.title")} fallbackRoute="/(tabs)/account" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <PrimaryButton
          label={tt("ui.help.chatButton")}
          fullWidth
          onPress={() => push("/account/assist" as never)}
        />
        <ListRow
          icon="chatbubbles-outline"
          title={tt("ui.help.contactEmail")}
          onPress={() => push("/support" as never)}
          showDivider
        />

        {validSupportEmail || validSupportUrl ? (
          <ListRow
            icon="mail-outline"
            title={tt("ui.help.contactEmail")}
            subtitle={validSupportEmail || validSupportUrl}
            onPress={openContact}
            showDivider
          />
        ) : null}

        <SectionHeader title={tt("ui.help.faqTitle")} style={styles.faqHeader} />

        <View>
          {FAQ_ITEMS.map((item, idx) => {
            const expanded = expandedId === item.id;
            return (
              <React.Fragment key={item.id}>
                <ListRow
                  title={item.question}
                  showChevron={false}
                  onPress={() =>
                    setExpandedId((current) => (current === item.id ? null : item.id))
                  }
                  trailing={
                    <Ionicons
                      name={expanded ? "chevron-up" : "chevron-down"}
                      size={18}
                      color={tokens.colors.textMuted}
                    />
                  }
                />
                {expanded ? (
                  <View style={styles.answerWrap}>
                    <AppText variant="bodyCompact" tone="muted">
                      {item.answer}
                    </AppText>
                  </View>
                ) : null}
                {idx < FAQ_ITEMS.length - 1 ? <Divider /> : null}
              </React.Fragment>
            );
          })}
        </View>
      </ScrollView>
      {toast ? (
        <View pointerEvents="none" style={styles.toastWrap}>
          <Toast message={toast} tone="danger" />
        </View>
      ) : null}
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
    faqHeader: {
      marginTop: tokens.spacing.sm,
    },
    answerWrap: {
      paddingBottom: tokens.spacing.md,
    },
    toastWrap: {
      position: "absolute",
      left: tokens.spacing.screen,
      right: tokens.spacing.screen,
      bottom: tokens.spacing.lg,
    },
  });
