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
import React, { useEffect, useState } from "react";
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
  const [claimedCode, setClaimedCode] = useState<string | null>(null);
  const [promos, setPromos] = useState<PromoCode[]>(() => getActivePromos());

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

  const deals = promos.filter(
    (promo): promo is PromoCode & { imageUrl: string } =>
      (promo.appliesTo === "all" || promo.appliesTo === vertical) &&
      typeof promo.imageUrl === "string" &&
      promo.imageUrl.trim().length > 0,
  );

  if (deals.length === 0) return null;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.rail}
    >
      {deals.map((promo) => {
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
            }}
            contentStyle={styles.storyCard}
          >
            <Image
              source={{ uri: promo.imageUrl }}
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
                    color: isClaimed ? "#FFFFFF" : "#0F172A",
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
    width: 148,
    height: 148,
    borderRadius: 16,
    overflow: "hidden",
    padding: 11,
    justifyContent: "space-between",
    position: "relative",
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
