import { AppText as Text, SearchBar } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { RideMap } from "@/components/RideMap";
import { useAppTheme } from "@/services/theme";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useMemo, useState } from "react";
import { Image, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type OfferVenue = {
  id: string;
  name: string;
  discountLabel: string;
  category: string;
  rating: string;
  distance: string;
  image: string;
};

const NEARBY_OFFERS: readonly OfferVenue[] = [
  {
    id: "lavash-republic",
    name: "Lavash & Grill House",
    discountLabel: "Up to 40% off",
    category: "Armenian · Grill",
    rating: "4.8",
    distance: "450 m",
    image: "https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=800&q=80",
  },
  {
    id: "cascade-bistro",
    name: "Cascade Garden Bistro",
    discountLabel: "Up to 30% off",
    category: "Cafe · Bakery",
    rating: "4.7",
    distance: "800 m",
    image: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=800&q=80",
  },
  {
    id: "northern-kitchen",
    name: "Northern Ave Kitchen",
    discountLabel: "Up to 50% off",
    category: "Pizza · Pasta",
    rating: "4.9",
    distance: "1.1 km",
    image: "https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=800&q=80",
  },
];

export default function OffersMapScreen() {
  const tokens = useTokens();
  const { darkMode } = useAppTheme();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [openNowOnly, setOpenNowOnly] = useState(false);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);

  const filteredOffers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return NEARBY_OFFERS;
    return NEARBY_OFFERS.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q),
    );
  }, [query]);

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />

      {/* Top Search & Filter Bar */}
      <View style={styles.header}>
        <View style={styles.searchRow}>
          <TapScale
            accessibilityLabel="Back"
            onPress={() => router.back()}
            style={[styles.backBtn, { backgroundColor: tokens.colors.surfaceMuted }]}
          >
            <Ionicons name="arrow-back" size={20} color={tokens.colors.text} />
          </TapScale>
          <SearchBar
            accessibilityLabel="Search places to go"
            placeholder="Search places to go..."
            value={query}
            onChangeText={setQuery}
            style={styles.searchBar}
          />
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          <TapScale
            accessibilityLabel="Sort offers"
            onPress={() => undefined}
            style={[styles.filterChip, { borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface }]}
          >
            <Ionicons name="swap-vertical-outline" size={14} color={tokens.colors.text} />
            <Text variant="captionSmall" weight="medium" style={{ color: tokens.colors.text }}>
              Sort
            </Text>
            <Ionicons name="chevron-down" size={13} color={tokens.colors.textMuted} />
          </TapScale>

          <TapScale
            accessibilityLabel="Open now"
            onPress={() => setOpenNowOnly((prev) => !prev)}
            style={[
              styles.filterChip,
              {
                borderColor: openNowOnly ? tokens.colors.primary : tokens.colors.border,
                backgroundColor: openNowOnly ? tokens.colors.primarySoft : tokens.colors.surface,
              },
            ]}
          >
            <Ionicons
              name="time-outline"
              size={14}
              color={openNowOnly ? tokens.colors.primary : tokens.colors.text}
            />
            <Text
              variant="captionSmall"
              weight="medium"
              style={{ color: openNowOnly ? tokens.colors.primary : tokens.colors.text }}
            >
              Open now
            </Text>
          </TapScale>

          <TapScale
            accessibilityLabel="Filter by rating"
            onPress={() => undefined}
            style={[styles.filterChip, { borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface }]}
          >
            <Ionicons name="star-outline" size={14} color={tokens.colors.text} />
            <Text variant="captionSmall" weight="medium" style={{ color: tokens.colors.text }}>
              Rating
            </Text>
            <Ionicons name="chevron-down" size={13} color={tokens.colors.textMuted} />
          </TapScale>
        </ScrollView>
      </View>

      {/* Interactive Map Area (~52% height) */}
      <View style={styles.mapWrap}>
        <RideMap showMetrics={false} showsUserLocation bottomPadding={20} />
        <View pointerEvents="box-none" style={styles.floatingPinsOverlay}>
          <View style={[styles.offerPinPill, { top: "24%", left: "16%", backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border }]}>
            <Text variant="captionSmall" weight="bold" style={[{ color: tokens.colors.text }, tokens.tabular]}>
              -40%
            </Text>
          </View>
          <View style={[styles.offerPinPill, { top: "48%", left: "34%", backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border }]}>
            <Text variant="captionSmall" weight="bold" style={[{ color: tokens.colors.text }, tokens.tabular]}>
              -30%
            </Text>
          </View>
          <View style={[styles.offerPinPill, { top: "62%", right: "18%", backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border }]}>
            <Text variant="captionSmall" weight="bold" style={[{ color: tokens.colors.text }, tokens.tabular]}>
              -20%
            </Text>
          </View>
        </View>
      </View>

      {/* Full-Width Vonix Blue Info Strip */}
      <TapScale
        accessibilityLabel="How Vonix Offers work"
        onPress={() => setHowItWorksOpen((prev) => !prev)}
        style={[styles.infoStrip, { backgroundColor: tokens.colors.primary }]}
      >
        <Text variant="captionSmall" weight="semibold" style={{ color: tokens.colors.onPrimary }}>
          How Vonix Offers work
        </Text>
        <Ionicons
          name={howItWorksOpen ? "chevron-up" : "chevron-down"}
          size={15}
          color={tokens.colors.onPrimary}
        />
      </TapScale>
      {howItWorksOpen ? (
        <View style={[styles.infoExpand, { backgroundColor: tokens.colors.primarySoft }]}>
          <Text variant="captionSmall" style={{ color: tokens.colors.text }}>
            Visit participating Yerevan venues and pay with Vonix to unlock instant off-peak discounts.
          </Text>
        </View>
      ) : null}

      {/* Bottom Offers List */}
      <ScrollView
        style={styles.offersSheet}
        contentContainerStyle={styles.offersContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.offersIntro}>
          <Text variant="sectionTitle" weight="bold" style={{ color: tokens.colors.text }}>
            Nearby Offers
          </Text>
          <Text variant="caption" style={{ color: tokens.colors.textMuted }}>
            Go out to eat and save on your bill
          </Text>
        </View>

        <View style={styles.sectionHeader}>
          <Text variant="cardTitle" weight="bold" style={{ color: tokens.colors.text }}>
            Today&apos;s best offers
          </Text>
          <TapScale onPress={() => router.push("/services/restaurants" as never)}>
            <View style={styles.seeAllRow}>
              <Text variant="captionSmall" weight="semibold" style={{ color: tokens.colors.text }}>
                All
              </Text>
              <Ionicons name="chevron-forward" size={14} color={tokens.colors.text} />
            </View>
          </TapScale>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.cardsRow}
        >
          {filteredOffers.map((offer) => (
            <TapScale
              key={offer.id}
              accessibilityLabel={offer.name}
              onPress={() => router.push("/services/restaurants" as never)}
              style={[
                styles.offerCard,
                {
                  backgroundColor: tokens.colors.surface,
                  borderColor: tokens.colors.border,
                },
              ]}
            >
              <View style={styles.offerImageWrap}>
                <Image source={{ uri: offer.image }} style={styles.offerImage} resizeMode="cover" />
                <View style={[styles.offerBadge, { backgroundColor: tokens.colors.ink }]}>
                  <Text variant="captionSmall" weight="bold" style={{ color: tokens.colors.onPrimary }}>
                    {offer.discountLabel}
                  </Text>
                </View>
              </View>
              <View style={styles.offerBody}>
                <Text variant="cardTitleCompact" weight="semibold" numberOfLines={1} style={{ color: tokens.colors.text }}>
                  {offer.name}
                </Text>
                <View style={styles.offerMeta}>
                  <Ionicons name="star" size={12} color={tokens.colors.warning} />
                  <Text variant="captionSmall" weight="semibold" style={[{ color: tokens.colors.text }, tokens.tabular]}>
                    {offer.rating}
                  </Text>
                  <Text variant="captionSmall" style={{ color: tokens.colors.textMuted }}>
                    · {offer.distance} · {offer.category}
                  </Text>
                </View>
              </View>
            </TapScale>
          ))}
        </ScrollView>
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(tokens: DesignTokens) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: tokens.colors.background },
    header: {
      paddingHorizontal: tokens.spacing.md,
      paddingTop: tokens.spacing.xs,
      paddingBottom: tokens.spacing.xs,
      gap: tokens.spacing.xs,
    },
    searchRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
    },
    backBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
    },
    searchBar: {
      flex: 1,
    },
    filterRow: {
      gap: tokens.spacing.xs,
      paddingVertical: 2,
    },
    filterChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: tokens.spacing.sm,
      paddingVertical: 7,
      borderRadius: tokens.radii.pill,
      borderWidth: 1,
    },
    mapWrap: {
      flex: 1,
      minHeight: 220,
      position: "relative",
      overflow: "hidden",
    },
    floatingPinsOverlay: {
      ...StyleSheet.absoluteFill,
    },
    offerPinPill: {
      position: "absolute",
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: tokens.radii.pill,
      borderWidth: 1,
    },
    infoStrip: {
      height: 36,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
    },
    infoExpand: {
      paddingHorizontal: tokens.spacing.md,
      paddingVertical: tokens.spacing.xs,
    },
    offersSheet: {
      maxHeight: 260,
    },
    offersContent: {
      paddingHorizontal: tokens.spacing.md,
      paddingTop: tokens.spacing.sm,
      paddingBottom: tokens.spacing.lg,
      gap: tokens.spacing.sm,
    },
    offersIntro: {
      gap: 2,
    },
    sectionHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    seeAllRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 2,
    },
    cardsRow: {
      gap: tokens.spacing.sm,
    },
    offerCard: {
      width: 220,
      borderRadius: tokens.radii.inner,
      borderWidth: 1,
      overflow: "hidden",
    },
    offerImageWrap: {
      height: 110,
      width: "100%",
      position: "relative",
    },
    offerImage: {
      width: "100%",
      height: "100%",
    },
    offerBadge: {
      position: "absolute",
      top: 8,
      left: 8,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: tokens.radii.small,
    },
    offerBody: {
      padding: tokens.spacing.xs,
      gap: 3,
    },
    offerMeta: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
    },
  });
}
