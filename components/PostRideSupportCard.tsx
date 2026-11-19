import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Theme } from "@/constants/Theme";
import { selectionHaptic } from "@/services/haptics";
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
        <Ionicons name="chatbubble-ellipses-outline" size={18} color="#0066FF" />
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
        <Ionicons name="close" size={16} color={Theme.colors.muted} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: 18,
    marginBottom: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: "#111111",
    borderWidth: 1,
    borderColor: "#222222",
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "#0A1F3D",
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1 },
  title: { fontSize: 13, fontWeight: "600", color: "#FFFFFF" },
  sub: { fontSize: 11, color: "#999999", marginTop: 2 },
  helpBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9,
    backgroundColor: "#0066FF",
  },
  helpBtnText: { fontSize: 12, fontWeight: "700", color: "#FFFFFF" },
  dismissBtn: { padding: 4 },
});
