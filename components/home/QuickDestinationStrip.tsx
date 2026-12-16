import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import type { SavedPlace } from "@/services/savedPlaces";

export type QuickDestination = {
  id: string;
  label: string;
  /** Icon shown in the chip; falls back to a pin for user-saved places. */
  icon: keyof typeof Ionicons.glyphMap;
  place: SavedPlace["place"];
  isSaved: boolean;
};

const HOME_ICON: keyof typeof Ionicons.glyphMap = "home-outline";
const WORK_ICON: keyof typeof Ionicons.glyphMap = "briefcase-outline";
const AIRPORT_ICON: keyof typeof Ionicons.glyphMap = "airplane-outline";
const PIN_ICON: keyof typeof Ionicons.glyphMap = "location-outline";

function iconForLabel(label: string): keyof typeof Ionicons.glyphMap {
  const normalized = label.trim().toLowerCase();
  if (normalized === "home" || normalized === "տուն" || normalized === "дом") return HOME_ICON;
  if (normalized === "work" || normalized === "աշխատանք" || normalized === "работа") return WORK_ICON;
  if (
    normalized.includes("airport") ||
    normalized.includes("օդանավ") ||
    normalized.includes("аэропорт") ||
    normalized.includes("evn") ||
    normalized.includes("zvartnots") ||
    normalized.includes("զվարթնոց")
  ) {
    return AIRPORT_ICON;
  }
  return PIN_ICON;
}

/**
 * Builds the quick-destination row from the user's REAL saved places only —
 * no synthetic Food/Market/Cargo shortcuts. Order: Home, Work, EVN Airport
 * first (when present), then any other saved places, deduped by id.
 */
export function buildQuickDestinations(places: SavedPlace[]): QuickDestination[] {
  const known: QuickDestination[] = [];
  const others: QuickDestination[] = [];
  const seen = new Set<string>();
  for (const place of places) {
    if (seen.has(place.id)) continue;
    seen.add(place.id);
    const icon = iconForLabel(place.label);
    const destination: QuickDestination = {
      id: place.id,
      label: place.label.trim(),
      icon,
      place: place.place,
      isSaved: true,
    };
    if (icon !== PIN_ICON) known.push(destination);
    else others.push(destination);
  }
  const rank = (d: QuickDestination) =>
    d.icon === HOME_ICON ? 0 : d.icon === WORK_ICON ? 1 : 2;
  known.sort((a, b) => rank(a) - rank(b));
  return [...known, ...others];
}

export function QuickDestinationStrip({
  destinations,
  onSelect,
}: {
  destinations: QuickDestination[];
  onSelect: (destination: QuickDestination) => void;
}) {
  const tokens = useTokens();
  const styles = createStyles(tokens);

  if (destinations.length === 0) return null;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      accessibilityRole="list"
    >
      {destinations.map((destination) => (
        <TapScale
          key={destination.id}
          accessibilityRole="button"
          accessibilityLabel={destination.label}
          onPress={() => onSelect(destination)}
          style={styles.chip}
        >
          <View style={styles.iconWrap}>
            <Ionicons name={destination.icon} size={16} color={tokens.colors.textMuted} />
          </View>
          <Text numberOfLines={1} style={styles.label}>
            {destination.label}
          </Text>
        </TapScale>
      ))}
    </ScrollView>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    row: {
      paddingVertical: tokens.spacing.xxs,
      gap: tokens.spacing.xs,
    },
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
      minHeight: 40,
      maxWidth: 180,
      paddingHorizontal: tokens.spacing.sm,
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.surface,
      borderWidth: 1,
      borderColor: tokens.colors.border,
    },
    iconWrap: {
      width: 26,
      height: 26,
      borderRadius: 13,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: tokens.colors.surfaceMuted,
    },
    label: {
      flexShrink: 1,
      color: tokens.colors.text,
      fontSize: tokens.typography.captionSmall.fontSize,
      fontWeight: "600",
    },
  });
