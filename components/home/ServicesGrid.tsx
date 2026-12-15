import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { Ionicons } from "@expo/vector-icons";
import { useCallback } from "react";
import { Image, StyleSheet, View } from "react-native";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";

export type HomeServiceCategoryId = "ride" | "delivery" | "cargo" | "schedule" | "food" | "market";

type HomeServiceCategory = {
  id: HomeServiceCategoryId;
  labelKey: string;
  subtitle: string;
  icon?: number;
  ionicon?: React.ComponentProps<typeof Ionicons>["name"];
};

const CATEGORIES: readonly HomeServiceCategory[] = [
  {
    id: "ride",
    labelKey: "home.cat.ride",
    subtitle: "Let's get moving",
    icon: require("@/assets/3d/ride_start.png"),
  },
  {
    id: "delivery",
    labelKey: "home.cat.delivery",
    subtitle: "4 min away",
    icon: require("@/assets/3d/delivery_moped.png"),
  },
  {
    id: "cargo",
    labelKey: "home.cat.cargo",
    subtitle: "Fast van delivery",
    icon: require("@/assets/3d/cargo_xl_van_cutout.png"),
  },
  {
    id: "schedule",
    labelKey: "home.schedule",
    subtitle: "Book ahead",
    ionicon: "calendar-outline",
  },
  {
    id: "food",
    labelKey: "home.cat.food",
    subtitle: "Quick delivery",
    icon: require("@/assets/images/resturent.png"),
  },
  {
    id: "market",
    labelKey: "home.cat.market",
    subtitle: "Groceries & more",
    icon: require("@/assets/categories/food/hub_groceries.png"),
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

  const row1 = CATEGORIES.slice(0, 3);
  const row2 = CATEGORIES.slice(3, 6);

  return (
    <View style={styles.grid}>
      <View style={styles.row}>
        {row1.map((category) => (
          <CategoryCard
            key={category.id}
            category={category}
            tokens={tokens}
            styles={styles}
            onPress={handlePress}
          />
        ))}
      </View>
      <View style={styles.row}>
        {row2.map((category) => (
          <CategoryCard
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

type CategoryCardProps = {
  category: HomeServiceCategory;
  tokens: DesignTokens;
  styles: ReturnType<typeof createStyles>;
  onPress: (categoryId: HomeServiceCategoryId) => void;
};

function CategoryCard({
  category,
  tokens,
  styles,
  onPress,
}: CategoryCardProps) {
  const { t } = useLanguage();
  const label = category.id === "schedule" ? "Schedule" : t(category.labelKey);

  return (
    <TapScale
      accessibilityLabel={label}
      onPress={() => onPress(category.id)}
      scaleTo={0.97}
      style={styles.touchWrap}
    >
      <View
        style={[
          styles.card,
          {
            backgroundColor: tokens.colors.surfaceMuted,
            borderColor: tokens.colors.border,
          },
        ]}
      >
        <View style={styles.imageLayer}>
          {category.icon ? (
            <Image
              source={category.icon}
              resizeMode="contain"
              style={styles.categoryImage}
            />
          ) : (
            <Ionicons
              name={category.ionicon ?? "calendar-outline"}
              size={34}
              color={tokens.colors.primary}
            />
          )}
        </View>
        <View style={styles.copy}>
          <Text
            variant="cardTitleCompact"
            weight="semibold"
            numberOfLines={1}
            style={[styles.title, { color: tokens.colors.text }]}
          >
            {label}
          </Text>
          <Text
            variant="captionSmall"
            numberOfLines={1}
            style={[styles.subtitle, { color: tokens.colors.textMuted }]}
          >
            {category.subtitle}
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
    card: {
      height: 118,
      borderRadius: tokens.radii.inner,
      borderWidth: 1,
      paddingHorizontal: tokens.spacing.xs,
      paddingVertical: tokens.spacing.sm,
      alignItems: "center",
      justifyContent: "space-between",
      overflow: "hidden",
    },
    imageLayer: {
      height: 54,
      width: "100%",
      alignItems: "center",
      justifyContent: "center",
    },
    categoryImage: {
      width: 64,
      height: 50,
    },
    copy: {
      alignItems: "center",
      gap: 2,
      width: "100%",
    },
    title: {
      fontSize: 13,
      lineHeight: 16,
      textAlign: "center",
    },
    subtitle: {
      fontSize: 11,
      lineHeight: 14,
      textAlign: "center",
    },
  });
}
