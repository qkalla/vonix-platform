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
} from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import type { DesignTokens } from "@/constants/tokens";
import { useAppTheme } from "@/services/theme";
import {
  getVonixPointsSummary,
  type VonixPointsSummary,
} from "@/services/vonixApi";

function formatCoins(coins: number): string {
  return `${coins.toLocaleString("en-US")} coins`;
}

export default function PointsScreen() {
  const tokens = useTokens();
  const { darkMode } = useAppTheme();
  const styles = useMemo(() => createStyles(tokens, darkMode), [tokens, darkMode]);
  const { tt } = useUiText();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [summary, setSummary] = useState<VonixPointsSummary | null>(null);

  const load = useCallback(async () => {
    setError(false);
    try {
      setSummary(await getVonixPointsSummary());
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void getVonixPointsSummary()
      .then((data) => {
        if (active) setSummary(data);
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

  const milestone = summary?.nextMilestone;
  const milestoneProgress = milestone
    ? Math.min(
        1,
        milestone.completedOrders / milestone.milestoneSize,
      )
    : 0;

  const steps = [
    tt(
      "ui.points.stepEarn",
      "Earn coins on every completed order — a percentage of what you pay comes back as Vonix Points.",
    ),
    tt(
      "ui.points.stepSignup",
      "New accounts start with a welcome bonus of Vonix Points, added automatically.",
    ),
    tt(
      "ui.points.stepMilestone",
      "Every completed order moves you toward the next milestone reward.",
    ),
    tt(
      "ui.points.stepRedeem",
      "Redeem points at checkout to reduce your order total — points convert to AMD off your bill.",
    ),
    tt(
      "ui.points.stepExpiry",
      "Points stay valid for a limited time after they are earned — spend them before they expire.",
    ),
  ];

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar
        title={tt("ui.points.title", "Vonix Points")}
        fallbackRoute="/(tabs)/account"
      />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.skeletonWrap}>
            <Skeleton width="60%" height={36} />
            <Skeleton width="100%" height={20} />
            <Skeleton width="100%" height={72} />
          </View>
        ) : error || !summary ? (
          <ErrorState
            title={tt("ui.points.title", "Vonix Points")}
            description={tt(
              "account.genericError",
              "Could not load your points balance.",
            )}
            retryLabel={tt("ui.common.retry")}
            onRetry={() => {
              setLoading(true);
              void load();
            }}
          />
        ) : (
          <>
            <View style={styles.heroCard}>
              <AppText variant="caption" style={{ color: "#FFFFFF" }}>
                {tt("ui.points.balance", "Your points balance")}
              </AppText>
              <AppText variant="screenTitle" weight="semibold" tabular>
                {formatCoins(summary.balanceCoins)}
              </AppText>
              <AppText variant="caption" style={{ color: "#FFFFFF" }}>
                {`Lifetime earned: ${formatCoins(summary.lifetimeEarnedCoins)}`}
              </AppText>
            </View>

            <Divider />

            <View style={styles.section}>
              <SectionHeader
                title={tt("ui.points.howTitle", "How Vonix Points work")}
              />
              {steps.map((step, index) => (
                <View key={index} style={styles.stepRow}>
                  <View style={styles.stepBadge}>
                    <AppText variant="caption" weight="semibold">
                      {index + 1}
                    </AppText>
                  </View>
                  <AppText variant="bodyCompact" tone="muted" style={styles.stepText}>
                    {step}
                  </AppText>
                </View>
              ))}
            </View>

            <Divider />

            <View style={styles.section}>
              <SectionHeader
                title={tt("ui.points.milestoneTitle", "Order milestones")}
              />
              <AppText variant="bodyCompact" tone="muted">
                {milestone
                  ? `${milestone.completedOrders % milestone.milestoneSize} of every ${milestone.milestoneSize} orders completed — ${milestone.ordersRequired} more to the next milestone.`
                  : tt("ui.points.noOrders", "Complete your first order to start earning.")}
              </AppText>
              {milestone ? (
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      { width: `${Math.round(milestoneProgress * 100)}%` },
                    ]}
                  />
                </View>
              ) : null}
            </View>

            <View style={styles.section}>
              <SectionHeader title={tt("ui.points.detailsTitle", "Details")} />
              <AppText variant="bodyCompact" tone="muted">
                {`Earn rate: ${summary.earnRatePercent}% of every completed order`}
              </AppText>
              <AppText variant="bodyCompact" tone="muted">
                {`Welcome bonus: ${formatCoins(summary.signupBonusCoins)}`}
              </AppText>
              <AppText variant="bodyCompact" tone="muted">
                {`Points expire ${summary.coinLifetimeDays} days after they are earned`}
              </AppText>
              {summary.nextExpiry ? (
                <AppText variant="bodyCompact" tone="muted">
                  {`${formatCoins(summary.nextExpiry.coins)} points expire soonest on ${
                    summary.nextExpiry.expiresAt
                      ? new Date(summary.nextExpiry.expiresAt).toLocaleDateString()
                      : "—"
                  }`}
                </AppText>
              ) : null}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens, darkMode: boolean) =>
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
    heroCard: {
      backgroundColor: darkMode ? "#1E293B" : tokens.colors.primary,
      borderRadius: tokens.radii.card,
      padding: tokens.spacing.lg,
      gap: tokens.spacing.xs,
    },
    section: {
      gap: tokens.spacing.sm,
    },
    stepRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: tokens.spacing.sm,
    },
    stepBadge: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: darkMode ? "#27272A" : tokens.colors.surfaceFill,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 1,
    },
    stepText: {
      flex: 1,
    },
    progressTrack: {
      height: 8,
      borderRadius: 4,
      backgroundColor: tokens.colors.border,
      overflow: "hidden",
      marginTop: tokens.spacing.xs,
    },
    progressFill: {
      height: "100%",
      backgroundColor: tokens.colors.accent,
      borderRadius: 4,
    },
  });
