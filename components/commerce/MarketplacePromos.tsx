import { AppText as Text, SectionHeader } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import {
  getClaimedPromo,
  setClaimedPromo,
  subscribeClaimedPromo,
} from "@/services/claimedPromo";
import { selectionHaptic } from "@/services/haptics";
import { getActivePromos, type PromoCode } from "@/services/promotions";
import { Ionicons } from "@expo/vector-icons";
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

function dealPhoto(vertical: Vertical): ImageSourcePropType {
  return vertical === "restaurants"
    ? require("@/assets/images/resturent.png")
    : require("@/assets/images/grocery&supermarket.jpeg");
}

export function MarketplacePromos({
  vertical,
  title = "Deals for you",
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

  const photo = dealPhoto(vertical);

  return (
    <View style={styles.wrapper}>
      <SectionHeader title={title} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.rail}
      >
        {deals.length > 0
          ? deals.map((promo, index) => {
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
                  style={[
                    styles.dealCard,
                    {
                      backgroundColor: tokens.colors.surface,
                      borderColor: isClaimed
                        ? tokens.colors.success
                        : tokens.colors.border,
                    },
                  ]}
                >
                  <View style={styles.dealMedia}>
                    <Image
                      source={photo}
                      resizeMode="cover"
                      style={StyleSheet.absoluteFill}
                    />
                    <LinearGradient
                      colors={["rgba(15,23,42,0.12)", "rgba(15,23,42,0.72)"]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 0, y: 1 }}
                      style={StyleSheet.absoluteFill}
                    />
                    <View
                      style={[
                        styles.discountBadge,
                        {
                          backgroundColor:
                            index % 2 === 0
                              ? tokens.colors.success
                              : tokens.colors.primary,
                        },
                      ]}
                    >
                      <Text
                        variant="captionSmall"
                        weight="bold"
                        style={styles.badgeText}
                      >
                        {dealBadgeLabel(promo)}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.dealBody}>
                    <Text
                      variant="label"
                      weight="semibold"
                      numberOfLines={1}
                      style={{ color: tokens.colors.text }}
                    >
                      {promo.title}
                    </Text>
                    <Text
                      variant="captionSmall"
                      numberOfLines={1}
                      style={{ color: tokens.colors.textMuted, marginTop: 2 }}
                    >
                      {promo.subtitle}
                    </Text>

                    <View style={styles.dealFooter}>
                      <View
                        style={[
                          styles.codePill,
                          { backgroundColor: tokens.colors.surfaceMuted },
                        ]}
                      >
                        <Text
                          variant="captionSmall"
                          weight="bold"
                          style={{
                            color: tokens.colors.text,
                            letterSpacing: 0.4,
                          }}
                        >
                          {promo.code}
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.claimChip,
                          {
                            backgroundColor: isClaimed
                              ? tokens.colors.successSoft
                              : tokens.colors.primarySoft,
                          },
                        ]}
                      >
                        <Ionicons
                          name={isClaimed ? "checkmark" : "pricetag-outline"}
                          size={12}
                          color={
                            isClaimed
                              ? tokens.colors.success
                              : tokens.colors.primary
                          }
                        />
                        <Text
                          variant="captionSmall"
                          weight="bold"
                          style={{
                            color: isClaimed
                              ? tokens.colors.success
                              : tokens.colors.primary,
                          }}
                        >
                          {isClaimed ? "Applied" : "Claim"}
                        </Text>
                      </View>
                    </View>
                  </View>
                </TapScale>
              );
            })
          : (
              [
                {
                  id: "free-delivery",
                  badge: "0 ֏ DELIVERY",
                  color: tokens.colors.success,
                  heading:
                    vertical === "restaurants"
                      ? "Free delivery kitchens"
                      : "Free delivery stores",
                  sub: "Zero delivery fee on eligible orders",
                  filter: "free_delivery" as const,
                },
                {
                  id: "fast-20",
                  badge: "UNDER 20 MIN",
                  color: tokens.colors.primary,
                  heading: "Fastest near you",
                  sub: "Express prep & courier dispatch",
                  filter: "fastest" as const,
                },
                {
                  id: "offers",
                  badge: "TOP OFFERS",
                  color: "#7C3AED",
                  heading: "Storefront discounts",
                  sub: "Special deals from local partners",
                  filter: "offers" as const,
                },
              ] as const
            ).map((card) => (
              <TapScale
                key={card.id}
                accessibilityRole="button"
                accessibilityLabel={card.heading}
                onPress={() => {
                  selectionHaptic();
                  onQuickFilter?.(card.filter);
                }}
                style={[
                  styles.dealCard,
                  {
                    backgroundColor: tokens.colors.surface,
                    borderColor: tokens.colors.border,
                  },
                ]}
              >
                <View style={styles.dealMedia}>
                  <Image
                    source={photo}
                    resizeMode="cover"
                    style={StyleSheet.absoluteFill}
                  />
                  <LinearGradient
                    colors={["rgba(15,23,42,0.12)", "rgba(15,23,42,0.72)"]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 0, y: 1 }}
                    style={StyleSheet.absoluteFill}
                  />
                  <View
                    style={[styles.discountBadge, { backgroundColor: card.color }]}
                  >
                    <Text
                      variant="captionSmall"
                      weight="bold"
                      style={styles.badgeText}
                    >
                      {card.badge}
                    </Text>
                  </View>
                </View>

                <View style={styles.dealBody}>
                  <Text
                    variant="label"
                    weight="semibold"
                    numberOfLines={1}
                    style={{ color: tokens.colors.text }}
                  >
                    {card.heading}
                  </Text>
                  <Text
                    variant="captionSmall"
                    numberOfLines={1}
                    style={{ color: tokens.colors.textMuted, marginTop: 2 }}
                  >
                    {card.sub}
                  </Text>
                </View>
              </TapScale>
            ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginTop: 14,
  },
  rail: {
    gap: 12,
    paddingRight: 8,
  },
  dealCard: {
    width: 224,
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  dealMedia: {
    height: 86,
    width: "100%",
    position: "relative",
    justifyContent: "flex-start",
    alignItems: "flex-start",
    padding: 10,
  },
  discountBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  badgeText: {
    color: "#FFFFFF",
    letterSpacing: 0.3,
  },
  dealBody: {
    padding: 12,
  },
  dealFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    marginTop: 10,
  },
  codePill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  claimChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 9999,
  },
});
