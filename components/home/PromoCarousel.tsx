import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import { selectionHaptic } from "@/services/haptics";
import type { PromoCode } from "@/services/promotions";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Image,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type ImageSourcePropType,
} from "react-native";

type Props = {
  promos: PromoCode[];
  onPromoPress?: (code: string) => void;
};

function getPromoImage(vertical: string): ImageSourcePropType {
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
      return require("@/assets/categories/food/hub_restaurants.png");
  }
}

export function PromoCarousel({ promos, onPromoPress }: Props) {
  const tokens = useTokens();
  const scrollRef = useRef<ScrollView>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isUserInteracting, setIsUserInteracting] = useState(false);

  const { width: screenWidth } = useWindowDimensions();
  const CARD_WIDTH = Math.min(300, Math.max(240, screenWidth - 96));
  const CARD_GAP = 12;

  const scrollToIndex = useCallback(
    (index: number) => {
      if (!scrollRef.current || promos.length === 0) return;
      scrollRef.current.scrollTo({
        x: index * (CARD_WIDTH + CARD_GAP),
        animated: true,
      });
      setCurrentIndex(index);
    },
    [promos.length, CARD_WIDTH],
  );

  useEffect(() => {
    if (promos.length <= 1 || isUserInteracting) return;
    const timer = setInterval(() => {
      setCurrentIndex((prev) => {
        const next = (prev + 1) % promos.length;
        scrollToIndex(next);
        return next;
      });
    }, 4500);
    return () => clearInterval(timer);
  }, [promos.length, isUserInteracting, scrollToIndex]);

  if (promos.length === 0) return null;

  return (
    <View style={styles.container}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        onScrollBeginDrag={() => setIsUserInteracting(true)}
        onScrollEndDrag={() => setTimeout(() => setIsUserInteracting(false), 2500)}
        onMomentumScrollEnd={() =>
          setTimeout(() => setIsUserInteracting(false), 2500)
        }
        onScroll={(e) => {
          const idx = Math.round(
            e.nativeEvent.contentOffset.x / (CARD_WIDTH + CARD_GAP),
          );
          if (idx >= 0 && idx < promos.length && idx !== currentIndex) {
            setCurrentIndex(idx);
          }
        }}
        scrollEventThrottle={32}
        decelerationRate="fast"
        snapToInterval={CARD_WIDTH + CARD_GAP}
        snapToAlignment="start"
      >
        {promos.map((promo, index) => {
          const isPrimary = index % 2 === 0;
          const cardBg = isPrimary
            ? tokens.colors.primary
            : tokens.colors.surfaceMuted;
          const titleColor = isPrimary ? "#FFFFFF" : tokens.colors.text;
          const subtitleColor = isPrimary
            ? "rgba(255,255,255,0.84)"
            : tokens.colors.textMuted;
          const pillBg = isPrimary
            ? "rgba(255,255,255,0.18)"
            : tokens.colors.primarySoft;
          const pillText = isPrimary ? "#FFFFFF" : tokens.colors.primary;

          return (
            <TapScale
              key={promo.code}
              accessibilityRole="button"
              accessibilityLabel={`${promo.title}. ${promo.code}`}
              onPress={() => {
                selectionHaptic();
                onPromoPress?.(promo.code);
              }}
              style={[
                styles.card,
                {
                  width: CARD_WIDTH,
                  backgroundColor: cardBg,
                  borderColor: isPrimary
                    ? tokens.colors.primary
                    : tokens.colors.border,
                },
              ]}
            >
              <View style={styles.textCol}>
                <Text
                  variant="cardTitleCompact"
                  weight="bold"
                  numberOfLines={1}
                  style={{ color: titleColor }}
                >
                  {promo.title}
                </Text>
                <Text
                  variant="caption"
                  numberOfLines={2}
                  style={{ color: subtitleColor, marginTop: 2 }}
                >
                  {promo.subtitle}
                </Text>
                <View style={styles.footerRow}>
                  <View style={[styles.codePill, { backgroundColor: pillBg }]}>
                    <Text
                      variant="captionSmall"
                      weight="bold"
                      style={{ color: pillText, letterSpacing: 0.6 }}
                    >
                      {promo.code}
                    </Text>
                  </View>
                  <Ionicons
                    name="arrow-forward"
                    size={15}
                    color={isPrimary ? "#FFFFFF" : tokens.colors.primary}
                  />
                </View>
              </View>
              <Image
                source={getPromoImage(promo.appliesTo)}
                resizeMode="contain"
                style={styles.artwork}
              />
            </TapScale>
          );
        })}
      </ScrollView>

      {promos.length > 1 ? (
        <View style={styles.dotsRow}>
          {promos.map((_, i) => (
            <View
              key={i}
              style={[
                styles.dot,
                {
                  width: i === currentIndex ? 16 : 6,
                  backgroundColor:
                    i === currentIndex
                      ? tokens.colors.primary
                      : tokens.colors.border,
                },
              ]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: 8,
  },
  scrollContent: {
    gap: 12,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  textCol: {
    flex: 1,
    justifyContent: "center",
  },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
  },
  codePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  artwork: {
    width: 68,
    height: 68,
  },
  dotsRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    marginTop: 10,
  },
  dot: {
    height: 5,
    borderRadius: 9999,
  },
});
