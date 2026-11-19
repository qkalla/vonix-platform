import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Theme } from "@/constants/Theme";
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
        <Ionicons name="volume-high-outline" size={18} color={Theme.colors.blue} />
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
                  ? "#FFFFFF"
                  : Theme.colors.muted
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
            color={settings.muted ? "#FFFFFF" : Theme.colors.muted}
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
        <Ionicons name="musical-notes-outline" size={14} color={Theme.colors.blue} />
        <Text style={styles.chimeTestText}>Test Vonix Order Sound</Text>
      </TouchableOpacity>
      <View style={styles.testHeader}>
        <Ionicons name="play-circle-outline" size={14} color={Theme.colors.muted} />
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
            <Ionicons name="volume-high" size={13} color={Theme.colors.blue} />
            <Text style={styles.testChipText}>{TEST_LABELS[scenario.id]}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    padding: 14,
    gap: 10,
    ...Theme.card,
  },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { color: Theme.colors.text, fontSize: 14, fontWeight: "800" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.background,
  },
  chipActive: { backgroundColor: Theme.colors.blue, borderColor: Theme.colors.blue },
  chipText: { color: Theme.colors.muted, fontSize: 12, fontWeight: "700" },
  chipTextActive: { color: "#FFFFFF" },
  chimeTestChip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Theme.colors.blue,
    backgroundColor: Theme.colors.background,
  },
  chimeTestText: { color: Theme.colors.blue, fontSize: 12, fontWeight: "800" },
  testHeader: { flexDirection: "row", alignItems: "center", gap: 6 },
  testTitle: { color: Theme.colors.muted, fontSize: 11, fontWeight: "700" },
  testChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.background,
  },
  testChipText: { color: Theme.colors.text, fontSize: 11, fontWeight: "700" },
});
