import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import {
  loadVoiceSettings,
  saveVoiceSettings,
  speakTestPhrase,
  VOICE_LANGUAGES,
  VOICE_TEST_SCENARIOS,
  type VoiceGender,
  type VoiceLanguage,
  type VoiceSettings,
} from "@/services/navigationVoice";
import { selectionHaptic } from "@/services/haptics";
import { playVonixOrderChime } from "@/services/orderChime";
import { useAppTheme } from "@/services/theme";

const TEST_LABELS: Record<string, string> = {
  turn: "Turn / Bridge",
  roundabout: "Roundabout",
  arrivedPickup: "Arrived at pickup",
  tripCompleted: "Trip completed",
  newOrder: "New order",
  orderCancelled: "Order cancelled",
};

const LANGUAGE_LABELS: Record<VoiceLanguage, string> = {
  en: "English",
  ru: "Русский",
  hy: "Հայերեն",
  fr: "Français",
};

export function NavigationVoiceSettings() {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [settings, setSettings] = useState<VoiceSettings | null>(null);

  useEffect(() => {
    void loadVoiceSettings().then(setSettings);
  }, []);

  if (!settings) return null;

  const update = (patch: Partial<VoiceSettings>) => {
    selectionHaptic();
    const next = { ...settings, ...patch };
    setSettings(next);
    void saveVoiceSettings(next);
  };

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Ionicons name="volume-high-outline" size={18} color={tokens.colors.blue} />
        <Text style={styles.title}>Navigation voice</Text>
      </View>
      <View style={styles.row}>
        {VOICE_LANGUAGES.map((language) => (
          <TouchableOpacity
            key={language}
            accessibilityRole="button"
            onPress={() => update({ language })}
            style={[
              styles.chip,
              settings.language === language && styles.chipActive,
            ]}
          >
            <Text
              style={[
                styles.chipText,
                settings.language === language && styles.chipTextActive,
              ]}
            >
              {LANGUAGE_LABELS[language]}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={styles.row}>
        {(["female", "male"] as VoiceGender[]).map((gender) => (
          <TouchableOpacity
            key={gender}
            accessibilityRole="button"
            onPress={() => update({ gender })}
            style={[
              styles.chip,
              settings.gender === gender && styles.chipActive,
            ]}
          >
            <Ionicons
              name={gender === "female" ? "woman-outline" : "man-outline"}
              size={14}
              color={
                settings.gender === gender
                  ? tokens.colors.onPrimary
                  : tokens.colors.muted
              }
            />
            <Text
              style={[
                styles.chipText,
                settings.gender === gender && styles.chipTextActive,
              ]}
            >
              {gender === "female" ? "Female" : "Male"}
            </Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => update({ muted: !settings.muted })}
          style={[
            styles.chip,
            settings.muted && styles.chipActive,
          ]}
        >
          <Ionicons
            name={settings.muted ? "volume-mute-outline" : "volume-high-outline"}
            size={14}
            color={settings.muted ? tokens.colors.onPrimary : tokens.colors.muted}
          />
          <Text
            style={[
              styles.chipText,
              settings.muted && styles.chipTextActive,
            ]}
          >
            {settings.muted ? "Muted" : "Voice on"}
          </Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Test Vonix order sound"
        onPress={() => {
          selectionHaptic();
          playVonixOrderChime();
        }}
        style={styles.chimeTestChip}
      >
        <Ionicons name="musical-notes-outline" size={14} color={tokens.colors.blue} />
        <Text style={styles.chimeTestText}>Test Vonix Order Sound</Text>
      </TouchableOpacity>
      <View style={styles.testHeader}>
        <Ionicons name="play-circle-outline" size={14} color={tokens.colors.muted} />
        <Text style={styles.testTitle}>Test sound</Text>
      </View>
      <View style={styles.row}>
        {VOICE_TEST_SCENARIOS.map((scenario) => (
          <TouchableOpacity
            key={scenario.id}
            accessibilityRole="button"
            accessibilityLabel={`Test ${scenario.id} voice prompt`}
            onPress={() => {
              selectionHaptic();
              void speakTestPhrase(scenario.kind, scenario.distanceMeters, {
                exit: scenario.exit,
              });
            }}
            style={styles.testChip}
          >
            <Ionicons name="volume-high" size={13} color={tokens.colors.blue} />
            <Text style={styles.testChipText}>{TEST_LABELS[scenario.id]}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  card: {
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
    padding: tokens.spacing.md,
    gap: tokens.spacing.sm,
    ...tokens.shadows.floating,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
  },
  title: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  row: { flexDirection: "row", flexWrap: "wrap", gap: tokens.spacing.xs },
  chip: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.pill,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.background,
  },
  chipActive: { backgroundColor: tokens.colors.blue, borderColor: tokens.colors.blue },
  chipText: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  chipTextActive: { color: tokens.colors.onPrimary },
  chimeTestChip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: tokens.spacing.xs,
    minHeight: tokens.sizes.touchTarget,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.pill,
    borderWidth: 1,
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.background,
  },
  chimeTestText: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  testHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
  },
  testTitle: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  testChip: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.pill,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.background,
  },
  testChipText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
});
