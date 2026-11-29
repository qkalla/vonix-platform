import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  AppText,
  Divider,
  ErrorState,
  SectionHeader,
  Skeleton,
  TopBar,
  formatCurrencyAMD,
} from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import type { DesignTokens } from "@/constants/tokens";
import { useAppTheme } from "@/services/theme";
import { getVonixCoinWallet, type VonixCoinWallet } from "@/services/vonixApi";

export default function WalletScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [wallet, setWallet] = useState<VonixCoinWallet | null>(null);

  const loadWallet = useCallback(async () => {
    setError(false);
    try {
      const data = await getVonixCoinWallet();
      setWallet(data);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void getVonixCoinWallet()
      .then((data) => {
        if (active) setWallet(data);
      })
      .catch(() => {
        if (active) setError(true);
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
      <TopBar title={tt("ui.wallet.title")} fallbackRoute="/(tabs)/account" />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.skeletonWrap}>
            <Skeleton width="60%" height={36} />
            <Skeleton width="100%" height={20} />
          </View>
        ) : error ? (
          <ErrorState
            title={tt("ui.wallet.title")}
            description={tt("account.genericError", "Could not load your wallet balance.")}
            retryLabel={tt("ui.common.retry")}
            onRetry={() => {
              setLoading(true);
              void loadWallet();
            }}
          />
        ) : (
          <>
            <View style={styles.balanceSection}>
              <AppText variant="caption" tone="muted">
                {tt("ui.wallet.balance")}
              </AppText>
              <AppText variant="screenTitle" weight="semibold" tabular>
                {formatCurrencyAMD(wallet?.balanceCoins ?? 0)}
              </AppText>
              {wallet?.expiryPolicy ? (
                <AppText variant="caption" tone="muted">
                  {wallet.expiryPolicy}
                </AppText>
              ) : null}
            </View>
            <Divider />
            <View style={styles.section}>
              <SectionHeader title={tt("ui.wallet.promoTitle")} />
              <AppText variant="bodyCompact" tone="muted">
                {tt("ui.wallet.promoUnavailable")}
              </AppText>
            </View>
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
      paddingTop: tokens.spacing.lg,
      paddingBottom: tokens.spacing.xxl,
      gap: tokens.spacing.lg,
    },
    skeletonWrap: {
      gap: tokens.spacing.sm,
    },
    balanceSection: {
      gap: tokens.spacing.xs,
    },
    section: {
      gap: tokens.spacing.xs,
    },
  });
