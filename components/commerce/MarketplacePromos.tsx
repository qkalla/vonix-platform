import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import {
  getClaimedPromo,
  setClaimedPromo,
  subscribeClaimedPromo,
} from "@/services/claimedPromo";
import { selectionHaptic } from "@/services/haptics";
import {
  getActivePromos,
  onAppConfigChange,
  type PromoCode,
} from "@/services/promotions";
import { resolveAnnouncementImageUrl } from "@/services/announcements";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, ScrollView, StyleSheet, View } from "react-native";

type Vertical = "restaurants" | "magasins";

function dealBadgeLabel(promo: PromoCode): string {
  if (promo.discountType === "percent") {
    return `${promo.discountValue}% OFF`;
  }
  if (promo.discountType === "free_delivery") {
    return "FREE DELIVERY";
  }
  return `${new Intl.NumberFormat("hy-AM").format(promo.discountValue)}֏ OFF`;
}

export function MarketplacePromos({
  vertical,
  onClaim,
}: {
  vertical: Vertical;
  onClaim?: (code: string) => void;
}) {
  const tokens = useTokens();
  const router = useRouter();
  const scrollRef = useRef<ScrollView>(null);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [claimedCode, setClaimedCode] = useState<string | null>(null);
  const [promos, setPromos] = useState<PromoCode[]>(() => getActivePromos());
  const [currentIndex, setCurrentIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const deals = useMemo(
    () =>
      promos.flatMap((promo) => {
        const imageUrl = resolveAnnouncementImageUrl(promo.imageUrl);
        if (
          (promo.appliesTo !== "all" && promo.appliesTo !== vertical) ||
          !imageUrl
        ) {
          return [];
        }
        return [{ promo, imageUrl }];
      }),
    [promos, vertical],
  );

  useEffect(() => {
    void getClaimedPromo(vertical).then((p) =>
      setClaimedCode(p?.code ?? null),
    );
    const unsubscribeClaimed = subscribeClaimedPromo((p) => {
      if (!p) {
        setClaimedCode(null);
      } else if (p.vertical === "all" || p.vertical === vertical) {
        setClaimedCode(p.code);
      }
    });
    const unsubscribeConfig = onAppConfigChange(() =>
      setPromos(getActivePromos()),
    );
    return () => {
      unsubscribeClaimed();
      unsubscribeConfig();
    };
  }, [vertical]);

  const scrollToIndex = useCallback((index: number) => {
    scrollRef.current?.scrollTo({ x: index * 310, animated: true });
    setCurrentIndex(index);
  }, []);

  const pauseRotation = useCallback(() => {
    setPaused(true);
    if (resumeTimer.current) {
      clearTimeout(resumeTimer.current);
      resumeTimer.current = null;
    }
  }, []);

  const resumeRotation = useCallback(() => {
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = setTimeout(() => setPaused(false), 2000);
  }, []);

  useEffect(() => {
    setCurrentIndex(0);
    scrollRef.current?.scrollTo({ x: 0, animated: false });
  }, [deals.length, vertical]);

  useEffect(() => {
    if (deals.length <= 1 || paused) return;
    const timer = setInterval(
      () => scrollToIndex((currentIndex + 1) % deals.length),
      4000,
    );
    return () => clearInterval(timer);
  }, [currentIndex, deals.length, paused, scrollToIndex]);

  useEffect(
    () => () => {
      if (resumeTimer.current) clearTimeout(resumeTimer.current);
    },
    [],
  );

  if (deals.length === 0) return null;

  return (
    <View>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.rail}
        onTouchStart={pauseRotation}
        onTouchEnd={resumeRotation}
        onScrollBeginDrag={pauseRotation}
        onScrollEndDrag={resumeRotation}
        onMomentumScrollEnd={resumeRotation}
        onScroll={(event) => {
          const index = Math.round(event.nativeEvent.contentOffset.x / 310);
          if (index >= 0 && index < deals.length && index !== currentIndex) {
            setCurrentIndex(index);
          }
        }}
        scrollEventThrottle={32}
        decelerationRate="fast"
        snapToInterval={310}
        snapToAlignment="start"
      >
        {deals.map(({ promo, imageUrl }) => {
          const isClaimed = claimedCode === promo.code.toUpperCase();
          return (
            <TapScale
              key={promo.code}
              accessibilityRole="button"
              accessibilityLabel={`${promo.title} ${promo.code}`}
              onPress={() => {
                selectionHaptic();
                void setClaimedPromo(promo.code, vertical);
                setClaimedCode(promo.code.toUpperCase());
                onClaim?.(promo.code);
                if (!onClaim) {
                  router.push({
                    pathname: "/checkout",
                    params: { promoCode: promo.code },
                  });
                }
                resumeRotation();
              }}
              contentStyle={styles.storyCard}
            >
              <Image
                source={{ uri: imageUrl }}
                resizeMode="cover"
                style={StyleSheet.absoluteFill}
              />
              <View style={styles.imageScrim} />
              <View style={styles.storyTop}>
                <Text
                  variant="captionSmall"
                  weight="bold"
                  numberOfLines={2}
                  style={styles.storyTitle}
                >
                  {promo.title}
                </Text>
                <View
                  style={[
                    styles.storyBadge,
                    {
                      backgroundColor: isClaimed
                        ? tokens.colors.success
                        : "rgba(255,255,255,0.95)",
                    },
                  ]}
                >
                  <Text
                    variant="captionSmall"
                    weight="bold"
                    style={{
                      color: isClaimed
                        ? tokens.colors.onPrimary
                        : tokens.colors.ink,
                      fontSize: 10,
                    }}
                  >
                    {isClaimed ? "APPLIED" : dealBadgeLabel(promo)}
                  </Text>
                </View>
              </View>
            </TapScale>
          );
        })}
      </ScrollView>
      {deals.length > 1 ? (
        <View style={styles.pagination}>
          {deals.map((deal, index) => (
            <View
              key={deal.promo.code}
              style={[
                styles.dot,
                {
                  width: currentIndex === index ? 18 : 6,
                  backgroundColor:
                    currentIndex === index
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
  rail: {
    gap: 10,
    paddingTop: 14,
    paddingBottom: 4,
    paddingRight: 8,
  },
  storyCard: {
    width: 300,
    height: 148,
    borderRadius: 16,
    overflow: "hidden",
    padding: 11,
    justifyContent: "space-between",
    position: "relative",
  },
  pagination: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    paddingTop: 6,
  },
  dot: {
    height: 5,
    borderRadius: 9999,
  },
  imageScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(15,23,42,0.26)",
  },
  storyTop: {
    zIndex: 2,
    gap: 6,
  },
  storyTitle: {
    color: "#FFFFFF",
    fontSize: 13,
    lineHeight: 16,
  },
  storyBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
  },
});
