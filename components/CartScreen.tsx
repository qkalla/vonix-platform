import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Theme } from "@/constants/Theme";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import type { FoodAddon, FoodMenuItem, FoodOrderLine } from "@/services/foodOrders";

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
  const [addingItemId, setAddingItemId] = useState<string | null>(null);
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
                <Ionicons name="restaurant-outline" size={22} color={Theme.colors.blue} />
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
              <TouchableOpacity
                accessibilityLabel={t("food.decreaseQuantity")}
                accessibilityRole="button"
                onPress={() => onChangeQuantity(line.key, -1)}
                style={styles.stepperButton}
              >
                <Ionicons name="remove" size={17} color={Theme.colors.text} />
              </TouchableOpacity>
              <Text style={styles.quantity}>{line.quantity}</Text>
              <TouchableOpacity
                accessibilityLabel={t("food.increaseQuantity")}
                accessibilityRole="button"
                onPress={() => onChangeQuantity(line.key, 1)}
                style={[styles.stepperButton, styles.stepperAdd]}
              >
                <Ionicons name="add" size={17} color="#FFFFFF" />
              </TouchableOpacity>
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
                      <Ionicons name="fast-food-outline" size={25} color={Theme.colors.blue} />
                    )}
                    <TouchableOpacity
                      accessibilityLabel={`${t("food.addToCart")}: ${item.name}`}
                      accessibilityRole="button"
                      disabled={addingItemId === item.id}
                      onPress={() => {
                        setAddingItemId(item.id);
                        onAddRecommendation(item);
                        setAddingItemId(null);
                      }}
                      style={styles.quickAdd}
                    >
                      <Ionicons name="add" size={18} color="#FFFFFF" />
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
          <Text style={styles.footerLabel}>{t("food.itemsSubtotal")}</Text>
          <Text style={styles.footerAmount}>{formatAmd(subtotal)}</Text>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          disabled={!lines.length}
          onPress={onContinue}
          style={[styles.continueButton, !lines.length && styles.disabled]}
        >
          <Text style={styles.continueText}>{t("food.continueCheckout")}</Text>
          <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  content: { gap: 12, padding: 15, paddingBottom: 18 },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 4,
  },
  titleCopy: { gap: 4 },
  title: { color: Theme.colors.text, fontSize: 20, fontWeight: "900" },
  subtotal: { color: Theme.colors.text, fontSize: 14, fontWeight: "900" },
  cartCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: 17,
    backgroundColor: Theme.colors.surface,
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  darkCartCard: {
    backgroundColor: "#111111",
    borderWidth: 0,
    borderColor: "transparent",
  },
  thumbnail: {
    width: 66,
    height: 66,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: Theme.colors.soft,
  },
  itemCopy: { flex: 1, gap: 4 },
  itemName: { color: Theme.colors.text, fontSize: 12, fontWeight: "800" },
  addons: { color: Theme.colors.muted, fontSize: 10, lineHeight: 14 },
  itemPrice: { color: Theme.colors.blue, fontSize: 11, fontWeight: "900" },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    padding: 4,
    borderRadius: 15,
    backgroundColor: Theme.colors.soft,
  },
  stepperButton: {
    width: 29,
    height: 29,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: Theme.colors.surface,
  },
  stepperAdd: { backgroundColor: Theme.colors.blue },
  quantity: {
    minWidth: 17,
    color: Theme.colors.text,
    fontSize: 12,
    fontWeight: "900",
    textAlign: "center",
  },
  recommendationSection: { gap: 11, marginTop: 9 },
  sectionHeading: { gap: 4 },
  sectionTitle: { color: Theme.colors.text, fontSize: 16, fontWeight: "900" },
  sectionHint: { color: Theme.colors.muted, fontSize: 10 },
  recommendationRow: { gap: 10, paddingRight: 2 },
  recommendationCard: { width: 136, gap: 5 },
  recommendationImage: {
    position: "relative",
    width: 136,
    height: 106,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
    backgroundColor: Theme.colors.soft,
  },
  quickAdd: {
    position: "absolute",
    right: 7,
    bottom: 7,
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: Theme.colors.blue,
  },
  recommendationName: { color: Theme.colors.text, fontSize: 11, fontWeight: "800" },
  recommendationPrice: { color: Theme.colors.muted, fontSize: 10 },
  footer: {
    gap: 10,
    paddingHorizontal: 15,
    paddingTop: 10,
    paddingBottom: 10,
    borderTopWidth: 1,
    borderTopColor: Theme.colors.border,
    backgroundColor: Theme.colors.background,
  },
  footerSubtotal: { flexDirection: "row", justifyContent: "space-between" },
  footerLabel: { color: Theme.colors.muted, fontSize: 11 },
  footerAmount: { color: Theme.colors.text, fontSize: 12, fontWeight: "900" },
  continueButton: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 16,
    backgroundColor: Theme.colors.blue,
  },
  continueText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
  disabled: { opacity: 0.45 },
});
