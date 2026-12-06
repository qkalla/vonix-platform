import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import { setClaimedPromo } from "@/services/claimedPromo";
import { selectionHaptic } from "@/services/haptics";
import {
  trackAnnouncementClick,
  type LiveAnnouncement,
} from "@/services/announcements";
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
  announcements?: LiveAnnouncement[];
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
  gradient: readonly [string, string];
  badgeIcon: keyof typeof Ionicons.glyphMap;
  action:
    | { kind: "promo"; code: string; vertical: PromoCode["appliesTo"] }
    | { kind: "announcement"; announcement: LiveAnnouncement }
    | { kind: "points" }
    | { kind: "route"; route: string };
};

const AUTO_ROTATE_MS = 5000;

function getPromoArtwork(vertical: string): ImageSourcePropType {
  switch (vertical) {
    case "restaurants":
      return require("@/assets/categories/food/pizza.png");
    case "magasins":
      return require("@/assets/categories/market/dairy.png");
    case "delivery":
      return require("@/assets/3d/delivery_moped.png");
    case "ride":
      return require("@/assets/3d/ride_start.png");
    case "cargo":
      return require("@/assets/3d/cargo_xl_van_cutout.png");
    default:
      return require("@/assets/categories/food/burgers.png");
  }
}

export function PromoCarousel({
  promos,
  announcements = [],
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
  const CARD_WIDTH = Math.max(280, screenWidth - 32);
  const CARD_GAP = 12;

  const slides = useMemo<HeroSlide[]>(() => {
    const announcementSlides: HeroSlide[] = announcements
      .filter((a) => a.type === "BANNER")
      .map((a, idx) => ({
        id: `ann-${a.id}`,
        eyebrow: "FEATURED",
        title: a.title,
        subtitle: a.body,
        ctaLabel: a.ctaLabel ?? "Explore",
        image: a.imageUrl
          ? ({ uri: a.imageUrl } as ImageSourcePropType)
          : getPromoArtwork(idx % 2 === 0 ? "restaurants" : "magasins"),
        gradient: idx % 2 === 0 ? ["#0047CC", "#0066FF"] : ["#1E1B4B", "#4F46E5"],
        badgeIcon: "megaphone-outline",
        action: { kind: "announcement", announcement: a },
      }));

    const promoSlides: HeroSlide[] = promos.map((promo, idx) => ({
      id: `promo-${promo.code}`,
      eyebrow: promo.code,
      title: promo.title,
      subtitle: promo.subtitle,
      ctaLabel: "Apply",
      image: getPromoArtwork(promo.appliesTo),
      gradient:
        idx % 2 === 0
          ? ["#0047CC", "#0066FF"]
          : ["#0F172A", "#1E293B"],
      badgeIcon: "pricetag",
      action: { kind: "promo", code: promo.code, vertical: promo.appliesTo },
    }));

    const pointsSlide: HeroSlide = {
      id: "vonix-points-milestone",
      eyebrow: "VONIX POINTS · 10 ORDERS",
      title: "Earn Points & Cashback",
      subtitle: "Collect Vonix Points on every order and unlock milestone rewards.",
      ctaLabel: "View points",
      image: require("@/assets/3d/ride_start.png"),
      gradient: ["#003EB3", "#0066FF"],
      badgeIcon: "sparkles",
      action: { kind: "points" },
    };

    const foodEditorialSlide: HeroSlide = {
      id: "editorial-food-deals",
      eyebrow: "FOOD & RESTAURANTS",
      title: "Top Yerevan Kitchens",
      subtitle: "Fresh meals delivered hot with real-time order tracking.",
      ctaLabel: "Explore Food",
      image: require("@/assets/categories/food/burgers.png"),
      gradient: ["#0F172A", "#2563EB"],
      badgeIcon: "restaurant",
      action: { kind: "route", route: "/services/restaurants" },
    };

    const marketsEditorialSlide: HeroSlide = {
      id: "editorial-market-deals",
      eyebrow: "MARKETS & GROCERIES",
      title: "Daily Groceries Fast",
      subtitle: "Produce, dairy, bakery & pharmacy items delivered to your door.",
      ctaLabel: "Shop Markets",
      image: require("@/assets/categories/market/vegetables.png"),
      gradient: ["#065F46", "#059669"],
      badgeIcon: "basket",
      action: { kind: "route", route: "/services/markets" },
    };

    const combined = [...announcementSlides, ...promoSlides];
    if (combined.length > 0) {
      return [
        combined[0],
        pointsSlide,
        ...combined.slice(1),
        foodEditorialSlide,
        marketsEditorialSlide,
      ];
    }
    return [pointsSlide, foodEditorialSlide, marketsEditorialSlide];
  }, [announcements, promos]);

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
      } else if (slide.action.kind === "announcement") {
        const { announcement } = slide.action;
        trackAnnouncementClick(announcement.id);
        if (announcement.ctaRoute) {
          onNavigate?.(announcement.ctaRoute);
        }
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
            style={{ width: CARD_WIDTH }}
            contentStyle={[styles.cardInner, { width: CARD_WIDTH }]}
          >
            <LinearGradient
              colors={slide.gradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />

            <View style={styles.leftCol}>
              <View style={styles.eyebrowPill}>
                <Ionicons name={slide.badgeIcon} size={11} color="#FFFFFF" />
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
                variant="cardTitleCompact"
                weight="bold"
                numberOfLines={1}
                style={styles.title}
              >
                {slide.title}
              </Text>
              <Text
                variant="captionSmall"
                numberOfLines={2}
                style={styles.subtitle}
              >
                {slide.subtitle}
              </Text>

              <View style={styles.ctaPill}>
                <Text variant="captionSmall" weight="bold" style={styles.ctaText}>
                  {slide.ctaLabel}
                </Text>
                <Ionicons name="arrow-forward" size={12} color="#0F172A" />
              </View>
            </View>

            <View style={styles.artWrap}>
              <Image
                source={slide.image}
                resizeMode="contain"
                style={styles.artwork}
              />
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
  cardInner: {
    height: 132,
    borderRadius: 18,
    overflow: "hidden",
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  leftCol: {
    flex: 1,
    justifyContent: "space-between",
    height: "100%",
  },
  eyebrowPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 9999,
    backgroundColor: "rgba(255, 255, 255, 0.2)",
  },
  eyebrowText: {
    color: "#FFFFFF",
    fontSize: 10,
    letterSpacing: 0.5,
  },
  title: {
    color: "#FFFFFF",
    marginTop: 4,
  },
  subtitle: {
    color: "rgba(255, 255, 255, 0.88)",
    marginTop: 2,
  },
  ctaPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9999,
    marginTop: 6,
  },
  ctaText: {
    color: "#0F172A",
    fontSize: 11,
  },
  artWrap: {
    width: 88,
    height: 88,
    alignItems: "center",
    justifyContent: "center",
  },
  artwork: {
    width: 84,
    height: 84,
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
