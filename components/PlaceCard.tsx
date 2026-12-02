import React, { useState } from "react";
import { Modal, Pressable, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { AppText } from "@/components/ui/primitives";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";

export type PlaceCardTarget = "origin" | "destination" | "stop";

export type PlaceCardCandidate = {
  coordinate: { lat: number; lng: number };
  description: string | null;
  resolving: boolean;
};

/**
 * Tap-to-place card: confirms the detected address for the pin the user just
 * dropped and lets them commit it as pickup, drop-off or a stop.
 */
/**
 * Tap-to-place card. The address is the real reverse-geocoded description for
 * the pin the user pressed; nothing is graded or invented. While the geocoder
 * is still running it says so and disables confirming.
 */
export function PlaceCard({
  visible,
  place,
  target,
  allowStop = false,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  place: PlaceCardCandidate | null;
  target: PlaceCardTarget;
  allowStop?: boolean;
  onConfirm: (target: PlaceCardTarget, entranceNote: string) => void;
  onClose: () => void;
}) {
  const tokens = useTokens();
  const { t } = useLanguage();
  const [chosen, setChosen] = useState<PlaceCardTarget | null>(null);
  const [entranceNote, setEntranceNote] = useState("");
  const activeTarget = chosen ?? target;
  const resolving = Boolean(place?.resolving);
  const headline = place?.description?.split(",")[0]?.trim() || t("search.mapPoint");
  const detail = place?.description
    ?? (place ? `${place.coordinate.lat.toFixed(5)}, ${place.coordinate.lng.toFixed(5)}` : "");

  const allOptions: { id: PlaceCardTarget; label: string; icon: React.ComponentProps<typeof Ionicons>["name"] }[] = [
    { id: "origin", label: "Set Pickup", icon: "navigate-outline" },
    { id: "destination", label: "Set Drop-off", icon: "flag-outline" },
    { id: "stop", label: "Add stop", icon: "add-circle-outline" },
  ];
  const options = allOptions.filter((option) => allowStop || option.id !== "stop");

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <Pressable accessibilityLabel="Close place card" onPress={onClose} style={[styles.backdrop, { backgroundColor: tokens.colors.scrim }]} />
      <View style={[styles.card, { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.divider }]}>
        <View style={styles.header}>
          <View style={styles.copy}>
            <AppText variant="cardTitleCompact" weight="semibold" numberOfLines={1}>
              {headline}
            </AppText>
            <AppText variant="caption" tone="muted" numberOfLines={2}>
              {resolving ? "Finding the address…" : detail}
            </AppText>
          </View>
          <Pressable accessibilityLabel="Close place card" onPress={onClose} hitSlop={10}>
            <Ionicons name="close" size={20} color={tokens.colors.textMuted} />
          </Pressable>
        </View>
        <View style={styles.options}>
          {options.map((option) => {
            const active = activeTarget === option.id;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setChosen(option.id)}
                style={[
                  styles.option,
                  {
                    borderColor: active ? tokens.colors.blue : tokens.colors.divider,
                    backgroundColor: active ? tokens.colors.blueSoft : tokens.colors.surface,
                  },
                ]}
              >
                <Ionicons name={option.icon} size={16} color={active ? tokens.colors.blue : tokens.colors.textMuted} />
                <AppText
                  variant="captionSmall"
                  weight="medium"
                  style={{ color: active ? tokens.colors.blue : tokens.colors.text }}
                >
                  {option.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
        <TextInput
          accessibilityLabel="Entrance note"
          onChangeText={setEntranceNote}
          placeholder="Entrance note (optional)"
          placeholderTextColor={tokens.colors.textMuted}
          style={[
            styles.noteInput,
            { borderColor: tokens.colors.divider, color: tokens.colors.text, backgroundColor: tokens.colors.surfaceMuted },
          ]}
          value={entranceNote}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: resolving || !place }}
          disabled={resolving || !place}
          onPress={() => onConfirm(activeTarget, entranceNote.trim())}
          style={[styles.confirm, { backgroundColor: resolving || !place ? tokens.colors.disabled : tokens.colors.blue }]}
        >
          <AppText variant="label" weight="semibold" style={{ color: tokens.colors.onPrimary }}>
            {options.find((option) => option.id === activeTarget)?.label ?? "Set location"}
          </AppText>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill },
  card: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 32,
    gap: 12,
    padding: 16,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
  },
  header: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  copy: { flex: 1, gap: 2 },
  options: { flexDirection: "row", gap: 8 },
  option: {
    flex: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  noteInput: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    fontSize: 14,
  },
  confirm: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
  },
});
