import {
  AppText as Text,
  Divider,
  EmptyState,
  PrimaryButton,
  ProgressBar,
  QuantityStepper,
  SectionHeader,
  Skeleton,
  TextField,
} from "@/components/ui";
import { ProductGridCard } from "@/components/commerce/ProductCards";
import { CommerceOfflineBanner } from "@/components/commerce/Skeletons";
import { ScreenHeader } from "@/components/ScreenHeader";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import {
  deleteDraftBasket,
  draftBasketFromCart,
  loadDraftBaskets,
  saveDraftBasket,
  type DraftBasket,
} from "@/services/draftBaskets";
import {
  getRestaurantMenu,
  type FoodMenuItem,
} from "@/services/foodOrders";
import { selectionHaptic } from "@/services/haptics";
import { isExplicitlySignedOut, useAuthState } from "@/services/authState";
import { useLanguage } from "@/services/language";
import { cartLineTotalAmd, formatAmd } from "@/services/orderTotals";
import { useAppTheme } from "@/services/theme";
import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useState } from "react";
import {
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function CartScreen() {
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const router = useRouter();
  const auth = useAuthState();
  const signedIn =
    auth.status === "signedIn" &&
    !auth.isGuest &&
    !auth.deactivated &&
    !isExplicitlySignedOut();

  const [baskets, setBaskets] = useState<DraftBasket[]>([]);
  const [basketHoursLeft, setBasketHoursLeft] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [storeNote, setStoreNote] = useState("");
  const [recommendations, setRecommendations] = useState<FoodMenuItem[]>([]);

  const loadCart = useCallback(async () => {
    try {
      setLoading(true);
      const loaded = signedIn ? await loadDraftBaskets() : [];
      setBaskets(loaded);
      const expiresAt = loaded[0] ? Date.parse(loaded[0].expiresAt ?? "") : NaN;
      setBasketHoursLeft(
        Number.isFinite(expiresAt)
          ? Math.max(0, Math.ceil((expiresAt - Date.now()) / 3_600_000))
          : null,
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadCart();
    }, [loadCart]),
  );

  const activeBasket = baskets[0] ?? null;

  useEffect(() => {
    if (!activeBasket) return;
    let active = true;
    void getRestaurantMenu(activeBasket.merchantId, language)
      .then((res) => {
        if (!active) return;
        const inCartIds = new Set(activeBasket.items.map((i) => i.menuItemId));
        const filtered = res.items
          .filter((i) => !inCartIds.has(i.id) && !i.requiresPrescription && !i.soldOut)
          .slice(0, 6);
        setRecommendations(filtered);
      })
      .catch(() => {
        if (active) setRecommendations([]);
      });
    return () => {
      active = false;
    };
  }, [activeBasket?.merchantId, activeBasket?.items.length, language]);

  const updateItemQty = useCallback(
    async (lineKey: string, nextQty: number) => {
      if (!activeBasket) return;
      selectionHaptic();
      const nextItems = activeBasket.items
        .map((line) =>
          line.key === lineKey ? { ...line, quantity: nextQty } : line,
        )
        .filter((line) => line.quantity > 0);

      if (nextItems.length === 0) {
        await deleteDraftBasket(activeBasket.merchantId);
        setBaskets((prev) =>
          prev.filter((b) => b.merchantId !== activeBasket.merchantId),
        );
        return;
      }

      const updated = draftBasketFromCart({
        merchantId: activeBasket.merchantId,
        merchantName: activeBasket.merchantName,
        merchantImageUrl: activeBasket.merchantImageUrl,
        storeCategory: activeBasket.storeCategory,
        retailCategory: activeBasket.retailCategory,
        items: nextItems,
        deliveryMinutes: activeBasket.deliveryMinutes,
        createdAt: activeBasket.createdAt,
      });
      if (updated) {
        if (signedIn) await saveDraftBasket(updated);
        setBaskets((prev) =>
          prev.map((b) =>
            b.merchantId === updated.merchantId ? { ...updated, createdAt: activeBasket.createdAt, expiresAt: activeBasket.expiresAt } : b,
          ),
        );
      }
    },
    [activeBasket],
  );

  const quickAddRecommendation = useCallback(
    async (item: FoodMenuItem) => {
      if (!activeBasket) return;
      if (item.optionGroups.some((g) => g.required)) {
        router.push(
          `/store/${activeBasket.merchantId}?item=${encodeURIComponent(item.id)}` as never,
        );
        return;
      }
      selectionHaptic();
      const key = `${item.id}-`;
      const nextItems = [
        ...activeBasket.items,
        {
          key,
          menuItemId: item.id,
          quantity: 1,
          selectedAddons: [],
          item,
          addons: [],
        },
      ];
      const updated = draftBasketFromCart({
        merchantId: activeBasket.merchantId,
        merchantName: activeBasket.merchantName,
        merchantImageUrl: activeBasket.merchantImageUrl,
        storeCategory: activeBasket.storeCategory,
        retailCategory: activeBasket.retailCategory,
        items: nextItems,
        deliveryMinutes: activeBasket.deliveryMinutes,
        createdAt: activeBasket.createdAt,
      });
      if (updated) {
        if (signedIn) await saveDraftBasket(updated);
        setBaskets((prev) =>
          prev.map((b) =>
            b.merchantId === updated.merchantId ? { ...updated, createdAt: activeBasket.createdAt, expiresAt: activeBasket.expiresAt } : b,
          ),
        );
      }
    },
    [activeBasket, router],
  );



  const freeThreshold = undefined;
  const remainingForFree =
    typeof freeThreshold === "number" && activeBasket
      ? Math.max(0, freeThreshold - activeBasket.totalAmd)
      : 0;
  const freeProgress =
    typeof freeThreshold === "number" && freeThreshold > 0 && activeBasket
      ? Math.min(1, activeBasket.totalAmd / freeThreshold)
      : 0;

  if (loading) {
    return (
      <SafeAreaView
        edges={["top", "bottom"]}
        style={[styles.screen, { backgroundColor: tokens.colors.background }]}
      >
        <StatusBar style={darkMode ? "light" : "dark"} />
        <ScreenHeader title={t("cart.title")} buttonMode="back" />
        <View style={{ paddingHorizontal: 20, gap: 14, marginTop: 12 }}>
          <Skeleton width="45%" height={16} radius={6} />
          <Skeleton width="100%" height={76} radius={12} />
          <Skeleton width="100%" height={76} radius={12} />
        </View>
      </SafeAreaView>
    );
  }

  if (!activeBasket || activeBasket.items.length === 0) {
    return (
      <SafeAreaView
        edges={["top", "bottom"]}
        style={[styles.screen, { backgroundColor: tokens.colors.background }]}
      >
        <StatusBar style={darkMode ? "light" : "dark"} />
        <ScreenHeader title={t("cart.title")} buttonMode="back" />
        <View style={styles.emptyWrap}>
          <EmptyState
            icon="cart-outline"
            title={t("cart.emptyCart")}
            description={t("cart.emptySubtitle")}
            action={
              <PrimaryButton
                label={t("food.hubTitle")}
                onPress={() => router.push("/(tabs)/food")}
              />
            }
          />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={["top", "bottom"]}
      style={[styles.screen, { backgroundColor: tokens.colors.background }]}
    >
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader
        title={`${t("cart.title")} · ${activeBasket.merchantName}`}
        buttonMode="back"
      />

      <ScrollView
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <CommerceOfflineBanner />

        {basketHoursLeft !== null ? (
          <View style={styles.validityRow}>
            <Ionicons
              name="time-outline"
              size={14}
              color={tokens.colors.textMuted}
            />
            <Text variant="caption" style={{ color: tokens.colors.textMuted }}>
              {basketHoursLeft >= 48
                ? t("basket.savedFor")
                : t("basket.hoursLeft").replace("{{hours}}", String(basketHoursLeft))}
            </Text>
          </View>
        ) : null}

        {/* Free delivery progress bar ONLY when store threshold exists */}
        {typeof freeThreshold === "number" && freeThreshold > 0 ? (
          <View
            style={[
              styles.progressCard,
              {
                backgroundColor: tokens.colors.surfaceMuted,
                borderColor: tokens.colors.border,
              },
            ]}
          >
            <View style={styles.progressHeader}>
              <Text
                variant="label"
                weight="semibold"
                style={{
                  color:
                    remainingForFree === 0
                      ? tokens.colors.success
                      : tokens.colors.text,
                }}
              >
                {remainingForFree === 0
                  ? t("cart.freeDeliveryUnlocked")
                  : `${t("cart.freeDeliveryProgress")} · ${formatAmd(remainingForFree)}`}
              </Text>
            </View>
            <ProgressBar progress={freeProgress} />
          </View>
        ) : null}

        {/* Item rows */}
        <View style={styles.itemsList}>
          {activeBasket.items.map((line) => {
            const photo = line.item.photoAsset
              ? line.item.photoAsset
              : line.item.photoUrl
                ? { uri: line.item.photoUrl }
                : undefined;
            const linePrice = cartLineTotalAmd({
              priceAmd: line.item.priceAmd,
              quantity: line.quantity,
              addons: line.addons,
            });
            const optionsCaption = (line.addons ?? [])
              .map((a) => a.label)
              .join(", ");

            return (
              <View
                key={line.key}
                style={[
                  styles.itemRow,
                  { borderBottomColor: tokens.colors.divider },
                ]}
              >
                {photo ? (
                  <Image
                    source={photo}
                    resizeMode="cover"
                    style={styles.itemPhoto}
                  />
                ) : null}

                <View style={styles.itemCopy}>
                  <Text
                    variant="cardTitleCompact"
                    numberOfLines={2}
                    style={{ color: tokens.colors.text }}
                  >
                    {line.item.name}
                  </Text>
                  {optionsCaption ? (
                    <Text
                      variant="captionSmall"
                      numberOfLines={2}
                      style={{ color: tokens.colors.textMuted, marginTop: 2 }}
                    >
                      {optionsCaption}
                    </Text>
                  ) : null}
                  <Text
                    variant="bodyCompact"
                    weight="bold"
                    tabular
                    style={{ color: tokens.colors.text, marginTop: 6 }}
                  >
                    {formatAmd(linePrice)}
                  </Text>
                </View>

                <QuantityStepper
                  value={line.quantity}
                  minimum={0}
                  maximum={20}
                  onChange={(next) => void updateItemQty(line.key, next)}
                />
              </View>
            );
          })}
        </View>

        <TapScale
          accessibilityRole="button"
          accessibilityLabel="See menu"
          onPress={() => {
            selectionHaptic();
            router.push(`/store/${activeBasket.merchantId}` as never);
          }}
          style={styles.seeMenuLink}
        >
          <Text variant="label" weight="semibold" style={{ color: tokens.colors.text, textDecorationLine: "underline" }}>
            See menu
          </Text>
        </TapScale>

        {/* Store note */}
        <View style={{ marginTop: 16 }}>
          <TextField
            value={storeNote}
            onChangeText={setStoreNote}
            placeholder={t("cart.storeNotePlaceholder")}
          />
        </View>

        {/* You might also like */}
        {activeBasket && recommendations.length > 0 ? (
          <View style={{ marginTop: 24 }}>
            <Divider style={{ marginBottom: 16 }} />
            <SectionHeader title={t("cart.youMightAlsoLike")} />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 12 }}
            >
              {recommendations.map((rec) => (
                <View key={rec.id} style={{ width: 158 }}>
                  <ProductGridCard
                    item={rec}
                    quantity={0}
                    onPress={(it) =>
                      router.push(
                        `/store/${activeBasket.merchantId}?item=${encodeURIComponent(it.id)}` as never,
                      )
                    }
                    onQuickAdd={(it) => void quickAddRecommendation(it)}
                    onIncrement={() => {}}
                    onDecrement={() => {}}
                  />
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}
      </ScrollView>

      {/* Sticky bottom CTA */}
      <View
        style={[
          styles.stickyBottom,
          {
            backgroundColor: tokens.colors.background,
            borderTopColor: tokens.colors.divider,
          },
        ]}
      >
        <View style={styles.totalSummaryRow}>
          <Text variant="label" style={{ color: tokens.colors.textMuted }}>
            {`${activeBasket.itemCount} ${activeBasket.itemCount === 1 ? "item" : "items"}`}
          </Text>
          <Text
            variant="cardTitle"
            weight="bold"
            tabular
            style={{ color: tokens.colors.text }}
          >
            {formatAmd(activeBasket.totalAmd)}
          </Text>
        </View>
        <PrimaryButton
          label={t("cart.continueToCheckout")}
          onPress={() => {
            selectionHaptic();
            router.push(
              storeNote.trim()
                ? (`/checkout?note=${encodeURIComponent(storeNote.trim())}` as never)
                : "/checkout",
            );
          }}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  emptyWrap: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  validityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 10,
  },
  progressCard: {
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    gap: 8,
    marginBottom: 12,
  },
  progressHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  itemsList: {
    marginTop: 4,
  },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  itemPhoto: {
    width: 52,
    height: 52,
    borderRadius: 10,
  },
  seeMenuLink: {
    alignSelf: "flex-start",
    paddingVertical: 10,
  },
  itemCopy: {
    flex: 1,
  },
  stickyBottom: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  totalSummaryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
});
