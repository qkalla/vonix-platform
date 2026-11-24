import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { Theme, type ThemePalette } from "@/constants/Theme";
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
  const themeColors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(themeColors);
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
        <Ionicons name="volume-high-outline" size={18} color={themeColors.blue} />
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
                  ? Theme.brand.white
                  : themeColors.muted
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
            color={settings.muted ? Theme.brand.white : themeColors.muted}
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
        <Ionicons name="musical-notes-outline" size={14} color={themeColors.blue} />
        <Text style={styles.chimeTestText}>Test Vonix Order Sound</Text>
      </TouchableOpacity>
      <View style={styles.testHeader}>
        <Ionicons name="play-circle-outline" size={14} color={themeColors.muted} />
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
            <Ionicons name="volume-high" size={13} color={themeColors.blue} />
            <Text style={styles.testChipText}>{TEST_LABELS[scenario.id]}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const createStyles = (themeColors: ThemePalette) => StyleSheet.create({
  card: {
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.white,
    padding: Theme.spacing.md,
    gap: Theme.spacing.sm,
    ...Theme.card,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xs,
  },
  title: {
    color: themeColors.text,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
  },
  row: { flexDirection: "row", flexWrap: "wrap", gap: Theme.spacing.xs },
  chip: {
    minHeight: Theme.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xs,
    paddingHorizontal: Theme.spacing.md,
    paddingVertical: Theme.spacing.xs,
    borderRadius: Theme.radii.pill,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.background,
  },
  chipActive: { backgroundColor: themeColors.blue, borderColor: themeColors.blue },
  chipText: {
    color: themeColors.muted,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
  },
  chipTextActive: { color: Theme.brand.white },
  chimeTestChip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: Theme.spacing.xs,
    minHeight: Theme.touchTarget,
    paddingHorizontal: Theme.spacing.md,
    paddingVertical: Theme.spacing.xs,
    borderRadius: Theme.radii.pill,
    borderWidth: 1,
    borderColor: themeColors.blue,
    backgroundColor: themeColors.background,
  },
  chimeTestText: {
    color: themeColors.blue,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
  },
  testHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xs,
  },
  testTitle: {
    color: themeColors.muted,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
  },
  testChip: {
    minHeight: Theme.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xs,
    paddingHorizontal: Theme.spacing.sm,
    paddingVertical: Theme.spacing.xs,
    borderRadius: Theme.radii.pill,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.background,
  },
  testChipText: {
    color: themeColors.text,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
  },
});
