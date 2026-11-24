import {
  AppText as Text,
  PrimaryButton,
  QuantityStepper,
} from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useRef, useState } from "react";
import { Image, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { selectionHaptic } from "@/services/haptics";
import type { FoodAddon, FoodMenuItem, FoodOrderLine } from "@/services/foodOrders";
import { useLockedPress } from "@/components/useLockedPress";

export type CartScreenLine = FoodOrderLine & {
  key: string;
  item: FoodMenuItem;
  addons: FoodAddon[];
};

const formatAmd = (amount: number) =>
  `${new Intl.NumberFormat("hy-AM").format(amount)} ֏`;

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
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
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
  const subtotal = lines.reduce(
    (sum, line) =>
      sum +
      (line.item.priceAmd +
        line.addons.reduce((addonTotal, addon) => addonTotal + addon.priceAmd, 0)) *
        line.quantity,
    0,
  );
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);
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
          <Text style={styles.subtotal}>{formatAmd(subtotal)}</Text>
        </View>

        {lines.map((line) => (
          <View key={line.key} style={[styles.cartCard, darkMode && styles.darkCartCard]}>
            <View style={styles.thumbnail}>
              {line.item.photoAsset || line.item.photoUrl ? (
                <Image
                  source={line.item.photoAsset ?? { uri: line.item.photoUrl }}
                  resizeMode={line.item.photoAsset ? "contain" : "cover"}
                  style={StyleSheet.absoluteFill}
                />
              ) : (
                <Ionicons name="restaurant-outline" size={22} color={colors.blue} />
              )}
            </View>
            <View style={styles.itemCopy}>
              <Text numberOfLines={2} style={styles.itemName}>{line.item.name}</Text>
              {line.addons.length ? (
                <Text numberOfLines={2} style={styles.addons}>
                  {line.addons.map(({ label }) => label).join(", ")}
                </Text>
              ) : null}
              <Text style={styles.itemPrice}>
                {formatAmd(
                  line.item.priceAmd +
                    line.addons.reduce((sum, addon) => sum + addon.priceAmd, 0),
                )}
              </Text>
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
                      <Ionicons name="fast-food-outline" size={25} color={colors.blue} />
                    )}
                    <TouchableOpacity
                      accessibilityLabel={`${t("food.addToCart")}: ${item.name}`}
                      accessibilityRole="button"
                      disabled={addingItemId === item.id}
                      onPress={() => {
                        selectedRecommendation.current = item;
                        void addRecommendationPress.run();
                      }}
                      style={styles.quickAdd}
                    >
                      <Ionicons name="add" size={18} color={Theme.brand.white} />
                    </TouchableOpacity>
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
            <Text style={styles.footerLabel}>{t("food.itemsSubtotal")}</Text>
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
          icon={<Ionicons name="arrow-forward" size={18} color={Theme.brand.white} />}
          style={styles.continueButton}
          textStyle={styles.continueText}
        />
      </View>
    </View>
  );
}

const createStyles = (colors: ThemePalette) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { gap: Theme.spacing.md, padding: Theme.spacing.lg, paddingBottom: 28 },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 4,
  },
  titleCopy: { gap: 4 },
  title: {
    color: colors.text,
    fontSize: Theme.typography.heading.fontSize,
    lineHeight: Theme.typography.heading.lineHeight,
    fontWeight: "700",
  },
  subtotal: { color: colors.text, fontSize: Theme.typography.body.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  cartCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.sm,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  darkCartCard: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  thumbnail: {
    width: 76,
    height: 76,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.inner,
    backgroundColor: colors.soft,
  },
  itemCopy: { flex: 1, gap: 4 },
  itemName: { color: colors.text, fontSize: Theme.typography.body.fontSize, lineHeight: Theme.typography.body.lineHeight, fontWeight: "600" },
  addons: { color: colors.muted, fontSize: Theme.typography.bodySmall.fontSize, lineHeight: Theme.typography.bodySmall.lineHeight },
  itemPrice: { color: colors.blue, fontSize: Theme.typography.body.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  stepper: {
    justifyContent: "center",
  },
  recommendationSection: { gap: Theme.spacing.md, marginTop: Theme.spacing.sm },
  sectionHeading: { gap: Theme.spacing.xxs },
  sectionTitle: { color: colors.text, fontSize: Theme.typography.heading.fontSize, fontWeight: "700" },
  sectionHint: { color: colors.muted, fontSize: Theme.typography.bodySmall.fontSize, lineHeight: Theme.typography.bodySmall.lineHeight },
  recommendationRow: { gap: Theme.spacing.sm, paddingRight: Theme.spacing.xxs },
  recommendationCard: { width: 152, gap: Theme.spacing.xs },
  recommendationImage: {
    position: "relative",
    width: 152,
    height: 116,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.inner,
    backgroundColor: colors.soft,
  },
  quickAdd: {
    position: "absolute",
    right: Theme.spacing.xs,
    bottom: Theme.spacing.xs,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.button,
    backgroundColor: colors.blue,
  },
  recommendationName: { color: colors.text, fontSize: Theme.typography.bodySmall.fontSize, lineHeight: Theme.typography.bodySmall.lineHeight, fontWeight: "600" },
  recommendationPrice: { color: colors.muted, fontSize: Theme.typography.bodySmall.fontSize, fontVariant: ["tabular-nums"] },
  footer: {
    gap: Theme.spacing.sm,
    paddingHorizontal: Theme.spacing.lg,
    paddingTop: Theme.spacing.md,
    paddingBottom: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.background,
  },
  footerSubtotal: { flexDirection: "row", justifyContent: "space-between" },
  footerLabel: { color: colors.muted, fontSize: Theme.typography.bodySmall.fontSize },
  footerAmount: { color: colors.text, fontSize: Theme.typography.body.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  continueButton: {
    minHeight: 56,
    borderRadius: Theme.radii.button,
    backgroundColor: colors.blue,
  },
  footerLabelGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xs,
  },
  itemCountBadge: {
    minWidth: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
    borderRadius: Theme.radii.pill,
    backgroundColor: colors.blue,
  },
  itemCountText: {
    color: Theme.brand.white,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  continueText: { color: Theme.brand.white, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
});
