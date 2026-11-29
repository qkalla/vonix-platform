import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { useCallback, useState, type ComponentProps } from "react";
import { Animated, StyleSheet, TouchableOpacity, View } from "react-native";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { PressTokens } from "@/constants/tokens";
import { impactHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";

export type SavedPlace = {
  id: string;
  labelKey: string;
  subtitleKey: string;
  iconName: ComponentProps<typeof Ionicons>["name"];
  accent: string;
  location: { lat: number; lng: number };
};

export const SAVED_PLACES: readonly SavedPlace[] = [
  {
    id: "home",
    labelKey: "home.saved.home",
    subtitleKey: "home.savedSub.home",
    iconName: "home-outline",
    accent: "#0066FF",
    location: { lat: 40.1792, lng: 44.4991 },
  },
  {
    id: "work",
    labelKey: "home.saved.work",
    subtitleKey: "home.savedSub.work",
    iconName: "briefcase-outline",
    accent: "#4E5D73",
    location: { lat: 40.1851, lng: 44.5128 },
  },
  {
    id: "airport",
    labelKey: "home.saved.airport",
    subtitleKey: "home.savedSub.airport",
    iconName: "airplane-outline",
    accent: "#D34252",
    location: { lat: 40.1471, lng: 44.3961 },
  },
  {
    id: "republic-square",
    labelKey: "home.saved.republic",
    subtitleKey: "home.savedSub.republic",
    iconName: "location-outline",
    accent: "#7C3AED",
    location: { lat: 40.1796, lng: 44.5132 },
  },
];

type Props = {
  /** Saved place → handler, owned by the home screen container. */
  onPress: (place: SavedPlace) => void;
};

export function SavedPlacesRow({ onPress }: Props) {
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const { t } = useLanguage();

  const handlePress = useCallback(
    (place: SavedPlace) => {
      impactHaptic();
      onPress(place);
    },
    [onPress],
  );

  return (
    <View style={styles.row}>
      <Text style={styles.sectionTitle}>{t("home.savedPlaces")}</Text>
      <View style={styles.list}>
        {SAVED_PLACES.map((place) => (
          <SavedPlaceChip
            key={place.id}
            place={place}
            tokens={tokens}
            styles={styles}
            onPress={handlePress}
          />
        ))}
      </View>
    </View>
  );
}

type SavedPlaceChipProps = {
  place: SavedPlace;
  tokens: DesignTokens;
  styles: ReturnType<typeof createStyles>;
  onPress: (place: SavedPlace) => void;
};

function SavedPlaceChip({ place, tokens, styles, onPress }: SavedPlaceChipProps) {
  const { t } = useLanguage();
  const [scale] = useState(() => new Animated.Value(1));

  const pressIn = useCallback(() => {
    Animated.spring(scale, {
      ...PressTokens.spring,
      toValue: PressTokens.scale,
      useNativeDriver: true,
    }).start();
  }, [scale]);

  const pressOut = useCallback(() => {
    Animated.spring(scale, {
      ...PressTokens.spring,
      toValue: 1,
      useNativeDriver: true,
    }).start();
  }, [scale]);

  return (
    <TouchableOpacity
      accessibilityLabel={t(place.labelKey)}
      accessibilityRole="button"
      onPress={() => onPress(place)}
      onPressIn={pressIn}
      onPressOut={pressOut}
      style={styles.place}
    >
      <Animated.View style={[styles.placeBase, { transform: [{ scale }] }]}>
        <View style={[styles.iconWrap, { backgroundColor: place.accent + "14" }]}>
          <Ionicons name={place.iconName} size={18} color={place.accent} />
        </View>
        <View style={styles.copy}>
          <Text style={[styles.title, { color: tokens.colors.text }]} numberOfLines={1}>
            {t(place.labelKey)}
          </Text>
          <Text style={[styles.subtitle, { color: tokens.colors.textMuted }]} numberOfLines={1}>
            {t(place.subtitleKey)}
          </Text>
        </View>
      </Animated.View>
    </TouchableOpacity>
  );
}

function createStyles(tokens: DesignTokens) {
  return StyleSheet.create({
    row: { gap: tokens.spacing.xs, paddingHorizontal: tokens.spacing.md },
    sectionTitle: {
      color: tokens.colors.textMuted,
      fontSize: tokens.typography.captionSmall.fontSize,
      fontWeight: "600",
    },
    list: {
      flexDirection: "row",
      gap: tokens.spacing.xs,
    },
    place: {
      width: 128,
      padding: tokens.spacing.md,
      borderRadius: tokens.radii.card,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
    },
    placeBase: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.md,
    },
    iconWrap: {
      width: 36,
      height: 36,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: tokens.radii.pill,
    },
    copy: { flex: 1, gap: tokens.spacing.xxs },
    title: {
      fontSize: tokens.typography.label.fontSize,
      fontWeight: "600",
    },
    subtitle: {
      fontSize: tokens.typography.captionSmall.fontSize,
      fontWeight: "500",
    },
  });
}
