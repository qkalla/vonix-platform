import React, { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppText, PrimaryButton, SecondaryButton } from "@/components/ui";
import { Theme } from "@/constants/Theme";
import {
  getAnnouncements,
  onAppConfigChange,
  type AppAnnouncement,
} from "@/services/promotions";
import { useAppTheme } from "@/services/theme";
import { IS_BUSINESS_APP } from "@/services/appVariant";

const IMPRESSION_KEY = "vonix.announcements.impressions.v1";
const MAX_SHOWN = 3;

async function bumpImpression(id: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(IMPRESSION_KEY);
    const counts: Record<string, number> = raw ? JSON.parse(raw) : {};
    counts[id] = (counts[id] ?? 0) + 1;
    await AsyncStorage.setItem(IMPRESSION_KEY, JSON.stringify(counts));
  } catch {
    // Best-effort frequency capping.
  }
}

async function getImpressionCount(id: string): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(IMPRESSION_KEY);
    if (!raw) return 0;
    const counts: Record<string, number> = JSON.parse(raw);
    return counts[id] ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Scheduled marketing popups from the dashboard. Shows at most one POPUP per
 * app session, respects per-announcement frequencyCap, and deep-links via
 * ctaRoute when tapped.
 */
export function AnnouncementPopup() {
  const { darkMode } = useAppTheme();
  const router = useRouter();
  const [current, setCurrent] = useState<AppAnnouncement | null>(null);
  const [shownIds, setShownIds] = useState<Set<string>>(new Set());

  const pickNext = useCallback(async () => {
    if (IS_BUSINESS_APP) return;
    const popups = getAnnouncements("POPUP");
    for (const popup of popups) {
      if (shownIds.has(popup.id)) continue;
      const count = await getImpressionCount(popup.id);
      const cap = popup.frequencyCap && popup.frequencyCap > 0 ? popup.frequencyCap : MAX_SHOWN;
      if (count >= cap) continue;
      setCurrent(popup);
      setShownIds((prev) => new Set(prev).add(popup.id));
      void bumpImpression(popup.id);
      return;
    }
  }, [shownIds]);

  useEffect(() => {
    if (IS_BUSINESS_APP) return;
    const timer = setTimeout(() => void pickNext(), 0);
    const unsubscribe = onAppConfigChange(() => {
      setCurrent(null);
      void pickNext();
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [pickNext]);

  if (IS_BUSINESS_APP || !current) return null;

  const accent = darkMode ? "#3b82f6" : "#2563eb";
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <View style={styles.scrim} pointerEvents="auto" />
      <View
        style={[
          styles.card,
          {
            backgroundColor: darkMode ? Theme.colors.surface : "#ffffff",
            borderColor: darkMode ? "#2a3140" : "#1e293b",
          },
        ]}
      >
        <AppText variant="cardTitle">{current.title}</AppText>
        <AppText variant="body" tone="muted" style={styles.body}>
          {current.body}
        </AppText>
        <View style={styles.actions}>
          <SecondaryButton
            label="Close"
            onPress={() => setCurrent(null)}
          />
          {current.ctaRoute ? (
            <PrimaryButton
              label={current.ctaLabel || "Open"}
              onPress={() => {
                const route = current.ctaRoute;
                setCurrent(null);
                if (route) router.push(route as never);
              }}
            />
          ) : null}
        </View>
        <View style={[styles.accentBar, { backgroundColor: accent }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(5,8,15,0.45)",
  },
  card: {
    position: "absolute",
    left: 20,
    right: 20,
    top: "30%",
    borderRadius: 18,
    borderWidth: 2,
    padding: 20,
    gap: 10,
    overflow: "hidden",
    boxShadow: "4px 4px 0 rgba(0,0,0,0.35)",
  },
  body: { lineHeight: 20 },
  actions: { flexDirection: "row", gap: 10, marginTop: 4 },
  accentBar: { position: "absolute", left: 0, right: 0, bottom: 0, height: 4 },
});
