import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Image, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { useTokens } from "@/components/ui/useTokens";
import { PressTokens } from "@/constants/tokens";
import type { PromoCode } from "@/services/promotions";
import { useLanguage } from "@/services/language";

type Props = {
  promos: PromoCode[];
  onPromoPress?: (code: string) => void;
};

export function PromoCarousel({ promos, onPromoPress }: Props) {
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const { t } = useLanguage();
  const scrollRef = useRef<ScrollView>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isUserInteracting, setIsUserInteracting] = useState(false);
  const autoScrollTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const CARD_WIDTH = 260;
  const CARD_GAP = 12;
  const AUTO_SCROLL_INTERVAL = 3000;

  const scrollToIndex = useCallback(
    (index: number) => {
      if (!scrollRef.current || promos.length === 0) return;
      const x = index * (CARD_WIDTH + CARD_GAP);
      scrollRef.current.scrollTo({ x, animated: true });
      setCurrentIndex(index);
    },
    [promos.length]
  );

  useEffect(() => {
    if (promos.length <= 1 || isUserInteracting) {
      if (autoScrollTimer.current) {
        clearInterval(autoScrollTimer.current);
        autoScrollTimer.current = null;
      }
      return;
    }

    autoScrollTimer.current = setInterval(() => {
      setCurrentIndex((prev) => {
        const next = (prev + 1) % promos.length;
        scrollToIndex(next);
        return next;
      });
    }, AUTO_SCROLL_INTERVAL);

    return () => {
      if (autoScrollTimer.current) {
        clearInterval(autoScrollTimer.current);
        autoScrollTimer.current = null;
      }
    };
  }, [promos.length, isUserInteracting, scrollToIndex]);

  const handleScrollBeginDrag = useCallback(() => {
    setIsUserInteracting(true);
  }, []);

  const handleScrollEndDrag = useCallback(() => {
    // Resume auto-scroll after a short delay
    setTimeout(() => setIsUserInteracting(false), 2000);
  }, []);

  const handleScroll = useCallback(
    (event: any) => {
      const x = event.nativeEvent.contentOffset.x;
      const index = Math.round(x / (CARD_WIDTH + CARD_GAP));
      if (index !== currentIndex && index >= 0 && index < promos.length) {
        setCurrentIndex(index);
      }
    },
    [currentIndex, promos.length]
  );

  if (promos.length === 0) return null;

  return (
    <View style={styles.container}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        onScrollBeginDrag={handleScrollBeginDrag}
        onScrollEndDrag={handleScrollEndDrag}
        onMomentumScrollEnd={handleScrollEndDrag}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        decelerationRate="fast"
        snapToInterval={CARD_WIDTH + CARD_GAP}
        snapToAlignment="start"
      >
        {promos.map((promo, index) => (
          <PromoCard
            key={promo.code}
            promo={promo}
            index={index}
            isActive={index === currentIndex}
            onPress={() => onPromoPress?.(promo.code)}
            tokens={tokens}
            styles={styles}
          />
        ))}
      </ScrollView>
      {promos.length > 1 && (
        <View style={styles.dotsContainer}>
          {promos.map((_, index) => (
            <View
              key={index}
              style={[
                styles.dot,
                index === currentIndex && styles.dotActive,
              ]}
            />
          ))}
        </View>
      )}
    </View>
  );
}

type PromoCardProps = {
  promo: PromoCode;
  index: number;
  isActive: boolean;
  onPress: () => void;
  tokens: ReturnType<typeof useTokens>;
  styles: ReturnType<typeof createStyles>;
};

function PromoCard({ promo, index, isActive, onPress, tokens, styles }: PromoCardProps) {
  const { t } = useLanguage();
  const [scale] = useState(() => new Animated.Value(1));

  const pressIn = useCallback(() => {
    Animated.spring(scale, {
      ...PressTokens.spring,
      toValue: 0.97,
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

  const gradientColors = getGradientColors(promo.badgeColor || "#0066FF");
  const imageSource = getPromoImage(promo.appliesTo);

  return (
    <TouchableOpacity
      accessibilityLabel={promo.title}
      accessibilityRole="button"
      onPress={onPress}
      onPressIn={pressIn}
      onPressOut={pressOut}
      activeOpacity={0.9}
    >
      <Animated.View style={[styles.card, { transform: [{ scale }] }]}>
        <LinearGradient
          colors={gradientColors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.cardGradient}
        >
          {/* Specular highlight */}
          <LinearGradient
            colors={["rgba(255,255,255,0.15)", "transparent"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 0.5 }}
            style={styles.specularHighlight}
          />
          <View style={styles.cardContent}>
            <View style={styles.textContainer}>
              <Text style={styles.promoTitle} numberOfLines={1}>
                {promo.title}
              </Text>
              <Text style={styles.promoSubtitle} numberOfLines={1}>
                {promo.subtitle}
              </Text>
              <View style={styles.badgeContainer}>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{promo.code}</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.8)" />
              </View>
            </View>
            <View style={styles.imageContainer}>
              <Image
                source={imageSource}
                resizeMode="contain"
                style={styles.promoImage}
              />
            </View>
          </View>
        </LinearGradient>
      </Animated.View>
    </TouchableOpacity>
  );
}

function getGradientColors(baseColor: string): [string, string, string] {
  // Create a gradient from the base color
  const color = baseColor.replace("#", "");
  const r = parseInt(color.substr(0, 2), 16);
  const g = parseInt(color.substr(2, 2), 16);
  const b = parseInt(color.substr(4, 2), 16);
  
  // Darken for gradient end
  const darken = (c: number, factor: number) => Math.max(0, Math.min(255, Math.round(c * factor)));
  
  return [
    baseColor,
    `rgb(${darken(r, 0.85)}, ${darken(g, 0.85)}, ${darken(b, 0.85)})`,
    `rgb(${darken(r, 0.7)}, ${darken(g, 0.7)}, ${darken(b, 0.7)})`,
  ];
}

function getPromoImage(vertical: string): any {
  switch (vertical) {
    case "restaurants":
      return require("@/assets/images/resturent.png");
    case "magasins":
      return require("@/assets/categories/food/hub_groceries.png");
    case "delivery":
      return require("@/assets/3d/delivery_moped.png");
    case "ride":
      return require("@/assets/3d/ride_start.png");
    case "cargo":
      return require("@/assets/3d/cargo_xl_van_cutout.png");
    default:
      return require("@/assets/images/resturent.png");
  }
}

function createStyles(tokens: ReturnType<typeof useTokens>) {
  return StyleSheet.create({
    container: {
      paddingHorizontal: tokens.spacing.md,
      paddingVertical: tokens.spacing.xs,
    },
    scrollContent: {
      gap: 12,
      paddingRight: tokens.spacing.md,
    },
    card: {
      width: 260,
      height: 120,
      borderRadius: 20,
      overflow: "hidden",
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.15,
      shadowRadius: 8,
      elevation: 4,
    },
    cardGradient: {
      flex: 1,
      padding: tokens.spacing.md,
    },
    specularHighlight: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      height: "50%",
    },
    cardContent: {
      flex: 1,
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
    },
    textContainer: {
      flex: 1,
      gap: tokens.spacing.xs,
    },
    promoTitle: {
      color: "#FFFFFF",
      fontSize: tokens.typography.sectionTitle.fontSize,
      fontWeight: "700",
      letterSpacing: -0.2,
    },
    promoSubtitle: {
      color: "rgba(255,255,255,0.85)",
      fontSize: tokens.typography.captionSmall.fontSize,
      fontWeight: "500",
    },
    badgeContainer: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
      marginTop: tokens.spacing.xs,
    },
    badge: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: tokens.radii.pill,
      backgroundColor: "rgba(255,255,255,0.25)",
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.3)",
    },
    badgeText: {
      color: "#FFFFFF",
      fontSize: 12,
      fontWeight: "700",
      letterSpacing: 0.5,
    },
    imageContainer: {
      width: 80,
      height: 80,
      justifyContent: "center",
      alignItems: "center",
    },
    promoImage: {
      width: 72,
      height: 72,
    },
    dotsContainer: {
      flexDirection: "row",
      justifyContent: "center",
      alignItems: "center",
      gap: 6,
      marginTop: tokens.spacing.sm,
    },
    dot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: tokens.colors.border,
    },
    dotActive: {
      backgroundColor: tokens.colors.blue,
      width: 20,
    },
  });
}
