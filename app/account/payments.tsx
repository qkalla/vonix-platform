import { StatusBar } from "expo-status-bar";
import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText, Divider, Radio, Skeleton, TopBar } from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import type { DesignTokens } from "@/constants/tokens";
import { selectionHaptic } from "@/services/haptics";
import {
  getStoredPaymentMethod,
  setStoredPaymentMethod,
  type PaymentMethodChoice,
} from "@/services/paymentMethod";
import { useAppTheme } from "@/services/theme";

export default function PaymentMethodsScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();

  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<PaymentMethodChoice>("cash");

  useEffect(() => {
    let active = true;
    void getStoredPaymentMethod()
      .then((method) => {
        if (active) setSelected(method === "card" ? "cash" : method);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const choose = async (method: PaymentMethodChoice) => {
    setSelected(method);
    await setStoredPaymentMethod(method);
    selectionHaptic();
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title={tt("ui.payments.title")} fallbackRoute="/(tabs)/account" />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.skeletonWrap}>
            <Skeleton width="100%" height={56} />
            <Skeleton width="100%" height={56} />
          </View>
        ) : (
          <>
            <View accessibilityRole="radiogroup">
              <Radio
                label={tt("ui.payments.cash")}
                subtitle={tt("ui.payments.cashSubtitle")}
                selected={selected === "cash"}
                onPress={() => void choose("cash")}
              />
              <Divider />
              <Radio
                label={tt("ui.payments.business")}
                subtitle={tt("ui.payments.businessSubtitle")}
                selected={selected === "business"}
                onPress={() => void choose("business")}
              />
            </View>
            <Divider />
            <AppText variant="caption" tone="muted" style={styles.note}>
              {tt("ui.payments.cardsUnavailable")}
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
      gap: tokens.spacing.md,
    },
    skeletonWrap: {
      gap: tokens.spacing.sm,
    },
    note: {
      paddingTop: tokens.spacing.xs,
    },
  });
