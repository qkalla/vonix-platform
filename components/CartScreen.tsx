import {
  AppText as Text,
  PrimaryButton,
  QuantityStepper,
} from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useRef, useState } from "react";
import { Image, ScrollView, StyleSheet, View } from "react-native";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { selectionHaptic } from "@/services/haptics";
import type { FoodAddon, FoodMenuItem, FoodOrderLine } from "@/services/foodOrders";
import { useLockedPress } from "@/components/useLockedPress";
import { TapScale } from "@/components/ui/VonixMotion";
import {
  cartItemCount,
  cartSubtotalAmd,
  formatAmd,
  formatItemCount,
} from "@/services/orderTotals";

export type CartScreenLine = FoodOrderLine & {
  key: string;
  item: FoodMenuItem;
  addons: FoodAddon[];
};

/** Unit price including selected addons; shared by subtotal + row display. */
const lineUnitPrice = (line: CartScreenLine) =>
  line.item.priceAmd + line.addons.reduce((sum, addon) => sum + addon.priceAmd, 0);

function CartItemThumbnail({
  name,
  photoAsset,
  photoUrl,
}: {
  name: string;
  photoAsset?: number;
  photoUrl?: string;
}) {
  const tokens = useTokens();
  const [failed, setFailed] = useState(false);

  const fallbackAsset =
    name.toLowerCase().includes("burger") || name.toLowerCase().includes("cheeseburger")
      ? require("@/assets/categories/food/burgers.png")
      : name.toLowerCase().includes("pizza")
        ? require("@/assets/categories/food/pizza.png")
        : name.toLowerCase().includes("khachapuri")
          ? require("@/assets/categories/food/khachapuri.png")
          : name.toLowerCase().includes("shawarma")
            ? require("@/assets/categories/food/shawarma.png")
            : null;

  if (failed || (!photoAsset && !photoUrl)) {
    if (fallbackAsset) {
      return (
        <Image
          source={fallbackAsset}
          resizeMode="contain"
          style={StyleSheet.absoluteFill}
        />
      );
    }
    return <Ionicons name="restaurant-outline" size={24} color={tokens.colors.blue} />;
  }

  return (
    <Image
      source={photoAsset ?? { uri: photoUrl }}
      onError={() => setFailed(true)}
      resizeMode={photoAsset ? "contain" : "cover"}
      style={StyleSheet.absoluteFill}
    />
  );
}

export function CartScreen({
  lines,
  menu,
  onChangeQuantity,
  onAddRecommendation,
  onContinue,
}: {
  lines: CartScreenLine[];
  menu: FoodMenuItem[];
  onChangeQuantity: (key: string, delta: number) => void;
  onAddRecommendation: (item: FoodMenuItem) => void;
  onContinue: () => void;
}) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [addingItemId, setAddingItemId] = useState<string | null>(null);
  const selectedRecommendation = useRef<FoodMenuItem | null>(null);
  const addRecommendationPress = useLockedPress(() => {
    const item = selectedRecommendation.current;
    if (!item) return;
    setAddingItemId(item.id);
    onAddRecommendation(item);
    setAddingItemId(null);
  });
  const continuePress = useLockedPress(() => {
    selectionHaptic();
    onContinue();
  });
  const recommendations = useMemo(() => {
    const cartIds = new Set(lines.map((line) => line.menuItemId));
    return menu
      .filter(
        (item) =>
          !cartIds.has(item.id) &&
          item.optionGroups.every((group) => group.minSelections === 0),
      )
      .slice(0, 8);
  }, [lines, menu]);
  const subtotal = cartSubtotalAmd(
    lines.map((line) => ({ priceAmd: lineUnitPrice(line), quantity: line.quantity })),
  );
  const itemCount = cartItemCount(
    lines.map((line) => ({ priceAmd: lineUnitPrice(line), quantity: line.quantity })),
  );
  const freeDeliveryThreshold = 6000;
  const remainingForFreeDelivery = Math.max(0, freeDeliveryThreshold - subtotal);
  const freeDeliveryProgress = Math.min(1, subtotal / freeDeliveryThreshold);
  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.titleRow}>
          <View style={styles.titleCopy}>
            <Text style={styles.title}>{t("food.cartTitle")}</Text>
          </View>
        </View>

        <View
          style={{
            backgroundColor: tokens.colors.surfaceMuted,
            borderRadius: tokens.radii.card,
            padding: tokens.spacing.md,
            marginBottom: tokens.spacing.md,
            borderWidth: 1,
            borderColor: tokens.colors.border,
            gap: 8,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: tokens.colors.text }}>
              {remainingForFreeDelivery > 0
                ? `Add ${formatAmd(remainingForFreeDelivery)} for free delivery`
                : "Free delivery unlocked"}
            </Text>
            <Ionicons
              name={remainingForFreeDelivery > 0 ? "bicycle-outline" : "checkmark-circle"}
              size={16}
              color={remainingForFreeDelivery > 0 ? tokens.colors.primary : tokens.colors.success}
            />
          </View>
          <View
            style={{
              height: 6,
              borderRadius: 999,
              backgroundColor: tokens.colors.border,
              overflow: "hidden",
            }}
          >
            <View
              style={{
                height: "100%",
                width: `${Math.round(freeDeliveryProgress * 100)}%`,
                backgroundColor:
                  remainingForFreeDelivery > 0 ? tokens.colors.primary : tokens.colors.success,
                borderRadius: 999,
              }}
            />
          </View>
        </View>

        {lines.map((line) => (
          <View key={line.key} style={[styles.cartCard, darkMode && styles.darkCartCard]}>
            <View style={styles.thumbnail}>
              <CartItemThumbnail
                name={line.item.name}
                photoAsset={line.item.photoAsset}
                photoUrl={line.item.photoUrl}
              />
            </View>
            <View style={styles.itemCopy}>
              <Text numberOfLines={2} style={styles.itemName}>{line.item.name}</Text>
              {line.addons.length ? (
                <Text numberOfLines={2} style={styles.addons}>
                  {line.addons.map(({ label }) => label).join(", ")}
                </Text>
              ) : null}
              <Text style={styles.itemPrice}>{formatAmd(lineUnitPrice(line))}</Text>
            </View>
            <View style={styles.stepper}>
              <QuantityStepper
                value={line.quantity}
                decreaseLabel={t("food.decreaseQuantity")}
                increaseLabel={t("food.increaseQuantity")}
                onChange={(nextQuantity) =>
                  onChangeQuantity(line.key, nextQuantity - line.quantity)
                }
                minimum={0}
              />
            </View>
          </View>
        ))}

        {recommendations.length ? (
          <View style={styles.recommendationSection}>
            <View style={styles.sectionHeading}>
              <Text style={styles.sectionTitle}>{t("food.recommendations")}</Text>
              <Text style={styles.sectionHint}>{t("food.recommendationsHint")}</Text>
            </View>
            <ScrollView
              horizontal
              contentContainerStyle={styles.recommendationRow}
              showsHorizontalScrollIndicator={false}
            >
              {recommendations.map((item) => (
                <View key={item.id} style={styles.recommendationCard}>
                  <View style={styles.recommendationImage}>
                    {item.photoAsset || item.photoUrl ? (
                      <Image
                        source={item.photoAsset ?? { uri: item.photoUrl }}
                        resizeMode={item.photoAsset ? "contain" : "cover"}
                        style={StyleSheet.absoluteFill}
                      />
                    ) : (
                      <Ionicons name="fast-food-outline" size={25} color={tokens.colors.blue} />
                    )}
                    <TapScale
                      accessibilityLabel={`${t("food.addToCart")}: ${item.name}`}
                      accessibilityRole="button"
                      disabled={addingItemId === item.id}
                      onPress={() => {
                        selectedRecommendation.current = item;
                        void addRecommendationPress.run();
                      }}
                      style={styles.quickAdd}
                    >
                      <Ionicons name="add" size={18} color={tokens.colors.onPrimary} />
                    </TapScale>
                  </View>
                  <Text numberOfLines={2} style={styles.recommendationName}>{item.name}</Text>
                  <Text style={styles.recommendationPrice}>{formatAmd(item.priceAmd)}</Text>
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}
      </ScrollView>
      <View style={styles.footer}>
        <View style={styles.footerSubtotal}>
          <View style={styles.footerLabelGroup}>
            <Text style={styles.footerLabel}>{formatItemCount(itemCount)}</Text>
            <View
              accessibilityLabel={t("food.cartItemCount").replace(
                "{count}",
                String(itemCount),
              )}
              style={styles.itemCountBadge}
            >
              <Text style={styles.itemCountText}>{itemCount}</Text>
            </View>
          </View>
          <Text style={styles.footerAmount}>{formatAmd(subtotal)}</Text>
        </View>
        <PrimaryButton
          label={t("food.continueCheckout")}
          disabled={!lines.length || continuePress.busy}
          onPress={() => void continuePress.run()}
          icon={<Ionicons name="arrow-forward" size={18} color={tokens.colors.onPrimary} />}
          style={styles.continueButton}
          textStyle={styles.continueText}
        />
      </View>
    </View>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: { gap: tokens.spacing.md, padding: tokens.spacing.lg, paddingBottom: 28 },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 4,
  },
  titleCopy: { gap: 4 },
  title: {
    color: tokens.colors.text,
    fontSize: tokens.typography.screenTitle.fontSize,
    lineHeight: tokens.typography.screenTitle.lineHeight,
    fontWeight: "700",
  },
  subtotal: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  cartCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  darkCartCard: {
    backgroundColor: tokens.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  thumbnail: {
    width: 76,
    height: 76,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.soft,
  },
  itemCopy: { flex: 1, gap: 4 },
  itemName: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, lineHeight: tokens.typography.body.lineHeight, fontWeight: "600" },
  addons: { color: tokens.colors.muted, fontSize: tokens.typography.label.fontSize, lineHeight: tokens.typography.label.lineHeight },
  itemPrice: { color: tokens.colors.blue, fontSize: tokens.typography.body.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  stepper: {
    justifyContent: "center",
  },
  recommendationSection: { gap: tokens.spacing.md, marginTop: tokens.spacing.sm },
  sectionHeading: { gap: tokens.spacing.xxs },
  sectionTitle: { color: tokens.colors.text, fontSize: tokens.typography.screenTitle.fontSize, fontWeight: "700" },
  sectionHint: { color: tokens.colors.muted, fontSize: tokens.typography.label.fontSize, lineHeight: tokens.typography.label.lineHeight },
  recommendationRow: { gap: tokens.spacing.sm, paddingRight: tokens.spacing.xxs },
  recommendationCard: { width: 152, gap: tokens.spacing.xs },
  recommendationImage: {
    position: "relative",
    width: 152,
    height: 116,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.soft,
  },
  quickAdd: {
    position: "absolute",
    right: tokens.spacing.xs,
    bottom: tokens.spacing.xs,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  recommendationName: { color: tokens.colors.text, fontSize: tokens.typography.label.fontSize, lineHeight: tokens.typography.label.lineHeight, fontWeight: "600" },
  recommendationPrice: { color: tokens.colors.muted, fontSize: tokens.typography.label.fontSize, fontVariant: ["tabular-nums"] },
  footer: {
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.lg,
    paddingTop: tokens.spacing.md,
    paddingBottom: 12,
    borderTopWidth: 1,
    borderTopColor: tokens.colors.border,
    backgroundColor: tokens.colors.background,
  },
  footerSubtotal: { flexDirection: "row", justifyContent: "space-between" },
  footerLabel: { color: tokens.colors.muted, fontSize: tokens.typography.label.fontSize },
  footerAmount: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  continueButton: {
    minHeight: 56,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  footerLabelGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
  },
  itemCountBadge: {
    minWidth: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.blue,
  },
  itemCountText: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  continueText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
});
