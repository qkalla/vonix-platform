import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import {
  getClaimedPromo,
  setClaimedPromo,
  subscribeClaimedPromo,
} from "@/services/claimedPromo";
import { selectionHaptic } from "@/services/haptics";
import { getActivePromos, type PromoCode } from "@/services/promotions";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useMemo, useState } from "react";
import {
  Image,
  ScrollView,
  StyleSheet,
  View,
  type ImageSourcePropType,
} from "react-native";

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

function dealArt(vertical: Vertical, index: number): ImageSourcePropType {
  if (vertical === "restaurants") {
    return index % 2 === 0
      ? require("@/assets/categories/food/burgers.png")
      : require("@/assets/categories/food/pizza.png");
  }
  return index % 2 === 0
    ? require("@/assets/categories/market/vegetables.png")
    : require("@/assets/categories/market/dairy.png");
}

const STORY_GRADIENTS: readonly (readonly [string, string])[] = [
  ["#0052CC", "#0066FF"],
  ["#065F46", "#10B981"],
  ["#1E1B4B", "#4F46E5"],
];

export function MarketplacePromos({
  vertical,
  onClaim,
  onQuickFilter,
}: {
  vertical: Vertical;
  title?: string;
  onClaim?: (code: string) => void;
  onQuickFilter?: (filter: "free_delivery" | "fastest" | "offers") => void;
}) {
  const tokens = useTokens();
  const [claimedCode, setClaimedCode] = useState<string | null>(null);

  useEffect(() => {
    void getClaimedPromo(vertical).then((p) =>
      setClaimedCode(p?.code ?? null),
    );
    return subscribeClaimedPromo((p) => {
      if (!p) {
        setClaimedCode(null);
      } else if (p.vertical === "all" || p.vertical === vertical) {
        setClaimedCode(p.code);
      }
    });
  }, [vertical]);

  const deals = useMemo(
    () =>
      getActivePromos().filter(
        (p) => p.appliesTo === "all" || p.appliesTo === vertical,
      ),
    [vertical],
  );

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.rail}
    >
      {deals.length > 0
        ? deals.map((promo, index) => {
            const isClaimed = claimedCode === promo.code.toUpperCase();
            const grad = STORY_GRADIENTS[index % STORY_GRADIENTS.length];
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
                }}
                contentStyle={styles.storyCard}
              >
                <LinearGradient
                  colors={grad}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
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
                        color: isClaimed ? "#FFFFFF" : "#0F172A",
                        fontSize: 10,
                      }}
                    >
                      {isClaimed ? "APPLIED" : dealBadgeLabel(promo)}
                    </Text>
                  </View>
                </View>

                <Image
                  source={dealArt(vertical, index)}
                  resizeMode="contain"
                  style={styles.storyArt}
                />
              </TapScale>
            );
          })
        : (
            [
              {
                id: "free-delivery",
                title: "Free\ndelivery",
                badge: "0 ֏ FEE",
                filter: "free_delivery" as const,
                grad: STORY_GRADIENTS[0],
                art: dealArt(vertical, 0),
              },
              {
                id: "fast-20",
                title: "Express\nunder 20m",
                badge: "FASTEST",
                filter: "fastest" as const,
                grad: STORY_GRADIENTS[1],
                art: dealArt(vertical, 1),
              },
              {
                id: "offers",
                title: "Partner\noffers",
                badge: "DEALS",
                filter: "offers" as const,
                grad: STORY_GRADIENTS[2],
                art:
                  vertical === "restaurants"
                    ? require("@/assets/categories/food/shawarma.png")
                    : require("@/assets/categories/market/bakery.png"),
              },
            ] as const
          ).map((card) => (
            <TapScale
              key={card.id}
              accessibilityRole="button"
              accessibilityLabel={card.title}
              onPress={() => {
                selectionHaptic();
                onQuickFilter?.(card.filter);
              }}
              contentStyle={styles.storyCard}
            >
              <LinearGradient
                colors={card.grad}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
              <View style={styles.storyTop}>
                <Text
                  variant="captionSmall"
                  weight="bold"
                  numberOfLines={2}
                  style={styles.storyTitle}
                >
                  {card.title}
                </Text>
                <View style={styles.storyBadgeLight}>
                  <Text
                    variant="captionSmall"
                    weight="bold"
                    style={{ color: "#0F172A", fontSize: 10 }}
                  >
                    {card.badge}
                  </Text>
                </View>
              </View>
              <Image
                source={card.art}
                resizeMode="contain"
                style={styles.storyArt}
              />
            </TapScale>
          ))}
    </ScrollView>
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
    width: 122,
    height: 124,
    borderRadius: 18,
    overflow: "hidden",
    padding: 11,
    justifyContent: "space-between",
    position: "relative",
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
  storyBadgeLight: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(255,255,255,0.94)",
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
  },
  storyArt: {
    position: "absolute",
    right: -6,
    bottom: -6,
    width: 68,
    height: 68,
  },
});
