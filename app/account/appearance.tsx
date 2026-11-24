import { StatusBar } from "expo-status-bar";
import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText, Divider, Radio, Toast, TopBar } from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import type { DesignTokens } from "@/constants/tokens";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme, type AppearanceMode } from "@/services/theme";

export default function AppearanceScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { appearance, darkMode, setAppearance } = useAppTheme();
  const { tt } = useUiText();
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const options: readonly { value: AppearanceMode; label: string }[] = [
    { value: "light", label: tt("ui.appearance.light") },
    { value: "dark", label: tt("ui.appearance.dark") },
    { value: "system", label: tt("ui.appearance.system") },
  ];

  const handleSelect = async (mode: AppearanceMode) => {
    if (saving) return;
    setSaving(true);
    setErrorMessage(null);
    try {
      await setAppearance(mode);
      selectionHaptic();
    } catch {
      setErrorMessage(tt("account.appearanceSaveError", "Could not update appearance."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title={tt("ui.appearance.title")} fallbackRoute="/(tabs)/account" />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <AppText variant="bodyCompact" tone="muted" style={styles.subtitle}>
          {tt("ui.appearance.subtitle")}
        </AppText>
        <View accessibilityRole="radiogroup">
          {options.map((option, index) => (
            <React.Fragment key={option.value}>
              <Radio
                label={option.label}
                selected={appearance === option.value}
                disabled={saving}
                onPress={() => handleSelect(option.value)}
              />
              {index < options.length - 1 ? <Divider /> : null}
            </React.Fragment>
          ))}
        </View>
      </ScrollView>
      {errorMessage ? (
        <View pointerEvents="none" style={styles.toastWrap}>
          <Toast message={errorMessage} tone="danger" />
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
      paddingTop: tokens.spacing.md,
      paddingBottom: tokens.spacing.xxl,
      gap: tokens.spacing.sm,
    },
    subtitle: {
      marginBottom: tokens.spacing.xs,
    },
    toastWrap: {
      position: "absolute",
      left: tokens.spacing.screen,
      right: tokens.spacing.screen,
      bottom: tokens.spacing.lg,
    },
  });
