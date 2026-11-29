import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useCallback, useState, type ComponentProps } from "react";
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

export type HomeServiceCategoryId = "ride" | "food" | "delivery" | "market";

type HomeServiceCategory = {
  id: HomeServiceCategoryId;
  labelKey: string;
  subtitleKey: string;
  icon: number; // Metro require() of a local image asset
  iconName: ComponentProps<typeof Ionicons>["name"];
  accent: string;
};

const CATEGORIES: readonly HomeServiceCategory[] = [
  {
    id: "ride",
    labelKey: "home.cat.ride",
    subtitleKey: "home.catSub.ride",
    icon: require("@/assets/3d/ride_start.png"),
    iconName: "car-outline",
    accent: "#0066FF",
  },
  {
    id: "food",
    labelKey: "home.cat.food",
    subtitleKey: "home.catSub.food",
    icon: require("@/assets/3d/food_ramen.png"),
    iconName: "restaurant-outline",
    accent: "#D34252",
  },
  {
    id: "delivery",
    labelKey: "home.cat.delivery",
    subtitleKey: "home.catSub.delivery",
    icon: require("@/assets/3d/delivery_moped.png"),
    iconName: "rocket-outline",
    accent: "#15803D",
  },
  {
    id: "market",
    labelKey: "home.cat.market",
    subtitleKey: "home.catSub.market",
    icon: require("@/assets/categories/food/hub_groceries.png"),
    iconName: "basket-outline",
    accent: "#7C3AED",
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

  return (
    <View style={styles.grid}>
      {CATEGORIES.map((category) => (
        <CategoryCard
          key={category.id}
          category={category}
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
      style={styles.touchWrap}
    >
      <Animated.View
        style={[
          styles.cardBase,
          { transform: [{ scale }] },
          {
            backgroundColor: tokens.colors.surface,
            borderColor: darkMode ? tokens.colors.border : tokens.colors.border,
            ...createElevatedShadow(tokens.colors.shadow),
            ...border,
          },
          styles.card,
        ]}
      >
        {/* Specular top rim — the "3D" specular highlight on a physical tile. */}
        <LinearGradient
          colors={[
            darkMode ? "rgba(255,255,255,0.18)" : "rgba(255,255,255,0.42)",
            "transparent",
          ]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={styles.specularRim}
        />
        <View style={styles.imageLayer}>
          <Image source={category.icon} resizeMode="contain" style={styles.categoryImage} />
          <View style={styles.badgeWrap}>
            <View style={[styles.badge, { backgroundColor: category.accent }]} />
          </View>
        </View>
        <View style={styles.copy}>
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
          <Ionicons
            name={category.iconName}
            size={16}
            color={tokens.colors.textSubtle}
            style={styles.icon}
          />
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
    cardBase: {
      position: "relative",
      overflow: "hidden",
      borderRadius: CadreTokens.radiusCard,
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
