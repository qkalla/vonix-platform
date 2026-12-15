import { AppText as Text } from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import React from "react";
import {
  FlatList,
  Image,
  StyleSheet,
  TouchableOpacity,
  type ImageSourcePropType,
  View,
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
    <FlatList
      horizontal
      data={items}
      keyExtractor={(item) => item.id}
      showsHorizontalScrollIndicator={false}
      snapToInterval={84}
      decelerationRate="fast"
      contentContainerStyle={styles.rail}
      renderItem={({ item }) => {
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
                borderColor: "transparent",
              },
            ]}
          >
            <View
              style={[
                styles.circleWrap,
                {
                  backgroundColor: selected
                    ? tokens.colors.surface
                    : tokens.colors.surfaceMuted,
                  borderColor: selected
                    ? tokens.colors.ink
                    : tokens.colors.border,
                  borderWidth: selected ? 1.5 : 1,
                },
              ]}
            >
              <Image
                accessible={false}
                source={item.artwork}
                resizeMode="contain"
                style={styles.artwork}
              />
            </View>
            <Text
              numberOfLines={2}
              style={[
                styles.label,
                {
                  color: selected ? tokens.colors.text : tokens.colors.textMuted,
                  fontWeight: selected ? "700" : "500",
                },
              ]}
            >
              {item.label}
            </Text>
          </TouchableOpacity>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  rail: {
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  item: {
    width: 78,
    height: 102,
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 6,
    marginRight: 8,
  },
  circleWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  artwork: {
    width: 42,
    height: 42,
  },
  label: {
    width: "100%",
    height: 32,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
    textAlign: "center",
  },
  selectedUnderline: {
    width: 32,
    height: 2,
    borderRadius: 1,
  },
});
