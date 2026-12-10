import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import { setClaimedPromo } from "@/services/claimedPromo";
import { selectionHaptic } from "@/services/haptics";
import {
  getAnnouncementRoute,
  isAnnouncementDismissed,
  resolveAnnouncementImageUrl,
  subscribeAnnouncementDismissals,
  trackAnnouncementClick,
  type LiveAnnouncement,
} from "@/services/announcements";
import type { PromoCode } from "@/services/promotions";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  AppState,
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
  image: ImageSourcePropType | null;
  badgeIcon: keyof typeof Ionicons.glyphMap;
  action:
    | { kind: "promo"; code: string; vertical: PromoCode["appliesTo"] }
    | { kind: "announcement"; announcement: LiveAnnouncement }
    | { kind: "route"; route: string };
};

const AUTO_ROTATE_MS = 4500;

export function PromoCarousel({
  promos,
  announcements = [],
  onPromoPress,
  onNavigate,
}: Props) {
  const tokens = useTokens();
  const router = useRouter();
  const scrollRef = useRef<ScrollView>(null);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isUserInteracting, setIsUserInteracting] = useState(false);
  const [dismissalVersion, setDismissalVersion] = useState(0);

  const { width: screenWidth } = useWindowDimensions();
  const CARD_WIDTH = Math.max(280, screenWidth - 32);
  const CARD_GAP = 12;

  useEffect(
    () => subscribeAnnouncementDismissals(() => setDismissalVersion((v) => v + 1)),
    [],
  );

  const slides = useMemo<HeroSlide[]>(() => {
    const announcementSlides: HeroSlide[] = announcements.flatMap((a) => {
      const imageUrl = resolveAnnouncementImageUrl(a.imageUrl);
      if (
        a.type !== "BANNER" ||
        isAnnouncementDismissed(a.id, a.placement, a.service)
      ) {
        return [];
      }
      return [{
        id: `ann-${a.id}`,
        eyebrow: "FEATURED",
        title: a.title,
        subtitle: a.body,
        ctaLabel: a.ctaLabel ?? "Explore",
        image: imageUrl ? { uri: imageUrl } : null,
        badgeIcon: "megaphone-outline",
        action: { kind: "announcement", announcement: a },
      }];
    });

    const promoSlides: HeroSlide[] = promos.flatMap((promo) => {
      const imageUrl = resolveAnnouncementImageUrl(promo.imageUrl);
      return [{
        id: `promo-${promo.code}`,
        eyebrow: promo.code,
        title: promo.title,
        subtitle: promo.subtitle,
        ctaLabel: "Apply",
        image: imageUrl ? { uri: imageUrl } : null,
        badgeIcon: "pricetag",
        action: { kind: "promo", code: promo.code, vertical: promo.appliesTo },
      }];
    });

    return [...announcementSlides, ...promoSlides];
  }, [announcements, dismissalVersion, promos]);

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
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        scheduleResumeAutoRotate();
      } else {
        pauseAutoRotate();
      }
    });
    return () => subscription.remove();
  }, [pauseAutoRotate, scheduleResumeAutoRotate]);

  useEffect(() => {
    if (slides.length <= 1 || isUserInteracting) return;
    const timer = setInterval(() => {
      scrollToIndex((currentIndex + 1) % slides.length);
    }, AUTO_ROTATE_MS);
    return () => clearInterval(timer);
  }, [currentIndex, slides.length, isUserInteracting, scrollToIndex]);

  useEffect(() => {
    if (currentIndex < slides.length) return;
    scrollToIndex(0);
  }, [currentIndex, scrollToIndex, slides.length]);

  const handleSlidePress = useCallback(
    (slide: HeroSlide) => {
      selectionHaptic();
      if (slide.action.kind === "announcement") {
        const { announcement } = slide.action;
        trackAnnouncementClick(announcement.id);
        onNavigate?.(getAnnouncementRoute(announcement));
      } else if (slide.action.kind === "route") {
        onNavigate?.(slide.action.route);
      } else {
        const { code, vertical } = slide.action;
        void setClaimedPromo(code, vertical);
        if (onPromoPress) {
          onPromoPress(code, vertical);
        } else {
          const route =
            vertical === "ride"
              ? "/ride-selection"
              : vertical === "cargo"
                ? "/cargo"
                : vertical === "delivery"
                  ? "/delivery"
                  : vertical === "restaurants"
                    ? "/services/restaurants"
                    : vertical === "magasins"
                      ? "/services/markets"
                      : `/checkout?promoCode=${encodeURIComponent(code)}`;
          if (onNavigate) onNavigate(route);
          else router.push(route as never);
        }
      }
      scheduleResumeAutoRotate();
    },
    [onNavigate, onPromoPress, router, scheduleResumeAutoRotate],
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
        onTouchEnd={scheduleResumeAutoRotate}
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
            contentStyle={[
              styles.cardInner,
              { width: CARD_WIDTH, backgroundColor: tokens.colors.primary },
            ]}
          >
            <View style={styles.leftCol}>
              <View style={styles.eyebrowPill}>
                <Ionicons name={slide.badgeIcon} size={11} color={tokens.colors.onPrimary} />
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
                <Ionicons name="arrow-forward" size={12} color={tokens.colors.textMuted} />
              </View>
            </View>

            {slide.image ? (
              <View style={styles.artWrap}>
                <Image
                  source={slide.image}
                  resizeMode="cover"
                  style={styles.artwork}
                />
              </View>
            ) : null}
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
