import { StatusBar } from "expo-status-bar";
import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useDispatch } from "react-redux";
import {
  AppText,
  DangerButton,
  Dialog,
  SecondaryButton,
  TopBar,
  useLockedNavigation,
} from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import { clearCustomerSessionAndLocalData } from "@/components/account/accountStorage";
import type { DesignTokens } from "@/constants/tokens";
import { useAppTheme } from "@/services/theme";
import type { AppDispatch } from "@/store/store";
import { resetBooking } from "@/store/vonixSlices";

export default function DeleteAccountScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();
  const { push, replace } = useLockedNavigation();
  const dispatch = useDispatch<AppDispatch>();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleConfirmDelete = async () => {
    setBusy(true);
    try {
      await clearCustomerSessionAndLocalData(true);
      dispatch(resetBooking());
      setConfirmOpen(false);
      replace("/(tabs)/account" as never);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title={tt("ui.delete.title")} fallbackRoute="/(tabs)/account" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.copy}>
          <AppText variant="sectionTitle" weight="semibold">
            {tt("ui.delete.headline")}
          </AppText>
          <AppText variant="body" tone="muted">
            {tt("ui.delete.body")}
          </AppText>
        </View>
        <View style={styles.actions}>
          <DangerButton
            label={tt("ui.delete.confirmButton")}
            fullWidth
            onPress={() => setConfirmOpen(true)}
          />
          <SecondaryButton
            label={tt("ui.help.chatButton")}
            fullWidth
            onPress={() => push("/support" as never)}
          />
        </View>
      </ScrollView>

      <Dialog
        visible={confirmOpen}
        title={tt("ui.delete.dialogTitle")}
        description={tt("ui.delete.dialogBody")}
        onClose={() => setConfirmOpen(false)}
        secondaryAction={{
          label: tt("ui.common.cancel"),
          onPress: () => setConfirmOpen(false),
        }}
        primaryAction={{
          label: tt("ui.account.deleteAccount"),
          tone: "danger",
          loading: busy,
          onPress: handleConfirmDelete,
        }}
      />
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
      gap: tokens.spacing.xl,
    },
    copy: {
      gap: tokens.spacing.sm,
    },
    actions: {
      gap: tokens.spacing.sm,
    },
  });
