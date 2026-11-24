import { StatusBar } from "expo-status-bar";
import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  AppText,
  Divider,
  ListRow,
  Skeleton,
  TopBar,
} from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import type { DesignTokens } from "@/constants/tokens";
import { getApiAccessToken } from "@/services/api";
import { useAppTheme } from "@/services/theme";

export default function SecurityScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();

  const [loading, setLoading] = useState(true);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let active = true;
    void getApiAccessToken()
      .then((token) => {
        if (active) setSignedIn(Boolean(token));
      })
      .catch(() => {
        if (active) setSignedIn(false);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title={tt("ui.security.title")} fallbackRoute="/(tabs)/account" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {loading ? (
          <View style={styles.skeletonWrap}>
            <Skeleton width="100%" height={56} />
            <Skeleton width="100%" height={56} />
          </View>
        ) : (
          <>
            <ListRow
              icon="call-outline"
              title={tt("ui.security.phoneMethod")}
              badge={{
                label: signedIn
                  ? tt("ui.security.connected")
                  : tt("ui.security.notConnected"),
                tone: signedIn ? "success" : "neutral",
              }}
              showChevron={false}
              showDivider
            />
            <ListRow
              icon="key-outline"
              title={tt("ui.security.localStorage")}
              subtitle={tt("ui.security.localStorageBody")}
              showChevron={false}
            />
            <Divider />
            <AppText variant="caption" tone="muted" style={styles.note}>
              {tt(
                "account.privacyDescription",
                "Credentials and session tokens are stored in platform keychain storage.",
              )}
            </AppText>
          </>
        )}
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
      paddingTop: tokens.spacing.md,
      paddingBottom: tokens.spacing.xxl,
      gap: tokens.spacing.sm,
    },
    skeletonWrap: {
      gap: tokens.spacing.sm,
    },
    note: {
      paddingTop: tokens.spacing.xs,
    },
  });
