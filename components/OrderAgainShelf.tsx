import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Image, ScrollView, StyleSheet, View } from "react-native";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import {
  getReorderableMerchants,
  reorderMerchantToCart,
  type HabitOrderVertical,
  type ReorderableMerchant,
} from "@/services/habits";
import { draftBasketItemCount } from "@/services/draftBaskets";

/**
 * "Order again" shelf: horizontal cards for merchants the user ordered from
 * before, scoped to a single vertical (restaurants vs magasins) so food and
 * retail history never mix. Tapping rebuilds the draft basket from the latest
 * order (fresh menu prices when reachable) and opens the real storefront.
 */
export function OrderAgainShelf({ vertical }: { vertical: HabitOrderVertical }) {
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const router = useRouter();
  const { language } = useLanguage();
  const [merchants, setMerchants] = useState<ReorderableMerchant[]>([]);
  const [reorderingId, setReorderingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getReorderableMerchants(vertical)
      .then((list) => {
        if (active) setMerchants(list);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [vertical]);

  const reorder = useCallback(
    async (merchant: ReorderableMerchant) => {
      if (reorderingId) return;
      selectionHaptic();
      setReorderingId(merchant.merchantId);
      try {
        const ready = await reorderMerchantToCart(merchant, language);
        if (!ready) return;
        router.push({
          pathname: "/services/food",
          params: merchant.retailCategory
            ? { store: merchant.merchantId }
            : { merchantId: merchant.merchantId },
        });
      } finally {
        setReorderingId(null);
      }
    },
    [language, reorderingId, router],
  );

  if (!merchants.length) return null;

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Order again</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {merchants.map((merchant) => {
          const itemCount = draftBasketItemCount(merchant.items);
          const busy = reorderingId === merchant.merchantId;
          return (
            <View key={merchant.merchantId} style={styles.card}>
              <TapScale
                accessibilityRole="button"
                accessibilityLabel={`Order again from ${merchant.merchantName}`}
                onPress={() => void reorder(merchant)}
                style={styles.cardBody}
              >
                {merchant.merchantImageUrl ? (
                  <Image
                    source={{ uri: merchant.merchantImageUrl }}
                    style={styles.image}
                  />
                ) : (
                  <View style={[styles.image, styles.imageFallback]}>
                    <Ionicons
                      name={
                        merchant.retailCategory
                          ? "bag-handle-outline"
                          : "restaurant-outline"
                      }
                      size={22}
                      color={tokens.colors.textMuted}
                    />
                  </View>
                )}
                <Text numberOfLines={1} style={styles.name}>
                  {merchant.merchantName}
                </Text>
                <Text numberOfLines={1} style={styles.meta}>
                  {itemCount} item{itemCount === 1 ? "" : "s"}
                  {merchant.timesOrdered > 1
                    ? ` · ordered ${merchant.timesOrdered}×`
                    : ""}
                </Text>
              </TapScale>
              <TapScale
                accessibilityRole="button"
                accessibilityLabel={`Reorder ${merchant.merchantName}`}
                disabled={busy}
                onPress={() => void reorder(merchant)}
                style={[styles.reorderButton, busy && styles.reorderButtonBusy]}
              >
                {busy ? (
                  <ActivityIndicator size="small" color={tokens.colors.onPrimary} />
                ) : (
                  <>
                    <Ionicons name="refresh" size={13} color={tokens.colors.onPrimary} />
                    <Text style={styles.reorderText}>Order again</Text>
                  </>
                )}
              </TapScale>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) =>
  StyleSheet.create({
    wrap: { marginBottom: tokens.spacing.sm },
    title: {
      color: tokens.colors.text,
      fontSize: tokens.typography.body.fontSize,
      fontWeight: "700",
      marginBottom: tokens.spacing.xs,
      paddingHorizontal: tokens.spacing.md,
    },
    row: { paddingHorizontal: tokens.spacing.md, gap: tokens.spacing.sm },
    card: {
      width: 168,
      borderRadius: tokens.radii.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
      overflow: "hidden",
    },
    cardBody: { padding: tokens.spacing.sm, gap: tokens.spacing.xs },
    image: {
      width: "100%",
      height: 64,
      borderRadius: tokens.radii.inner,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    imageFallback: { alignItems: "center", justifyContent: "center" },
    name: {
      color: tokens.colors.text,
      fontSize: tokens.typography.caption.fontSize,
      fontWeight: "700",
    },
    meta: {
      color: tokens.colors.textMuted,
      fontSize: tokens.typography.captionSmall.fontSize,
    },
    reorderButton: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 4,
      marginHorizontal: tokens.spacing.sm,
      marginBottom: tokens.spacing.sm,
      paddingVertical: 8,
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.blue,
    },
    reorderButtonBusy: { opacity: 0.6 },
    reorderText: {
      color: tokens.colors.onPrimary,
      fontSize: tokens.typography.captionSmall.fontSize,
      fontWeight: "700",
    },
  });

