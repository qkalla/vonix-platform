import { AppText as Text } from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import React from "react";
import {
  Image,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  type ImageSourcePropType,
} from "react-native";

export type MarketplaceCategoryItem = {
  id: string;
  label: string;
  artwork: ImageSourcePropType;
};

export function MarketplaceCategoryStrip({
  items,
  selectedId,
  onSelect,
}: {
  items: readonly MarketplaceCategoryItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const tokens = useTokens();

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.rail}
    >
      {items.map((item) => {
        const selected = selectedId === item.id;
        return (
          <TouchableOpacity
            key={item.id}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            accessibilityState={{ selected }}
            activeOpacity={0.8}
            onPress={() => onSelect(item.id)}
            style={[
              styles.item,
              {
                backgroundColor: selected
                  ? tokens.colors.primarySoft
                  : tokens.colors.surfaceMuted,
                borderColor: selected ? tokens.colors.primary : "transparent",
              },
            ]}
          >
            <Image
              accessible={false}
              source={item.artwork}
              resizeMode="contain"
              style={styles.artwork}
            />
            <Text
              numberOfLines={2}
              style={[
                styles.label,
                {
                  color: selected ? tokens.colors.primary : tokens.colors.text,
                },
              ]}
            >
              {item.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rail: {
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
  },
  item: {
    width: 86,
    height: 96,
    borderRadius: 16,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  artwork: {
    width: 54,
    height: 54,
  },
  label: {
    width: "100%",
    minHeight: 28,
    fontSize: 12,
    lineHeight: 14,
    fontWeight: "600",
    textAlign: "center",
  },
});
