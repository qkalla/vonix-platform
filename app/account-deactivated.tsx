import { StatusBar } from "expo-status-bar";
import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { AppText, PrimaryButton, SecondaryButton, TextField } from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import type { DesignTokens } from "@/constants/tokens";
import { useAppTheme } from "@/services/theme";
import { reactivateAccount } from "@/services/emailAuth";

export default function AccountDeactivatedScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();
  const router = useRouter();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = identifier.trim().length > 0 && password.length > 0 && !busy;

  const handleReactivate = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      await reactivateAccount(identifier, password);
      router.replace("/(tabs)" as never);
    } catch {
      setError(tt("ui.deactivated.reactivateFailed"));
    } finally {
      setBusy(false);
    }
  };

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
        <View style={styles.form}>
          <AppText variant="sectionTitle" weight="semibold">
            {tt("ui.deactivated.reactivateTitle")}
          </AppText>
          <TextField
            label={tt("ui.deactivated.identifierLabel")}
            value={identifier}
            onChangeText={setIdentifier}
            autoCapitalize="none"
            autoComplete="username"
            keyboardType="email-address"
          />
          <TextField
            label={tt("ui.deactivate.passwordLabel")}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="current-password"
          />
          {error ? (
            <AppText variant="caption" style={{ color: tokens.colors.danger }}>
              {error}
            </AppText>
          ) : null}
          <PrimaryButton
            label={tt("ui.deactivated.reactivateButton")}
            fullWidth
            loading={busy}
            disabled={!canSubmit}
            onPress={() => void handleReactivate()}
          />
        </View>
        <SecondaryButton
          label={tt("ui.deactivated.goHome")}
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
    form: {
      gap: tokens.spacing.md,
    },
  });
