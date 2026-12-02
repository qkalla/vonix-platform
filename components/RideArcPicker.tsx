import { AppText as Text } from "@/components/ui";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, StyleSheet, TouchableOpacity, View, type ListRenderItem } from "react-native";
import Animated, {
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import { ModelPreviewArtwork } from "@/components/ModelPreviewArtwork";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";
import type { ServiceFilter } from "@/components/ServicePicker";

const CARD_WIDTH = 84;
const CARD_GAP = 14;
const STRIDE = CARD_WIDTH + CARD_GAP;
const ARC_LIFT = 26;
const SIDE_SCALE = 0.84;

const TARIFFS: {
  id: ServiceFilter;
  title: string;
  artwork: "start" | "comfort" | "comfort_plus" | "electro" | "multi_place" | "business";
}[] = [
  { id: "start", title: "Vonix Start", artwork: "start" },
  { id: "comfort", title: "Vonix Comfort", artwork: "comfort" },
  { id: "comfort_plus", title: "Vonix Comfort+", artwork: "comfort_plus" },
  { id: "select", title: "Vonix Electro", artwork: "electro" },
  { id: "multi_place", title: "Vonix Multi-place", artwork: "multi_place" },
  { id: "business", title: "Vonix Business", artwork: "business" },
];

const amd = (amount: number) =>
  new Intl.NumberFormat("hy-AM", {
    style: "currency",
    currency: "AMD",
    maximumFractionDigits: 0,
  }).format(amount);

function ArcCard({
  item,
  index,
  scrollX,
  listWidth,
  active,
  disabled,
  fareAmd,
  discountAmd,
  etaMinutes,
  isDark,
  tokens,
  onSelect,
}: {
  item: (typeof TARIFFS)[number];
  index: number;
  scrollX: SharedValue<number>;
  listWidth: number;
  active: boolean;
  disabled: boolean;
  fareAmd: number | undefined;
  discountAmd: number;
  etaMinutes: number | undefined;
  isDark: boolean;
  tokens: DesignTokens;
  onSelect: () => void;
}) {
  const animatedStyle = useAnimatedStyle(() => {
    // Parabolic arc: cards lift toward the dome crest at the list center and
    // sink toward the edges, scaling down as they recede.
    const center = scrollX.value + listWidth / 2 - STRIDE / 2;
    const cardCenter = index * STRIDE + CARD_WIDTH / 2;
    const distance = Math.min(Math.abs(cardCenter - center) / STRIDE, 1.6);
    const lift = ARC_LIFT * Math.max(0, 1 - distance * distance);
    const scale = 1 - (1 - SIDE_SCALE) * Math.min(distance, 1);
    const opacity = 1 - Math.max(0, distance - 1) * 0.35;
    return {
      transform: [{ translateY: lift }, { scale }],
      opacity,
    };
  });

  return (
    <Animated.View style={[styles.cardSlot, { width: STRIDE }, animatedStyle]}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityState={{ selected: active, disabled }}
        disabled={disabled}
        onPress={() => {
          selectionHaptic();
          onSelect();
        }}
        style={[
          styles.card,
          {
            backgroundColor: isDark ? tokens.colors.surface : tokens.colors.surface,
            borderColor: active ? "#2563EB" : tokens.colors.border,
          },
          active && styles.cardActive,
        ]}
      >
        {active && etaMinutes !== undefined ? (
          <View style={styles.etaBadge}>
            <Text style={styles.etaBadgeText} numberOfLines={1}>
              {`${etaMinutes} min`}
            </Text>
          </View>
        ) : null}
        <ModelPreviewArtwork
          model={item.artwork}
          imageScale={1.15}
          style={styles.artwork}
        />
        <View style={styles.cardCopy}>
          {fareAmd !== undefined ? (
            <Text
              style={[styles.fare, active && { color: "#2563EB" }]}
              numberOfLines={1}
            >
              {amd(fareAmd - discountAmd)}
            </Text>
          ) : (
            <Text style={styles.farePlaceholder}>—</Text>
          )}
          <Text
            style={[styles.name, { color: tokens.colors.text }]}
            numberOfLines={1}
          >
            {item.title.replace("Vonix ", "")}
          </Text>
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
}

/**
 * Right-to-left curved rotary arc of ride tiers. Cards glide along a
 * parabolic path inside the dome crest; the centered card is active, ringed
 * in royal blue with an ETA badge, and snaps with a selection haptic.
 */
export function RideArcPicker({
  selected,
  onSelect,
  disabled = false,
  fareByFilter,
  fareDiscountByFilter,
  etaMinutes,
}: {
  selected: ServiceFilter;
  onSelect: (service: ServiceFilter) => void;
  disabled?: boolean;
  fareByFilter?: Partial<Record<ServiceFilter, number>>;
  fareDiscountByFilter?: Partial<Record<ServiceFilter, number>>;
  etaMinutes?: number;
}) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const isDark = darkMode;
  const listRef = useRef<FlatList<(typeof TARIFFS)[number]>>(null);
  const scrollX = useSharedValue(0);
  const [listWidth, setListWidth] = useState(0);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollX.value = event.contentOffset.x;
    },
  });

  const scrollToIndex = useCallback(
    (index: number, animated = true) => {
      listRef.current?.scrollToOffset({
        offset: Math.max(0, index * STRIDE - (listWidth - CARD_WIDTH) / 2 + CARD_GAP / 2),
        animated,
      });
    },
    [listWidth],
  );

  useEffect(() => {
    const index = TARIFFS.findIndex((tariff) => tariff.id === selected);
    if (index < 0) return;
    // Defer until the list has a measured width.
    const timer = setTimeout(() => scrollToIndex(index), 60);
    return () => clearTimeout(timer);
  }, [scrollToIndex, selected]);

  const handleMomentumEnd = useCallback(
    (event: { nativeEvent: { contentOffset: { x: number } } }) => {
      const x = event.nativeEvent.contentOffset.x;
      const index = Math.round(
        (x + (listWidth - CARD_WIDTH) / 2 - CARD_GAP / 2) / STRIDE,
      );
      const clamped = Math.max(0, Math.min(TARIFFS.length - 1, index));
      const currentIndex = TARIFFS.findIndex(
        (tariff) => tariff.id === selected,
      );
      if (clamped !== currentIndex) {
        selectionHaptic();
        onSelect(TARIFFS[clamped].id);
      }
    },
    [listWidth, onSelect, selected],
  );

  const renderItem: ListRenderItem<(typeof TARIFFS)[number]> = useCallback(
    ({ item, index }) => (
      <ArcCard
        item={item}
        index={index}
        scrollX={scrollX}
        listWidth={listWidth || 360}
        active={item.id === selected}
        disabled={disabled}
        fareAmd={fareByFilter?.[item.id]}
        discountAmd={fareDiscountByFilter?.[item.id] ?? 0}
        etaMinutes={etaMinutes}
        isDark={isDark}
        tokens={tokens}
        onSelect={() => {
          onSelect(item.id);
          scrollToIndex(index);
        }}
      />
    ),
    [
      disabled,
      etaMinutes,
      fareByFilter,
      fareDiscountByFilter,
      isDark,
      onSelect,
      scrollToIndex,
      scrollX,
      selected,
      tokens,
      listWidth,
    ],
  );

  return (
    <View
      accessibilityLabel={t("booking.chooseRide")}
      onLayout={(event) => setListWidth(event.nativeEvent.layout.width)}
      style={styles.container}
    >
      <Animated.FlatList
        ref={listRef}
        data={TARIFFS}
        horizontal
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        showsHorizontalScrollIndicator={false}
        snapToInterval={STRIDE}
        decelerationRate="fast"
        disableIntervalMomentum
        onScroll={scrollHandler}
        onMomentumScrollEnd={handleMomentumEnd}
        scrollEventThrottle={16}
        contentContainerStyle={[
          styles.listContent,
          { paddingHorizontal: listWidth ? (listWidth - CARD_WIDTH) / 2 : 24 },
        ]}
        getItemLayout={(_, index) => ({
          length: STRIDE,
          offset:
            STRIDE * index +
            (listWidth ? (listWidth - CARD_WIDTH) / 2 : 24),
          index,
        })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { overflow: "visible" },
  listContent: { alignItems: "flex-end", paddingBottom: 4 },
  cardSlot: { alignItems: "center" },
  card: {
    width: CARD_WIDTH,
    borderRadius: 22,
    borderWidth: 1.5,
    paddingVertical: 8,
    alignItems: "center",
    gap: 4,
    ...({
      shadowColor: "#000",
      shadowOpacity: 0.12,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
      elevation: 3,
    } as object),
  },
  cardActive: {
    borderColor: "#2563EB",
    borderWidth: 2,
    shadowColor: "#2563EB",
    shadowOpacity: 0.25,
    shadowRadius: 14,
    elevation: 6,
  },
  etaBadge: {
    position: "absolute",
    top: -9,
    backgroundColor: "#2563EB",
    borderRadius: 9,
    paddingHorizontal: 7,
    paddingVertical: 2,
    zIndex: 2,
  },
  etaBadgeText: { color: "#FFFFFF", fontSize: 10, fontWeight: "700" },
  artwork: { width: 52, height: 40 },
  cardCopy: { alignItems: "center", gap: 1 },
  fare: { fontSize: 13, fontWeight: "800", color: "#111827" },
  farePlaceholder: { fontSize: 13, fontWeight: "800", color: "#9CA3AF" },
  name: { fontSize: 10, fontWeight: "600" },
});
