import { StatusBar } from "expo-status-bar";
import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText, Divider, Skeleton, Switch, Toast, TopBar } from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import {
  loadNotificationPreferences,
  saveNotificationPreferences,
  type NotificationPreferences,
} from "@/components/account/accountStorage";
import type { DesignTokens } from "@/constants/tokens";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";

export default function NotificationsScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPreferences>({
    tripUpdates: true,
    offers: false,
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void loadNotificationPreferences()
      .then((loaded) => {
        if (active) setPrefs(loaded);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const toggle = async (key: keyof NotificationPreferences, value: boolean) => {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    setSaving(true);
    setErrorMsg(null);
    try {
      await saveNotificationPreferences(next);
      selectionHaptic();
    } catch {
      setErrorMsg(tt("account.preferenceSaveError", "Could not save notification preferences."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title={tt("ui.notifications.title")} fallbackRoute="/(tabs)/account" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {loading ? (
          <View style={styles.skeletonWrap}>
            <Skeleton width="100%" height={56} />
            <Skeleton width="100%" height={56} />
          </View>
        ) : (
          <>
            <Switch
              label={tt("ui.notifications.tripUpdates")}
              subtitle={tt("ui.notifications.tripUpdatesHint")}
              value={prefs.tripUpdates}
              disabled={saving}
              onValueChange={(value) => void toggle("tripUpdates", value)}
            />
            <Divider />
            <Switch
              label={tt("ui.notifications.offers")}
              subtitle={tt("ui.notifications.offersHint")}
              value={prefs.offers}
              disabled={saving}
              onValueChange={(value) => void toggle("offers", value)}
            />
            <Divider />
            <AppText variant="caption" tone="muted" style={styles.note}>
              {tt("ui.notifications.deviceNote")}
            </AppText>
          </>
        )}
      </ScrollView>
      {errorMsg ? (
        <View pointerEvents="none" style={styles.toastWrap}>
          <Toast message={errorMsg} tone="danger" />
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
      gap: tokens.spacing.xs,
    },
    skeletonWrap: {
      gap: tokens.spacing.sm,
    },
    note: {
      paddingTop: tokens.spacing.sm,
    },
    toastWrap: {
      position: "absolute",
      left: tokens.spacing.screen,
      right: tokens.spacing.screen,
      bottom: tokens.spacing.lg,
    },
  });
