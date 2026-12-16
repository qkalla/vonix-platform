import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useCallback } from "react";
import { Image, StyleSheet, View } from "react-native";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";

export type HomeServiceCategoryId = "food" | "ride" | "market" | "cargo" | "delivery";

type HomeServiceCategory = {
  id: HomeServiceCategoryId;
  labelKey: string;
  icon: number;
};

const TOP_CATEGORIES: readonly HomeServiceCategory[] = [
  {
    id: "food",
    labelKey: "home.cat.food",
    icon: require("@/assets/images/resturent.png"),
  },
  {
    id: "ride",
    labelKey: "home.cat.ride",
    icon: require("@/assets/3d/ride_start.png"),
  },
];

const BOTTOM_CATEGORIES: readonly HomeServiceCategory[] = [
  {
    id: "market",
    labelKey: "home.cat.market",
    icon: require("@/assets/categories/food/hub_groceries.png"),
  },
  {
    id: "cargo",
    labelKey: "home.cat.cargo",
    icon: require("@/assets/3d/cargo_xl_van_cutout.png"),
  },
  {
    id: "delivery",
    labelKey: "home.cat.delivery",
    icon: require("@/assets/3d/delivery_moped.png"),
  },
];

type Props = {
  /** Category id -> navigation handler, owned by the home screen container. */
  onPress: (categoryId: HomeServiceCategoryId) => void;
};

export function ServicesGrid({ onPress }: Props) {
  const tokens = useTokens();
  const styles = createStyles(tokens);

  const handlePress = useCallback(
    (categoryId: HomeServiceCategoryId) => {
      selectionHaptic();
      onPress(categoryId);
    },
    [onPress],
  );

  return (
    <View style={styles.grid}>
      <View style={styles.row}>
        {TOP_CATEGORIES.map((category) => (
          <LargeCategoryCard
            key={category.id}
            category={category}
            tokens={tokens}
            styles={styles}
            onPress={handlePress}
          />
        ))}
      </View>
      <View style={styles.row}>
        {BOTTOM_CATEGORIES.map((category) => (
          <CompactCategoryCard
            key={category.id}
            category={category}
            tokens={tokens}
            styles={styles}
            onPress={handlePress}
          />
        ))}
      </View>
    </View>
  );
}

type CardProps = {
  category: HomeServiceCategory;
  tokens: DesignTokens;
  styles: ReturnType<typeof createStyles>;
  onPress: (categoryId: HomeServiceCategoryId) => void;
};

function LargeCategoryCard({ category, tokens, styles, onPress }: CardProps) {
  const { t } = useLanguage();
  const label = t(category.labelKey);

  return (
    <TapScale
      accessibilityLabel={label}
      onPress={() => onPress(category.id)}
      scaleTo={0.97}
      style={styles.touchWrap}
    >
      <View
        style={[
          styles.largeCard,
          {
            backgroundColor: tokens.colors.surfaceMuted,
            borderColor: tokens.colors.border,
          },
        ]}
      >
        <View style={styles.largeCopy}>
          <Text
            variant="cardTitle"
            weight="bold"
            numberOfLines={1}
            style={{ color: tokens.colors.text }}
          >
            {label}
          </Text>
        </View>
        <View style={styles.largeImageWrap}>
          <Image
            source={category.icon}
            resizeMode="contain"
            style={styles.largeImage}
          />
        </View>
      </View>
    </TapScale>
  );
}

function CompactCategoryCard({ category, tokens, styles, onPress }: CardProps) {
  const { t } = useLanguage();
  const label = t(category.labelKey);

  return (
    <TapScale
      accessibilityLabel={label}
      onPress={() => onPress(category.id)}
      scaleTo={0.97}
      style={styles.touchWrap}
    >
      <View
        style={[
          styles.compactCard,
          {
            backgroundColor: tokens.colors.surfaceMuted,
            borderColor: tokens.colors.border,
          },
        ]}
      >
        <View style={styles.compactImageWrap}>
          <Image
            source={category.icon}
            resizeMode="contain"
            style={styles.compactImage}
          />
        </View>
        <View style={styles.compactCopy}>
          <Text
            variant="cardTitleCompact"
            weight="bold"
            numberOfLines={1}
            style={[styles.compactTitle, { color: tokens.colors.text }]}
          >
            {label}
          </Text>
        </View>
      </View>
    </TapScale>
  );
}

function createStyles(tokens: DesignTokens) {
  return StyleSheet.create({
    grid: {
      gap: tokens.spacing.xs,
    },
    row: {
      flexDirection: "row",
      gap: tokens.spacing.xs,
    },
    touchWrap: {
      flex: 1,
    },
    largeCard: {
      height: 152,
      borderRadius: tokens.radii.card,
      borderWidth: 1,
      paddingHorizontal: tokens.spacing.sm,
      paddingVertical: tokens.spacing.sm,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      overflow: "hidden",
    },
    largeCopy: {
      flex: 1,
      justifyContent: "center",
    },
    largeImageWrap: {
      width: 118,
      height: 104,
      alignItems: "center",
      justifyContent: "center",
    },
    largeImage: {
      width: 115,
      height: 102,
    },
    compactCard: {
      height: 136,
      borderRadius: tokens.radii.card,
      borderWidth: 1,
      paddingHorizontal: tokens.spacing.xs,
      paddingVertical: tokens.spacing.sm,
      alignItems: "center",
      justifyContent: "space-between",
      overflow: "hidden",
    },
    compactImageWrap: {
      height: 82,
      width: "100%",
      alignItems: "center",
      justifyContent: "center",
    },
    compactImage: {
      width: 91,
      height: 76,
    },
    compactCopy: {
      alignItems: "center",
      width: "100%",
    },
    compactTitle: {
      fontSize: 14,
      lineHeight: 18,
      textAlign: "center",
    },
  });
}
