import { AppText as Text } from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { Ionicons } from "@expo/vector-icons";
import { useRouter, type Href } from "expo-router";
import React from "react";
import { ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";

export type CommerceVertical = "restaurants" | "markets" | "pharmacy" | "shops";

/**
 * Uber Eats-style service switcher pinned to the top of every commerce hub.
 * Renders as one horizontal pill rail; the active vertical is highlighted in
 * Vonix Royal Blue. Navigation only — all hub state stays in the screen.
 */
export function CommerceServiceSwitcher({
  active,
}: {
  active: CommerceVertical;
}) {
  const { t } = useLanguage();
  const tokens = useTokens();
  const router = useRouter();
  const styles = createStyles(tokens);

  const items: {
    id: CommerceVertical;
    labelKey: string;
    icon: keyof typeof Ionicons.glyphMap;
    route: Href;
  }[] = [
    {
      id: "restaurants",
      labelKey: "mealsHub.restaurants",
      icon: "restaurant-outline",
      route: "/services/restaurants" as Href,
    },
    {
      id: "markets",
      labelKey: "food.marketsTitle",
      icon: "basket-outline",
      route: "/services/markets" as Href,
    },
    {
      id: "pharmacy",
      labelKey: "market.cat.pharmacy",
      icon: "medkit-outline",
      route: "/services/pharmacy" as Href,
    },
    {
      id: "shops",
      labelKey: "home.shops",
      icon: "bag-handle-outline",
      route: "/services/shops" as Href,
    },
  ];

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.rail}
      accessibilityRole="tablist"
    >
      {items.map((item) => {
        const selected = item.id === active;
        return (
          <TouchableOpacity
            key={item.id}
            accessibilityRole="tab"
            accessibilityLabel={t(item.labelKey)}
            accessibilityState={{ selected }}
            activeOpacity={0.85}
            onPress={() => {
              if (selected) return;
              selectionHaptic();
              router.push(item.route);
            }}
            style={[
              styles.pill,
              selected ? styles.pillActive : styles.pillIdle,
            ]}
          >
            <Ionicons
              name={item.icon}
              size={15}
              color={selected ? tokens.colors.onPrimary : tokens.colors.textMuted}
            />
            <Text
              numberOfLines={1}
              style={[
                styles.pillLabel,
                selected ? styles.pillLabelActive : undefined,
              ]}
            >
              {t(item.labelKey)}
            </Text>
          </TouchableOpacity>
        );
      })}
      <View style={styles.endSpacer} />
    </ScrollView>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) =>
  StyleSheet.create({
    rail: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingVertical: 6,
    },
    pill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      height: 36,
      paddingHorizontal: 14,
      borderRadius: 999,
    },
    pillIdle: {
      backgroundColor: tokens.colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
    },
    pillActive: {
      backgroundColor: tokens.colors.primary,
    },
    pillLabel: {
      color: tokens.colors.textMuted,
      fontSize: 13,
      fontWeight: "600",
    },
    pillLabelActive: {
      color: tokens.colors.onPrimary,
    },
    endSpacer: {
      width: 4,
    },
  });
