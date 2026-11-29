import { AppText as Text } from "@/components/ui";
import { LinearGradient } from "expo-linear-gradient";
import { useCallback, useState } from "react";
import { Animated, Image, StyleSheet, TouchableOpacity, View } from "react-native";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import {
  PressTokens,
  CadreTokens,
  createElevatedShadow,
  specularCadre,
} from "@/constants/tokens";
import { selectionHaptic } from "@/services/haptics";

export type HomeServiceCategoryId = "ride" | "cargo" | "food" | "delivery" | "market";

type HomeServiceCategory = {
  id: HomeServiceCategoryId;
  labelKey: string;
  subtitleKey: string;
  icon: number; // Metro require() of a local image asset
  /** Per-tile artwork box — lets hero renders (car) breathe larger. */
  imageSize?: number;
};

const CATEGORIES: readonly HomeServiceCategory[] = [
  {
    id: "ride",
    labelKey: "home.cat.ride",
    subtitleKey: "home.catSub.ride",
    icon: require("@/assets/3d/ride_start.png"),
    imageSize: 115,
  },
  {
    id: "food",
    labelKey: "home.cat.food",
    subtitleKey: "home.catSub.food",
    icon: require("@/assets/3d/food_pizza.png"),
    imageSize: 98,
  },
  {
    id: "cargo",
    labelKey: "home.cat.cargo",
    subtitleKey: "home.catSub.cargo",
    icon: require("@/assets/3d/cargo_xl_van_cutout.png"),
    imageSize: 105,
  },
  {
    id: "market",
    labelKey: "home.cat.market",
    subtitleKey: "home.catSub.market",
    icon: require("@/assets/categories/food/hub_groceries.png"),
    imageSize: 90,
  },
  {
    id: "delivery",
    labelKey: "home.cat.delivery",
    subtitleKey: "home.catSub.delivery",
    icon: require("@/assets/3d/delivery_moped.png"),
    imageSize: 100,
  },
];

type Props = {
  /** Category id → navigation handler, owned by the home screen container. */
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

  // Row 1: Ride (left) + Food (right) — wide cards
  const row1 = [CATEGORIES[0], CATEGORIES[1]];
  // Row 2: Cargo (left) + Market (center) + Delivery (right) — compact cards
  const row2 = [CATEGORIES[2], CATEGORIES[3], CATEGORIES[4]];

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
            variant="wide"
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
            variant="compact"
          />
        ))}
      </View>
    </View>
  );
}

type CategoryCardProps = {
  category: HomeServiceCategory;
  variant: "wide" | "compact";
  tokens: DesignTokens;
  styles: ReturnType<typeof createStyles>;
  onPress: (categoryId: HomeServiceCategoryId) => void;
};

function CategoryCard({
  category,
  variant,
  tokens,
  styles,
  onPress,
}: CategoryCardProps) {
  const { t } = useLanguage();
  const [scale] = useState(() => new Animated.Value(1));
  const darkMode = tokens.darkMode;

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

  const border = specularCadre(darkMode);

  return (
    <TouchableOpacity
      accessibilityLabel={t(category.labelKey)}
      accessibilityRole="button"
      onPress={() => onPress(category.id)}
      onPressIn={pressIn}
      onPressOut={pressOut}
      hitSlop={8}
      style={[styles.touchWrap, variant === "wide" ? styles.touchWrapWide : styles.touchWrapCompact]}
    >
      <Animated.View
        style={[
          styles.cardBase,
          { transform: [{ scale }] },
          {
            backgroundColor: tokens.colors.surface,
            borderColor: tokens.colors.border,
            ...createElevatedShadow(tokens.colors.shadow),
            ...border,
          },
          styles.card,
          variant === "wide" ? styles.cardWide : styles.cardCompact,
        ]}
      >
        {/* Specular top rim — only in dark mode */}
        {darkMode && (
          <LinearGradient
            colors={["rgba(255,255,255,0.18)", "transparent"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={styles.specularRim}
          />
        )}
        <View style={[styles.imageLayer, variant === "wide" ? styles.imageLayerWide : styles.imageLayerCompact]}>
          <Image
            source={category.icon}
            resizeMode="contain"
            style={[
              styles.categoryImage,
              { width: category.imageSize ?? 66, height: category.imageSize ?? 66 },
            ]}
          />
        </View>
        <View style={[styles.copy, variant === "wide" ? styles.copyWide : styles.copyCompact]}>
          <Text
            variant="cardTitleCompact"
            weight="semibold"
            numberOfLines={1}
            style={[styles.title, { color: tokens.colors.text }]}
          >
            {t(category.labelKey)}
          </Text>
          <Text
            variant="captionSmall"
            weight="medium"
            numberOfLines={1}
            style={[styles.subtitle, { color: tokens.colors.textMuted }]}
          >
            {t(category.subtitleKey)}
          </Text>
        </View>
      </Animated.View>
    </TouchableOpacity>
  );
}

function createStyles(tokens: DesignTokens) {
  return StyleSheet.create({
    grid: {
      gap: tokens.spacing.sm,
    },
    row: {
      flexDirection: "row",
      gap: tokens.spacing.sm,
    },
    touchWrap: {
      flex: 1,
    },
    touchWrapWide: {
      aspectRatio: 1.4 / 1,
      minHeight: 140,
    },
    touchWrapCompact: {
      aspectRatio: 1 / 1,
      minHeight: 130,
    },
    cardBase: {
      position: "relative",
      overflow: "hidden",
      borderRadius: CadreTokens.radiusCard,
      flex: 1,
    },
    card: {
      flex: 1,
      flexDirection: "column",
      justifyContent: "space-between",
      padding: tokens.spacing.md,
      gap: tokens.spacing.xs,
    },
    cardWide: {
      aspectRatio: 1.4 / 1,
      minHeight: 140,
    },
    cardCompact: {
      aspectRatio: 1 / 1,
      minHeight: 130,
    },
    specularRim: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      height: 24,
      zIndex: 2,
    },
    imageLayer: {
      position: "relative",
      alignItems: "center",
      justifyContent: "center",
      zIndex: 1,
    },
    imageLayerWide: {
      height: 90,
    },
    imageLayerCompact: {
      height: 75,
    },
    categoryImage: {
      width: 66,
      height: 66,
    },
    copy: {
      flex: 1,
      justifyContent: "flex-end",
      gap: tokens.spacing.xxs,
      paddingTop: tokens.spacing.xs,
      minHeight: 40,
    },
    copyWide: {
      minHeight: 44,
    },
    copyCompact: {
      minHeight: 36,
    },
    title: {
      fontSize: tokens.typography.cardTitleCompact.fontSize,
      lineHeight: tokens.typography.cardTitleCompact.lineHeight,
    },
    subtitle: {
      fontSize: tokens.typography.captionSmall.fontSize,
      lineHeight: tokens.typography.captionSmall.lineHeight,
    },
  });
}

export { CATEGORIES };
