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
  icon: number;
  /** Per-tile artwork box — lets hero renders (car) breathe larger. */
  imageSize?: number;
  /** Uniform zoom for the compact-row artwork (asset padding differs per render). */
  compactZoom?: number;
  /** Optional floating offer pill (e.g. "-20%", "0 ֏"). */
  offerPill?: string;
};

const CATEGORIES: readonly HomeServiceCategory[] = [
  {
    id: "ride",
    labelKey: "home.cat.ride",
    icon: require("@/assets/3d/ride_start.png"),
    imageSize: 128,
  },
  {
    id: "food",
    labelKey: "home.cat.food",
    icon: require("@/assets/images/resturent.png"),
    imageSize: 112,
    offerPill: "-20%",
  },
  {
    id: "cargo",
    labelKey: "home.cat.cargo",
    icon: require("@/assets/3d/cargo_xl_van_cutout.png"),
    imageSize: 128,
    compactZoom: 1.22,
  },
  {
    id: "market",
    labelKey: "home.cat.market",
    icon: require("@/assets/categories/food/hub_groceries.png"),
    imageSize: 108,
    offerPill: "-15%",
  },
  {
    id: "delivery",
    labelKey: "home.cat.delivery",
    icon: require("@/assets/3d/delivery_moped.png"),
    imageSize: 120,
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
      toValue: 0.96,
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
            colors={["rgba(255,255,255,0.10)", "transparent"]}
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
              variant === "wide" ? styles.categoryImageWide : styles.categoryImageCompact,
              variant === "compact" && category.compactZoom
                ? { transform: [{ scale: category.compactZoom }] }
                : null,
            ]}
          />
          {category.offerPill && (
            <View style={styles.offerPill}>
              <Text style={styles.offerPillText}>{category.offerPill}</Text>
            </View>
          )}
        </View>
        <View style={[styles.copy, variant === "wide" ? styles.copyWide : styles.copyCompact]}>
          <Text
            variant="cardTitleCompact"
            weight="semibold"
            numberOfLines={1}
            style={[styles.title, variant === "wide" ? styles.titleWide : styles.titleCompact, { color: tokens.colors.text }]}
          >
            {t(category.labelKey)}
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
      height: 180,
    },
    touchWrapCompact: {
      height: 140,
    },
    cardBase: {
      position: "relative",
      overflow: "hidden",
      flex: 1,
    },
    card: {
      flex: 1,
      flexDirection: "column",
      justifyContent: "space-between",
    },
    cardWide: {
      height: 180,
      borderRadius: 24,
      padding: 14,
      backgroundColor: tokens.darkMode ? "#1A1C20" : "#FFFFFF",
      borderTopColor: tokens.darkMode ? "transparent" : "#FFFFFF",
      borderTopWidth: 1,
      shadowColor: tokens.colors.textMuted,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.08,
      shadowRadius: 14,
      elevation: 4,
    },
    cardCompact: {
      height: 140,
      borderRadius: 20,
      paddingTop: 10,
      paddingBottom: 10,
      paddingHorizontal: 8,
      alignItems: "center",
      backgroundColor: tokens.darkMode ? "#1A1C20" : "#F8F9FA",
      borderTopColor: tokens.darkMode ? "transparent" : "#FFFFFF",
      borderTopWidth: 1,
      shadowColor: tokens.colors.textMuted,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.07,
      shadowRadius: 10,
      elevation: 3,
    },
    specularRim: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      height: 1,
      zIndex: 2,
    },
    imageLayer: {
      position: "relative",
      alignItems: "center",
      justifyContent: "center",
      zIndex: 1,
    },
    imageLayerWide: {
      height: 118,
    },
    imageLayerCompact: {
      height: 86,
    },
    categoryImage: {
      width: 66,
      height: 66,
    },
    categoryImageWide: {
      width: 148,
      height: 118,
    },
    categoryImageCompact: {
      width: 86,
      height: 80,
    },
    offerPill: {
      position: "absolute",
      top: 8,
      right: 8,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 12,
      backgroundColor: "#10B981",
    },
    offerPillText: {
      color: "#FFFFFF",
      fontSize: 11,
      fontWeight: "700",
    },
    copy: {
      justifyContent: "flex-end",
    },
    copyWide: {
      minHeight: 24,
    },
    copyCompact: {
      minHeight: 20,
      alignItems: "center",
    },
    title: {
      fontSize: tokens.typography.cardTitleCompact.fontSize,
      lineHeight: tokens.typography.cardTitleCompact.lineHeight,
    },
    titleWide: {
      fontSize: 16,
      fontWeight: "700",
      letterSpacing: -0.2,
    },
    titleCompact: {
      fontSize: 13,
      fontWeight: "700",
    },
  });
}

export { CATEGORIES };
