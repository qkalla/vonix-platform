import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";
import type { TripHistoryItem } from "@/type";

const EXPIRY_MS = 2 * 60 * 60 * 1000; // 2 hours post-ride
const DISMISS_PREFIX = "vonix.supportPrompt.dismissed.";

function expiryKey(requestId: string) {
  return `${DISMISS_PREFIX}${requestId}`;
}

/** Subtle post-ride "need help?" card. Shows for 2h after a completed trip,
    persists dismissal per request, deep-links into /support with order context. */
export function PostRideSupportCard({ trips }: { trips: TripHistoryItem[] }) {
  const router = useRouter();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [now, setNow] = useState(() => Date.now());

  const latest = useMemo(() => {
    const completed = trips.filter((t) => t.status === "completed" && t.completedAt);
    if (!completed.length) return null;
    return completed.reduce((a, b) =>
      Date.parse(a.completedAt) > Date.parse(b.completedAt) ? a : b,
    );
  }, [trips]);

  const expiresAt = latest ? Date.parse(latest.completedAt) + EXPIRY_MS : 0;
  const visible = Boolean(
    latest && !dismissed.has(latest.requestId) && expiresAt > now,
  );
  const latestId = latest?.requestId;

  useEffect(() => {
    if (!latestId) return;
    let alive = true;
    void AsyncStorage.getItem(expiryKey(latestId)).then((v) => {
      if (alive && v) setDismissed((s) => new Set(s).add(latestId));
    });
    return () => {
      alive = false;
    };
  }, [latestId]);

  useEffect(() => {
    if (!visible) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [visible]);

  if (!visible || !latest) return null;

  const remainingMin = Math.max(0, Math.ceil((expiresAt - now) / 60_000));
  const expiryLabel =
    remainingMin >= 60
      ? `${Math.floor(remainingMin / 60)}h ${remainingMin % 60}m`
      : `${remainingMin}m`;

  const dismiss = () => {
    selectionHaptic();
    setDismissed((s) => new Set(s).add(latest.requestId));
    void AsyncStorage.setItem(expiryKey(latest.requestId), "1");
  };

  return (
    <View style={styles.card}>
      <View style={styles.iconWrap}>
        <Ionicons name="chatbubble-ellipses-outline" size={18} color={tokens.colors.blue} />
      </View>
      <View style={styles.copy}>
        <Text style={styles.title}>We noticed your ride had an issue. Need help?</Text>
        <Text style={styles.sub}>Support card expires in {expiryLabel}</Text>
      </View>
      <TouchableOpacity
        accessibilityRole="button"
        onPress={() => {
          selectionHaptic();
          router.push({ pathname: "/support", params: { orderId: latest.requestId } });
        }}
        style={styles.helpBtn}
      >
        <Text style={styles.helpBtnText}>Get help</Text>
      </TouchableOpacity>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
        onPress={dismiss}
        hitSlop={8}
        style={styles.dismissBtn}
      >
        <Ionicons name="close" size={16} color={tokens.colors.muted} />
      </TouchableOpacity>
    </View>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    marginHorizontal: tokens.spacing.lg,
    marginBottom: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.blueSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1 },
  title: { fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight, fontWeight: "600", color: tokens.colors.text },
  sub: { fontSize: tokens.typography.captionSmall.fontSize, color: tokens.colors.muted, marginTop: tokens.spacing.xxs },
  helpBtn: {
    minHeight: tokens.sizes.touchTarget,
    paddingHorizontal: tokens.spacing.md,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  helpBtnText: { fontSize: tokens.typography.caption.fontSize, fontWeight: "600", color: tokens.colors.onPrimary },
  dismissBtn: { width: tokens.sizes.touchTarget, height: tokens.sizes.touchTarget, alignItems: "center", justifyContent: "center" },
});
