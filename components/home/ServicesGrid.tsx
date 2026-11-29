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
    imageSize: 92,
  },
  {
    id: "cargo",
    labelKey: "home.cat.cargo",
    subtitleKey: "home.catSub.cargo",
    icon: require("@/assets/3d/cargo_xl_van_cutout.png"),
    imageSize: 84,
  },
  {
    id: "food",
    labelKey: "home.cat.food",
    subtitleKey: "home.catSub.food",
    icon: require("@/assets/3d/food_pizza.png"),
    imageSize: 78,
  },
  {
    id: "market",
    labelKey: "home.cat.market",
    subtitleKey: "home.catSub.market",
    icon: require("@/assets/categories/food/hub_groceries.png"),
    imageSize: 72,
  },
  {
    id: "delivery",
    labelKey: "home.cat.delivery",
    subtitleKey: "home.catSub.delivery",
    icon: require("@/assets/3d/delivery_moped.png"),
    imageSize: 80,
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

  const grid = CATEGORIES.map((category, index) => ({
    category,
    fullWidth: index === CATEGORIES.length - 1,
  }));

  return (
    <View style={styles.grid}>
      {grid.map(({ category, fullWidth }) => (
        <CategoryCard
          key={category.id}
          category={category}
          fullWidth={fullWidth}
          tokens={tokens}
          styles={styles}
          onPress={handlePress}
        />
      ))}
    </View>
  );
}

type CategoryCardProps = {
  category: HomeServiceCategory;
  fullWidth: boolean;
  tokens: DesignTokens;
  styles: ReturnType<typeof createStyles>;
  onPress: (categoryId: HomeServiceCategoryId) => void;
};

function CategoryCard({
  category,
  fullWidth,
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
      style={[styles.touchWrap, fullWidth && styles.touchWrapFull]}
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
          fullWidth && styles.cardFull,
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
        <View style={[styles.imageLayer, fullWidth && styles.imageLayerFull]}>
          <Image
            source={category.icon}
            resizeMode="contain"
            style={[
              styles.categoryImage,
              { width: category.imageSize ?? 66, height: category.imageSize ?? 66 },
              fullWidth && { width: 84, height: 84 },
            ]}
          />
        </View>
        <View style={[styles.copy, fullWidth && styles.copyFull]}>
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
      flexDirection: "row",
      flexWrap: "wrap",
      gap: tokens.spacing.sm,
      justifyContent: "space-between",
    },
    touchWrap: {
      width: "48%",
      aspectRatio: 1 / 1.12,
      minHeight: 164,
    },
    touchWrapFull: {
      width: "100%",
      aspectRatio: 2.6 / 1,
      minHeight: 96,
    },
    cardBase: {
      position: "relative",
      overflow: "hidden",
      borderRadius: CadreTokens.radiusCard,
      flex: 1,
    },
    card: {
      width: "48%",
      aspectRatio: 1 / 1.12,
      minHeight: 164,
      flexDirection: "column",
      justifyContent: "space-between",
      padding: tokens.spacing.md,
      gap: tokens.spacing.xs,
    },
    cardFull: {
      width: "100%",
      aspectRatio: 2.6 / 1,
      minHeight: 96,
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.md,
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
      height: 92,
      alignItems: "center",
      justifyContent: "center",
      zIndex: 1,
    },
    imageLayerFull: {
      height: "100%",
      width: 120,
    },
    categoryImage: {
      width: 66,
      height: 66,
    },
    badgeWrap: {
      position: "absolute",
      top: tokens.spacing.xs,
      right: tokens.spacing.xs,
      zIndex: 3,
    },
    badge: {
      width: 12,
      height: 12,
      borderRadius: CadreTokens.radiusPill / 4,
    },
    copy: {
      flex: 1,
      justifyContent: "flex-end",
      gap: tokens.spacing.xxs,
      paddingTop: tokens.spacing.xs,
      // Reserve room for title + subtitle on every tile so no card can
      // collapse its copy block (e.g. when artwork differs in aspect).
      minHeight: 44,
    },
    copyFull: {
      flex: 1,
      justifyContent: "center",
      paddingTop: 0,
      minHeight: 0,
    },
    title: {
      fontSize: tokens.typography.cardTitleCompact.fontSize,
      lineHeight: tokens.typography.cardTitleCompact.lineHeight,
    },
    subtitle: {
      fontSize: tokens.typography.captionSmall.fontSize,
      lineHeight: tokens.typography.captionSmall.lineHeight,
    },
    icon: {
      position: "absolute",
      top: tokens.spacing.xs,
      left: tokens.spacing.xs,
      zIndex: 3,
    },
  });
}

export { CATEGORIES };
