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

const CIRCLE_SIZE = 96;
const CARD_GAP = 16;
const STRIDE = CIRCLE_SIZE + CARD_GAP;
const ARC_LIFT = 30;
const SIDE_SCALE = 0.85;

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

function ArcBadge({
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
    // Parabolic dome arc: badges ride highest at the list center and sink
    // toward the edges, scaling down as they recede.
    const center = scrollX.value + listWidth / 2 - STRIDE / 2;
    const cardCenter = index * STRIDE + CIRCLE_SIZE / 2;
    const distance = Math.min(Math.abs(cardCenter - center) / STRIDE, 1.6);
    const lift = ARC_LIFT * Math.max(0, 1 - distance * distance);
    const scale = 1 - (1 - SIDE_SCALE) * Math.min(distance, 1);
    const opacity = 1 - Math.max(0, distance - 1) * 0.35;
    return {
      transform: [{ translateY: -lift }, { scale }],
      opacity,
    };
  });

  return (
    <Animated.View style={[styles.badgeSlot, { width: STRIDE }, animatedStyle]}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityState={{ selected: active, disabled }}
        disabled={disabled}
        onPress={() => {
          selectionHaptic();
          onSelect();
        }}
        style={[
          styles.badge,
          {
            backgroundColor: isDark ? tokens.colors.surface : "#FFFFFF",
            borderColor: active ? "#2563EB" : tokens.colors.border,
            borderWidth: active ? 3 : 1.5,
          },
          active && styles.badgeActive,
        ]}
      >
        {active && etaMinutes !== undefined ? (
          <View style={styles.etaBadge}>
            <Text style={styles.etaBadgeText} numberOfLines={1}>
              {`${etaMinutes} min`}
            </Text>
          </View>
        ) : null}
        <View style={styles.badgeArt}>
          <ModelPreviewArtwork
            model={item.artwork}
            imageScale={1.1}
            style={styles.artwork}
          />
        </View>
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
      </TouchableOpacity>
    </Animated.View>
  );
}

/**
 * Right-to-left curved rotary arc of ride tiers rendered as full circular
 * badges. Badges ride a parabolic path inside the dome crest; the centered
 * badge is active, ringed in royal blue with an ETA badge, and snaps with a
 * selection haptic.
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
        offset: Math.max(0, index * STRIDE - (listWidth - CIRCLE_SIZE) / 2 + CARD_GAP / 2),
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
        (x + (listWidth - CIRCLE_SIZE) / 2 - CARD_GAP / 2) / STRIDE,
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
      <ArcBadge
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
          { paddingHorizontal: listWidth ? (listWidth - CIRCLE_SIZE) / 2 : 24 },
        ]}
        getItemLayout={(_, index) => ({
          length: STRIDE,
          offset:
            STRIDE * index +
            (listWidth ? (listWidth - CIRCLE_SIZE) / 2 : 24),
          index,
        })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { overflow: "visible" },
  listContent: { alignItems: "flex-end", paddingBottom: 8 },
  badgeSlot: { alignItems: "center" },
  badge: {
    width: CIRCLE_SIZE,
    height: CIRCLE_SIZE,
    borderRadius: CIRCLE_SIZE / 2,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
    paddingTop: 10,
    paddingBottom: 8,
    ...({
      shadowColor: "#000",
      shadowOpacity: 0.12,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
      elevation: 3,
    } as object),
  },
  badgeActive: {
    borderColor: "#2563EB",
    borderWidth: 3,
    shadowColor: "#2563EB",
    shadowOpacity: 0.28,
    shadowRadius: 16,
    elevation: 8,
  },
  etaBadge: {
    position: "absolute",
    top: -10,
    backgroundColor: "#2563EB",
    borderRadius: 9,
    paddingHorizontal: 7,
    paddingVertical: 2,
    zIndex: 2,
  },
  etaBadgeText: { color: "#FFFFFF", fontSize: 10, fontWeight: "700" },
  badgeArt: {
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  artwork: { width: 56, height: 36 },
  fare: {
    fontSize: 11,
    fontWeight: "800",
    color: "#111827",
  },
  farePlaceholder: { fontSize: 11, fontWeight: "800", color: "#9CA3AF" },
  name: {
    fontSize: 8.5,
    fontWeight: "600",
    marginTop: 1,
    maxWidth: "100%",
  },
});
