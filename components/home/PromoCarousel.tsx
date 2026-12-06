import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import { selectionHaptic } from "@/services/haptics";
import { setClaimedPromo } from "@/services/claimedPromo";
import type { PromoCode } from "@/services/promotions";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  onPromoPress?: (code: string, vertical: PromoCode["appliesTo"]) => void;
  onPointsPress?: () => void;
  onNavigate?: (route: string) => void;
};

type HeroSlide = {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  image: ImageSourcePropType;
  gradient: readonly [string, string, string];
  badgeIcon: keyof typeof Ionicons.glyphMap;
  action:
    | { kind: "promo"; code: string; vertical: PromoCode["appliesTo"] }
    | { kind: "points" }
    | { kind: "route"; route: string };
};

const AUTO_ROTATE_MS = 5000;

function getPromoPhoto(vertical: string): ImageSourcePropType {
  switch (vertical) {
    case "restaurants":
      return require("@/assets/images/resturent.png");
    case "magasins":
      return require("@/assets/images/grocery&supermarket.jpeg");
    case "delivery":
      return require("@/assets/images/moped.webp");
    case "ride":
      return require("@/assets/images/ride.png.jpeg");
    case "cargo":
      return require("@/assets/images/cargo.jpeg");
    default:
      return require("@/assets/images/resturent.png");
  }
}

export function PromoCarousel({
  promos,
  onPromoPress,
  onPointsPress,
  onNavigate,
}: Props) {
  const tokens = useTokens();
  const scrollRef = useRef<ScrollView>(null);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isUserInteracting, setIsUserInteracting] = useState(false);

  const { width: screenWidth } = useWindowDimensions();
  const CARD_WIDTH = Math.min(360, Math.max(280, screenWidth - 44));
  const CARD_GAP = 12;

  const slides = useMemo<HeroSlide[]>(() => {
    const promoSlides: HeroSlide[] = promos.map((promo, idx) => ({
      id: `promo-${promo.code}`,
      eyebrow: promo.code,
      title: promo.title,
      subtitle: promo.subtitle,
      ctaLabel: "Apply",
      image: getPromoPhoto(promo.appliesTo),
      gradient:
        idx % 2 === 0
          ? ["rgba(0, 42, 118, 0.92)", "rgba(0, 102, 255, 0.72)", "rgba(15, 23, 42, 0.25)"]
          : ["rgba(15, 23, 42, 0.92)", "rgba(15, 23, 42, 0.72)", "rgba(15, 23, 42, 0.22)"],
      badgeIcon: "pricetag",
      action: { kind: "promo", code: promo.code, vertical: promo.appliesTo },
    }));

    const pointsSlide: HeroSlide = {
      id: "vonix-points-milestone",
      eyebrow: "VONIX POINTS · 10-ORDER MILESTONE",
      title: "Earn Points & Unlock Rewards",
      subtitle: "Collect Vonix Points on every ride, meal & delivery — reach 10 orders for bonus cashback.",
      ctaLabel: "View points",
      image: require("@/assets/images/ride.png.jpeg"),
      gradient: ["rgba(0, 56, 168, 0.94)", "rgba(0, 102, 255, 0.78)", "rgba(15, 23, 42, 0.35)"],
      badgeIcon: "sparkles",
      action: { kind: "points" },
    };

    const foodEditorialSlide: HeroSlide = {
      id: "editorial-food-deals",
      eyebrow: "FOOD & RESTAURANTS",
      title: "Fresh Yerevan Favorites",
      subtitle: "Top local kitchens delivered hot in 20–30 min with live courier tracking.",
      ctaLabel: "Explore Food",
      image: require("@/assets/images/resturent.png"),
      gradient: ["rgba(15, 23, 42, 0.92)", "rgba(15, 23, 42, 0.70)", "rgba(15, 23, 42, 0.22)"],
      badgeIcon: "restaurant",
      action: { kind: "route", route: "/services/restaurants" },
    };

    const marketsEditorialSlide: HeroSlide = {
      id: "editorial-market-deals",
      eyebrow: "MARKETS & GROCERIES",
      title: "Daily Groceries in Minutes",
      subtitle: "Fresh produce, dairy, bakery & essentials straight from Yerevan supermarkets.",
      ctaLabel: "Shop Markets",
      image: require("@/assets/images/grocery&supermarket.jpeg"),
      gradient: ["rgba(6, 78, 59, 0.92)", "rgba(5, 150, 105, 0.70)", "rgba(15, 23, 42, 0.22)"],
      badgeIcon: "basket",
      action: { kind: "route", route: "/services/markets" },
    };

    // Put Vonix Points right up front alongside live promos + editorial Food/Markets
    if (promoSlides.length > 0) {
      return [
        promoSlides[0],
        pointsSlide,
        ...promoSlides.slice(1),
        foodEditorialSlide,
        marketsEditorialSlide,
      ];
    }
    return [pointsSlide, foodEditorialSlide, marketsEditorialSlide];
  }, [promos]);

  const scrollToIndex = useCallback(
    (index: number) => {
      if (!scrollRef.current || slides.length === 0) return;
      scrollRef.current.scrollTo({
        x: index * (CARD_WIDTH + CARD_GAP),
        animated: true,
      });
      setCurrentIndex(index);
    },
    [slides.length, CARD_WIDTH],
  );

  const pauseAutoRotate = useCallback(() => {
    setIsUserInteracting(true);
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  const scheduleResumeAutoRotate = useCallback(() => {
    if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
    resumeTimerRef.current = setTimeout(() => {
      setIsUserInteracting(false);
    }, 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (slides.length <= 1 || isUserInteracting) return;
    const timer = setInterval(() => {
      setCurrentIndex((prev) => {
        const next = (prev + 1) % slides.length;
        scrollToIndex(next);
        return next;
      });
    }, AUTO_ROTATE_MS);
    return () => clearInterval(timer);
  }, [slides.length, isUserInteracting, scrollToIndex]);

  const handleSlidePress = useCallback(
    (slide: HeroSlide) => {
      selectionHaptic();
      if (slide.action.kind === "points") {
        onPointsPress?.();
      } else if (slide.action.kind === "route") {
        onNavigate?.(slide.action.route);
      } else {
        const { code, vertical } = slide.action;
        void setClaimedPromo(code, vertical);
        onPromoPress?.(code, vertical);
      }
    },
    [onNavigate, onPointsPress, onPromoPress],
  );

  if (slides.length === 0) return null;

  return (
    <View style={styles.container}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        onTouchStart={pauseAutoRotate}
        onScrollBeginDrag={pauseAutoRotate}
        onScrollEndDrag={scheduleResumeAutoRotate}
        onMomentumScrollEnd={scheduleResumeAutoRotate}
        onScroll={(e) => {
          const idx = Math.round(
            e.nativeEvent.contentOffset.x / (CARD_WIDTH + CARD_GAP),
          );
          if (idx >= 0 && idx < slides.length && idx !== currentIndex) {
            setCurrentIndex(idx);
          }
        }}
        scrollEventThrottle={32}
        decelerationRate="fast"
        snapToInterval={CARD_WIDTH + CARD_GAP}
        snapToAlignment="start"
      >
        {slides.map((slide) => (
          <TapScale
            key={slide.id}
            accessibilityRole="button"
            accessibilityLabel={`${slide.title}. ${slide.eyebrow}`}
            onPress={() => handleSlidePress(slide)}
            style={[styles.card, { width: CARD_WIDTH }]}
          >
            <Image
              source={slide.image}
              resizeMode="cover"
              style={StyleSheet.absoluteFill}
            />
            <LinearGradient
              colors={slide.gradient}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />

            <View style={styles.content}>
              <View style={styles.eyebrowPill}>
                <Ionicons name={slide.badgeIcon} size={12} color="#FFFFFF" />
                <Text
                  variant="captionSmall"
                  weight="bold"
                  numberOfLines={1}
                  style={styles.eyebrowText}
                >
                  {slide.eyebrow}
                </Text>
              </View>

              <Text
                variant="cardTitle"
                weight="bold"
                numberOfLines={1}
                style={styles.title}
              >
                {slide.title}
              </Text>
              <Text
                variant="caption"
                numberOfLines={2}
                style={styles.subtitle}
              >
                {slide.subtitle}
              </Text>

              <View style={styles.ctaRow}>
                <Text variant="captionSmall" weight="bold" style={styles.ctaText}>
                  {slide.ctaLabel}
                </Text>
                <Ionicons name="arrow-forward" size={14} color="#FFFFFF" />
              </View>
            </View>
          </TapScale>
        ))}
      </ScrollView>

      {slides.length > 1 ? (
        <View style={styles.dotsRow}>
          {slides.map((s, i) => (
            <View
              key={s.id}
              style={[
                styles.dot,
                {
                  width: i === currentIndex ? 18 : 6,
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
    paddingVertical: 4,
  },
  scrollContent: {
    gap: 12,
  },
  card: {
    height: 146,
    borderRadius: 18,
    overflow: "hidden",
    justifyContent: "flex-end",
  },
  content: {
    padding: 16,
    justifyContent: "space-between",
    flex: 1,
  },
  eyebrowPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 9999,
    backgroundColor: "rgba(255, 255, 255, 0.2)",
  },
  eyebrowText: {
    color: "#FFFFFF",
    letterSpacing: 0.5,
  },
  title: {
    color: "#FFFFFF",
    marginTop: 6,
  },
  subtitle: {
    color: "rgba(255, 255, 255, 0.88)",
    marginTop: 2,
    maxWidth: "86%",
  },
  ctaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 6,
  },
  ctaText: {
    color: "#FFFFFF",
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
