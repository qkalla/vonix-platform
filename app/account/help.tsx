import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import React, { useMemo, useState } from "react";
import { Linking, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSelector } from "react-redux";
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
import { selectTripHistory } from "@/store/vonixSlices";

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
  const tripHistory = useSelector(selectTripHistory);
  const latestTrip = tripHistory[0] ?? null;
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showFaq, setShowFaq] = useState(false);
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
      <TopBar title="Support" fallbackRoute="/(tabs)/account" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <SectionHeader title="Help with a journey" style={styles.sectionHeader} />
        <View style={[styles.groupCard, { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border }]}>
          <View style={styles.tripHeader}>
            <View style={[styles.avatarCircle, { backgroundColor: tokens.colors.surfaceMuted }]}>
              <AppText variant="label" weight="bold" style={{ color: tokens.colors.text }}>
                VN
              </AppText>
            </View>
            <View style={styles.tripMeta}>
              <AppText variant="cardTitleCompact" weight="semibold" style={{ color: tokens.colors.text }}>
                {latestTrip ? "Recent trip" : "VONIX Ride"}
              </AppText>
              <AppText variant="captionSmall" style={{ color: tokens.colors.textMuted }}>
                {latestTrip?.completedAt ? new Date(latestTrip.completedAt).toLocaleString() : "Yerevan"}
              </AppText>
            </View>
            {latestTrip?.fareAmd ? (
              <AppText variant="label" weight="semibold" tabular style={{ color: tokens.colors.text }}>
                {`${latestTrip.fareAmd.toLocaleString()} AMD`}
              </AppText>
            ) : null}
          </View>

          <View style={[styles.recentRideInner, { backgroundColor: tokens.colors.surfaceMuted, borderColor: tokens.colors.border }]}>
            <AppText variant="captionSmall" weight="semibold" style={styles.recentRideTag}>
              RECENT RIDE
            </AppText>
            <View style={styles.routeTrack}>
              <View style={styles.trackColumn}>
                <View style={[styles.dotOrigin, { backgroundColor: tokens.colors.ink }]} />
                <View style={[styles.trackLine, { backgroundColor: tokens.colors.border }]} />
                <View style={[styles.dotDest, { backgroundColor: tokens.colors.ink }]} />
              </View>
              <View style={styles.routeLabels}>
                <AppText variant="caption" numberOfLines={1} style={{ color: tokens.colors.text }}>
                  {latestTrip?.origin?.description || "Republic Square"}
                </AppText>
                <AppText variant="caption" numberOfLines={1} style={{ color: tokens.colors.text }}>
                  {latestTrip?.destination?.description || "Cascade Complex"}
                </AppText>
              </View>
            </View>
          </View>

          <Divider />
          <ListRow
            title="Issue with the recent trip"
            onPress={() => push("/support" as never)}
            showDivider
          />
          <ListRow
            title="Issue with another trip"
            onPress={() => push("/(tabs)/activity" as never)}
          />
        </View>

        <SectionHeader title="Support" style={styles.sectionHeader} />
        <View style={[styles.groupCard, { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border }]}>
          <ListRow
            title="Account"
            onPress={() => push("/account/profile" as never)}
            showDivider
          />
          <ListRow
            title="Payments & Pricing"
            onPress={() => push("/account/payments" as never)}
            showDivider
          />
          <ListRow
            title="Using VONIX"
            onPress={() => setShowFaq((prev) => !prev)}
          />
        </View>

        {showFaq ? (
          <View style={[styles.groupCard, { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border }]}>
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
                      <AppText variant="caption" tone="muted">
                        {item.answer}
                      </AppText>
                    </View>
                  ) : null}
                  {idx < FAQ_ITEMS.length - 1 ? <Divider /> : null}
                </React.Fragment>
              );
            })}
          </View>
        ) : null}

        <SectionHeader title="Conversations" style={styles.sectionHeader} />
        <View style={[styles.groupCard, { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border }]}>
          <ListRow
            title="Your conversations"
            onPress={() => push("/support" as never)}
          />
        </View>

        {validSupportEmail || validSupportUrl ? (
          <View style={[styles.groupCard, { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border }]}>
            <ListRow
              icon="mail-outline"
              title={tt("ui.help.contactEmail")}
              subtitle={validSupportEmail || validSupportUrl}
              onPress={openContact}
            />
          </View>
        ) : null}

        <View style={styles.ctaWrap}>
          <PrimaryButton
            label={tt("ui.help.chatButton")}
            fullWidth
            onPress={() => push("/support" as never)}
          />
        </View>
      </ScrollView>
      <Toast visible={Boolean(toast)} message={toast ?? ""} />
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: tokens.colors.surfaceMuted },
    content: { paddingBottom: tokens.spacing.xl, gap: tokens.spacing.xs },
    sectionHeader: { paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm },
    groupCard: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    tripHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.sm,
      paddingHorizontal: tokens.spacing.md,
      paddingTop: tokens.spacing.md,
      paddingBottom: tokens.spacing.sm,
    },
    avatarCircle: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
    },
    tripMeta: { flex: 1, gap: 2 },
    recentRideInner: {
      marginHorizontal: tokens.spacing.md,
      marginBottom: tokens.spacing.md,
      padding: tokens.spacing.sm,
      borderRadius: tokens.radii.inner,
      borderWidth: 1,
      gap: tokens.spacing.xs,
    },
    recentRideTag: {
      letterSpacing: 0.6,
      color: tokens.colors.textMuted,
    },
    routeTrack: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.sm,
    },
    trackColumn: {
      alignItems: "center",
      width: 12,
      gap: 2,
    },
    dotOrigin: { width: 7, height: 7, borderRadius: 4 },
    trackLine: { width: 1.5, height: 14 },
    dotDest: { width: 7, height: 7, borderRadius: 2 },
    routeLabels: { flex: 1, gap: 6 },
    answerWrap: {
      paddingHorizontal: tokens.spacing.md,
      paddingBottom: tokens.spacing.md,
    },
    ctaWrap: {
      paddingHorizontal: tokens.spacing.md,
      paddingTop: tokens.spacing.md,
    },
  });
