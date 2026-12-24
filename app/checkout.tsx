import {
  AppText as Text,
  Chip,
  Divider,
  EmptyState,
  PriceRow,
  PrimaryButton,
  Radio,
  SegmentedControl,
  Skeleton,
  Switch,
  TextField,
  TopBar,
} from "@/components/ui";
import { CommerceOfflineBanner } from "@/components/commerce/Skeletons";
import { VonixMap } from "@/components/map/VonixMap";
import { useTokens } from "@/components/ui/useTokens";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";
import {
  deleteDraftBasket,
  loadDraftBaskets,
  type DraftBasket,
} from "@/services/draftBaskets";
import {
  getFoodCheckoutQuote,
  isFoodCheckoutQuoteExpired,
  placeFoodOrder,
  type FoodCheckoutQuote,
} from "@/services/foodOrders";
import { recordHabitOrder } from "@/services/habits";
import { isExplicitlySignedOut, useAuthState } from "@/services/authState";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { useUiText } from "@/components/ui/i18n";
import { formatAmd } from "@/services/orderTotals";
import {
  applyPromo,
  maintenanceServiceForStoreCategory,
  type AppliedPromo,
} from "@/services/promotions";
import { useAppTheme } from "@/services/theme";
import { selectDestination } from "@/store/vonixSlices";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSelector } from "react-redux";
import { AuthRequiredError } from "@/services/authGuard";
import { ApiError } from "@/services/api";

type HandoffOption = "leave_at_door" | "meet_outside" | "call_on_arrival";
type UnavailableAction = "remove" | "call";

/** Server error codes that mean the shopper must review a refreshed quote. */
const QUOTE_RETRY_CODES = new Set([
  "QUOTE_EXPIRED",
  "QUOTE_MISMATCH",
  "QUOTE_CHANGED",
  "QUOTE_INVALID",
  "WELCOME_PROMO_CHANGED",
]);

function retryableQuoteFailure(cause: unknown): boolean {
  return (
    cause instanceof TypeError ||
    (cause instanceof ApiError &&
      (cause.status === 408 || cause.status === 429 || cause.status >= 500))
  );
}

export default function CheckoutScreen() {
  const { language, t } = useLanguage();
  const { tt } = useUiText();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const sectionCard = useMemo(
    () => ({
      backgroundColor: tokens.colors.surface,
      borderColor: tokens.colors.divider,
    }),
    [tokens.colors.surface, tokens.colors.divider],
  );
  const router = useRouter();
  const auth = useAuthState();
  const signedIn =
    auth.status === "signedIn" &&
    !auth.isGuest &&
    !auth.deactivated &&
    !isExplicitlySignedOut();
  const { promoCode: promoParam, note: initialNote } = useLocalSearchParams<{
    promoCode?: string;
    note?: string;
  }>();
  const { origin: liveOrigin } = useLiveOrigin();
  const selectedPlace = useSelector(selectDestination) ?? liveOrigin;

  const [basket, setBasket] = useState<DraftBasket | null>(null);
  const [loading, setLoading] = useState(true);
  const [quote, setQuote] = useState<FoodCheckoutQuote | null>(null);
  const [requote, setRequote] = useState(false);
  const [quoteError, setQuoteError] = useState(false);
  const [quoteErrorMessage, setQuoteErrorMessage] = useState<string | null>(null);
  /** True when the store does not deliver to the selected address. */
  const [quoteOutOfZone, setQuoteOutOfZone] = useState(false);
  const [quoteRetryVersion, setQuoteRetryVersion] = useState(0);
  const quoteRetryVersionRef = useRef(0);
  const [orderError, setOrderError] = useState<string | null>(null);
  /** True when order placement failed because the address left the zone. */
  const [orderOutOfZone, setOrderOutOfZone] = useState(false);
  const [placing, setPlacing] = useState(false);

  const [deliveryMode, setDeliveryMode] = useState<"delivery" | "pickup">(
    "delivery",
  );
  const [apt, setApt] = useState("");
  const [entrance, setEntrance] = useState("");
  const [floor, setFloor] = useState("");
  const [handoff, setHandoff] = useState<HandoffOption>("meet_outside");
  const [includeCutlery, setIncludeCutlery] = useState(false);
  const [notes, setNotes] = useState(
    typeof initialNote === "string" ? initialNote : "",
  );
  const [unavailableAction, setUnavailableAction] =
    useState<UnavailableAction>("remove");
  const [promoCode, setPromoCode] = useState(
    typeof promoParam === "string" ? promoParam.trim().toUpperCase() : "",
  );
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromo | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "CARD" | "WALLET">("CASH");
  const [scheduledFor, setScheduledFor] = useState<string | null>(null);

  const deliveryCoords = selectedPlace?.location;
  const deliveryAddress = selectedPlace?.description?.trim() || "";
  const deliveryDisplayAddress =
    deliveryAddress ||
    quote?.resolvedDeliveryAddress ||
    t("checkout.chooseAddress");

  const reloadBasket = useCallback(async () => {
    const baskets = signedIn ? await loadDraftBaskets() : [];
    setBasket(baskets[0] ?? null);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        setLoading(true);
        await reloadBasket();
      } finally {
        setLoading(false);
      }
    })();
  }, [reloadBasket]);

  // Quantity/address edits made on the store or basket screens while this
  // screen sits in the stack must invalidate the quote on return.
  useFocusEffect(
    useCallback(() => {
      void reloadBasket().catch(() => undefined);
    }, [reloadBasket]),
  );

  const quoteItems = useMemo(
    () =>
      basket?.items.map((l) => ({
        menuItemId: l.menuItemId,
        quantity: l.quantity,
        selectedAddons: l.selectedAddons,
      })) ?? [],
    [basket],
  );

  /**
   * Every input that can change the server quote. Any change invalidates the
   * cached quoteId and triggers a debounced re-quote so Place order is never
   * bound to stale cart state.
   */
  const quoteSignature = useMemo(() => {
    if (!basket || basket.items.length === 0) return "";
    return JSON.stringify({
      merchantId: basket.merchantId,
      lat: deliveryCoords?.lat ?? null,
      lng: deliveryCoords?.lng ?? null,
      address: deliveryAddress,
      mode: deliveryMode,
      cutlery: includeCutlery,
      promo: appliedPromo?.code ?? null,
      notes: notes.trim(),
      items: quoteItems,
    });
  }, [
    basket,
    deliveryCoords?.lat,
    deliveryCoords?.lng,
    deliveryAddress,
    deliveryMode,
    includeCutlery,
    appliedPromo?.code,
    notes,
    quoteItems,
  ]);

  const fetchQuote = useCallback(
    async (signal?: AbortSignal) => {
      if (!basket || basket.items.length === 0) {
        throw new Error("Cart is empty.");
      }
      for (let attempt = 0; ; attempt += 1) {
        try {
          return await getFoodCheckoutQuote({
            restaurantId: basket.merchantId,
            ...(deliveryCoords ? { deliveryLocation: deliveryCoords } : {}),
            deliveryAddress,
            items: quoteItems,
            language,
            fulfillmentMode: deliveryMode,
            includeCutlery,
            signal,
            ...(appliedPromo?.code ? { promoCode: appliedPromo.code } : {}),
          });
        } catch (cause) {
          if (attempt >= 1 || !retryableQuoteFailure(cause) || signal?.aborted) {
            throw cause;
          }
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
    },
    [
      basket,
      deliveryCoords?.lat,
      deliveryCoords?.lng,
      deliveryAddress,
      quoteItems,
      language,
      deliveryMode,
      includeCutlery,
      appliedPromo?.code,
    ],
  );

  const retryQuote = useCallback(() => {
    const nextVersion = quoteRetryVersionRef.current + 1;
    quoteRetryVersionRef.current = nextVersion;
    setQuote(null);
    setQuoteError(false);
    setQuoteErrorMessage(null);
    setQuoteOutOfZone(false);
    setOrderOutOfZone(false);
    setRequote(true);
    setQuoteRetryVersion(nextVersion);
  }, []);

  useEffect(() => {
    if (!quoteSignature) {
      setQuote(null);
      setRequote(false);
      setQuoteError(false);
      setQuoteErrorMessage(null);
      return undefined;
    }
    let alive = true;
    const requestVersion = quoteRetryVersion;
    const controller = new AbortController();
    // Invalidate immediately: the old quoteId must never be used for the
    // new cart state while the fresh quote is in flight.
    setQuote(null);
    setRequote(true);
    setQuoteError(false);
    setQuoteErrorMessage(null);
    const timer = setTimeout(() => {
      void fetchQuote(controller.signal)
        .then((liveQuote) => {
          if (!alive || requestVersion !== quoteRetryVersionRef.current) return;
          setQuote(liveQuote);
          setRequote(false);
          setQuoteError(false);
          setQuoteErrorMessage(null);
          setQuoteOutOfZone(false);
          setOrderOutOfZone(false);
        })
        .catch((cause) => {
          if (!alive || requestVersion !== quoteRetryVersionRef.current) return;
          console.warn("Could not retrieve checkout quote.", cause);
          setQuote(null);
          setQuoteError(true);
          const outOfZone =
            cause instanceof ApiError && cause.code === "OUT_OF_DELIVERY_ZONE";
          setQuoteOutOfZone(outOfZone);
          setQuoteErrorMessage(
            outOfZone
              ? tt(
                  "food.outOfZoneCheckout",
                  "This store doesn't deliver to the new address",
                )
              : cause instanceof ApiError && cause.code === "OUT_OF_SERVICE_AREA"
                ? t("serviceArea.unavailable")
                : cause instanceof ApiError || cause instanceof AuthRequiredError
                  ? cause.message.trim() || null
                  : null,
          );
          setRequote(false);
        });
    }, 400);
    return () => {
      alive = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [quoteSignature, fetchQuote, quoteRetryVersion]);

  const discountAmd = quote?.promoDiscountAmd ?? 0;
  const finalTotalAmd = quote?.totalAmd;

  const storeAvailability = quote?.availability ?? null;
  const storeClosed = storeAvailability ? !storeAvailability.openNow : false;
  const scheduleRequired = storeClosed;
  // Scheduled orders placed while a store is closed are card-only.
  const effectivePaymentMethod =
    storeClosed && scheduledFor ? "CARD" : paymentMethod;

  const scheduleSlots = useMemo(() => {
    if (!storeAvailability?.opensAt) return [] as { label: string; iso: string }[];
    const base = new Date(storeAvailability.opensAt).getTime();
    if (Number.isNaN(base)) return [];
    const offsets = [0, 30, 60, 120];
    return offsets.map((minutes) => {
      const date = new Date(base + minutes * 60_000);
      return {
        label: date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        iso: date.toISOString(),
      };
    });
  }, [storeAvailability?.opensAt]);

  const isGroceryOrRetail =
    basket?.storeCategory === "grocery" || Boolean(basket?.retailCategory);

  const handleApplyPromo = useCallback(() => {
    const normalized = promoCode.trim().toUpperCase();
    if (!normalized || !basket) return;
    if (!quote) {
      setPromoError(t("food.quoteUnavailable"));
      return;
    }
    selectionHaptic();
    const vertical = basket.retailCategory ? "magasins" : "restaurants";
    const res = applyPromo(
      normalized,
      quote.itemSubtotalAmd,
      vertical,
      quote.deliveryFeeAmd,
    );
    if (res.success && res.appliedPromo) {
      setAppliedPromo(res.appliedPromo);
      setPromoError(null);
    } else {
      // Allow private/hidden OPS promo codes to validate directly against the server quote endpoint.
      setAppliedPromo({
        code: normalized,
        title: normalized,
        discountType: "fixed_amd",
        discountValue: 0,
        discountAmd: 0,
      });
      setPromoError(null);
    }
  }, [promoCode, basket, quote, t]);

  const disabledReason = useMemo(() => {
    if (!basket || basket.items.length === 0) return t("cart.emptyCart");
    if (deliveryMode === "delivery" && quote?.requiresAddressSelection) {
      return t("checkout.chooseAddress");
    }
    if (quote && !quote.meetsMinimumOrder) {
      return `Minimum order: ${formatAmd(quote.minimumOrderAmd)}`;
    }
    return null;
  }, [basket, deliveryMode, quote, t]);

  const handlePlaceOrder = useCallback(async () => {
    if (placing || !basket || !quote || disabledReason) return;
    setPlacing(true);
    setOrderError(null);
    setOrderOutOfZone(false);
    selectionHaptic();

    const detailParts = [
      deliveryMode === "pickup" ? "Self pick-up" : `Handoff: ${handoff}`,
      apt.trim() ? `Apt ${apt.trim()}` : "",
      entrance.trim() ? `Entrance ${entrance.trim()}` : "",
      floor.trim() ? `Floor ${floor.trim()}` : "",
      includeCutlery ? "Include cutlery" : "",
      isGroceryOrRetail
        ? `If unavailable: ${unavailableAction === "call" ? "Call me" : "Remove it"}`
        : "",
      appliedPromo ? `Promo: ${appliedPromo.code}` : "",
      notes.trim(),
    ].filter(Boolean);

    const quoteParams = () => ({
      restaurantId: basket.merchantId,
      ...(deliveryCoords ? { deliveryLocation: deliveryCoords } : {}),
      deliveryAddress,
      items: basket.items.map((l) => ({
        menuItemId: l.menuItemId,
        quantity: l.quantity,
        selectedAddons: l.selectedAddons,
      })),
      language,
      fulfillmentMode: deliveryMode,
      includeCutlery,
      ...(appliedPromo?.code ? { promoCode: appliedPromo.code } : {}),
    });
    const submitWithQuote = (quoteId: string) =>
      placeFoodOrder({
        ...quoteParams(),
        quoteId,
        scheduledFor: scheduledFor ?? undefined,
        paymentMethod: effectivePaymentMethod,
        specialInstructions: detailParts.join(" · "),
        merchantName: basket.merchantName,
        commerceService: maintenanceServiceForStoreCategory(
          basket.storeCategory,
        ),
      });

    try {
      if (isFoodCheckoutQuoteExpired(quote)) {
        setQuote(null);
        setQuoteError(false);
        setQuoteErrorMessage(null);
        setRequote(true);
        const freshQuote = await fetchQuote();
        setQuote(freshQuote);
        setQuoteError(false);
        setQuoteErrorMessage(null);
        setRequote(false);
        setOrderError(t("food.quoteExpired"));
        return;
      }
      const order = await submitWithQuote(quote.quoteId);
      await recordHabitOrder({
        vertical: isGroceryOrRetail ? "magasins" : "restaurants",
        merchantId: basket.merchantId,
        merchantName: basket.merchantName,
        merchantImageUrl: basket.merchantImageUrl,
        storeCategory: basket.storeCategory,
        retailCategory: basket.retailCategory,
        items: basket.items,
      });
      await deleteDraftBasket(basket.merchantId);
      router.replace(`/order-tracking?orderId=${encodeURIComponent(order.id)}` as never);
    } catch (cause) {
      // AuthRequiredError means the sign-in sheet is already open.
      if (!(cause instanceof AuthRequiredError)) {
        if (
          cause instanceof ApiError &&
          cause.code === "OUT_OF_DELIVERY_ZONE"
        ) {
          // Structured server code: the address changed after the quote was
          // issued and no longer falls inside the branch zone. Keep the basket,
          // drop the stale quote, and offer the one-tap address fix.
          setQuote(null);
          setOrderOutOfZone(true);
          setOrderError(
            tt(
              "food.outOfZoneCheckout",
              "This store doesn't deliver to the new address",
            ),
          );
        } else if (
          cause instanceof ApiError &&
          QUOTE_RETRY_CODES.has(cause.code ?? "")
        ) {
          setOrderError(t("food.quoteExpired"));
          retryQuote();
        } else {
          if (isFoodCheckoutQuoteExpired(quote)) {
            setQuote(null);
            setQuoteError(true);
            setQuoteErrorMessage(null);
            setRequote(false);
          }
          setOrderError(t("food.orderErrorBody"));
        }
      }
    } finally {
      setPlacing(false);
    }
  }, [
    placing,
    basket,
    disabledReason,
    deliveryMode,
    handoff,
    apt,
    entrance,
    floor,
    includeCutlery,
    isGroceryOrRetail,
    unavailableAction,
    appliedPromo,
    notes,
    quote,
    fetchQuote,
    retryQuote,
    deliveryCoords,
    deliveryAddress,
    scheduledFor,
    effectivePaymentMethod,
    language,
    router,
    t,
  ]);

  if (loading) {
    return (
      <SafeAreaView
        edges={["top", "bottom"]}
        style={[styles.screen, { backgroundColor: tokens.colors.background }]}
      >
        <StatusBar style={darkMode ? "light" : "dark"} />
        <TopBar title={t("food.orderSummary")} fallbackRoute="/(tabs)" />
        <View style={{ paddingHorizontal: 20, gap: 14, marginTop: 12 }}>
          <Skeleton width="100%" height={42} radius={12} />
          <Skeleton width="100%" height={120} radius={16} />
          <Skeleton width="70%" height={20} radius={6} />
          <Skeleton width="100%" height={90} radius={12} />
        </View>
      </SafeAreaView>
    );
  }

  if (!basket || basket.items.length === 0) {
    return (
      <SafeAreaView
        edges={["top", "bottom"]}
        style={[styles.screen, { backgroundColor: tokens.colors.background }]}
      >
        <StatusBar style={darkMode ? "light" : "dark"} />
        <TopBar title={t("food.orderSummary")} fallbackRoute="/(tabs)" />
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
      <TopBar title={t("food.orderSummary")} fallbackRoute="/(tabs)" />

      <ScrollView
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <CommerceOfflineBanner />

        {/* Delivery vs Self pick-up */}
        <SegmentedControl
          value={
            deliveryMode === "delivery"
              ? t("checkout.delivery")
              : t("checkout.pickup")
          }
          onChange={(v) =>
            setDeliveryMode(
              v === t("checkout.pickup") ? "pickup" : "delivery",
            )
          }
          options={[t("checkout.delivery"), t("checkout.pickup")]}
        />

        {deliveryMode === "delivery" ? (
          <View style={[styles.section, sectionCard]}>
            {/* 120px MapLibre mini-map thumb (radius 16) */}
            <View style={styles.mapThumb}>
              {deliveryCoords ? (
                <VonixMap
                  darkMode={darkMode}
                  style={StyleSheet.absoluteFill}
                  initialCenter={deliveryCoords}
                />
              ) : (
                <View
                  style={[
                    styles.mapEmpty,
                    { backgroundColor: tokens.colors.surfaceMuted },
                  ]}
                >
                  <Ionicons
                    name="location-outline"
                    size={22}
                    color={tokens.colors.textMuted}
                  />
                  <Text
                    variant="captionSmall"
                    style={{ color: tokens.colors.textMuted }}
                  >
                    {t("checkout.chooseAddress")}
                  </Text>
                </View>
              )}
            </View>

            {/* Address row */}
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={deliveryDisplayAddress}
              onPress={() => {
                selectionHaptic();
                router.push("/location-picker");
              }}
              style={styles.addressRow}
            >
              <Ionicons
                name="location"
                size={20}
                color={tokens.colors.primary}
              />
              <View style={{ flex: 1 }}>
                <Text
                  variant="captionSmall"
                  style={{ color: tokens.colors.textMuted }}
                >
                  {t("food.deliverTo")}
                </Text>
                <Text
                  variant="cardTitleCompact"
                  numberOfLines={1}
                  style={{ color: tokens.colors.text }}
                >
                  {deliveryDisplayAddress}
                </Text>
              </View>
              <Ionicons
                name="chevron-forward"
                size={18}
                color={tokens.colors.textSubtle}
              />
            </TouchableOpacity>

            {/* [Apt] [Entrance] [Floor] */}
            <View style={styles.tripleInputs}>
              <View style={{ flex: 1 }}>
                <TextField
                  placeholder={t("checkout.apt")}
                  value={apt}
                  onChangeText={setApt}
                />
              </View>
              <View style={{ flex: 1 }}>
                <TextField
                  placeholder={t("checkout.entrance")}
                  value={entrance}
                  onChangeText={setEntrance}
                />
              </View>
              <View style={{ flex: 1 }}>
                <TextField
                  placeholder={t("checkout.floor")}
                  value={floor}
                  onChangeText={setFloor}
                />
              </View>
            </View>

            {/* Handoff chips */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.handoffRow}
            >
              <Chip
                label={t("checkout.leaveAtDoor")}
                selected={handoff === "leave_at_door"}
                onPress={() => setHandoff("leave_at_door")}
              />
              <Chip
                label={t("checkout.meetOutside")}
                selected={handoff === "meet_outside"}
                onPress={() => setHandoff("meet_outside")}
              />
              <Chip
                label={t("checkout.callOnArrival")}
                selected={handoff === "call_on_arrival"}
                onPress={() => setHandoff("call_on_arrival")}
              />
            </ScrollView>
          </View>
        ) : null}

        <Divider />

        {/* Order from <Store> itemized list */}
        <View style={[styles.section, sectionCard]}>
          <Text
            variant="sectionTitle"
            style={{ color: tokens.colors.text, marginBottom: 10 }}
          >
            {`Order from ${basket.merchantName}`}
          </Text>

          {basket.items.map((line) => (
            <View key={line.key} style={styles.orderLineRow}>
              <View
                style={[
                  styles.qtyBadge,
                  { backgroundColor: tokens.colors.surfaceMuted },
                ]}
              >
                <Text
                  variant="captionSmall"
                  weight="bold"
                  tabular
                  style={{ color: tokens.colors.text }}
                >
                  {`${line.quantity}×`}
                </Text>
              </View>
              <Text
                variant="bodyCompact"
                numberOfLines={2}
                style={{ color: tokens.colors.text, flex: 1 }}
              >
                {line.item.name}
              </Text>
            </View>
          ))}

          {!isGroceryOrRetail ? (
            <View style={{ marginTop: 10 }}>
              <Switch
                label={t("checkout.includeCutlery")}
                value={includeCutlery}
                onValueChange={setIncludeCutlery}
              />
            </View>
          ) : null}

          <View style={{ marginTop: 10 }}>
            <TextField
              placeholder={t("checkout.allergiesPlaceholder")}
              value={notes}
              onChangeText={setNotes}
            />
          </View>

          {isGroceryOrRetail ? (
            <View style={{ marginTop: 16 }}>
              <Text
                variant="label"
                weight="semibold"
                style={{ color: tokens.colors.text, marginBottom: 8 }}
              >
                {t("checkout.ifUnavailable")}
              </Text>
              <View style={{ gap: 10 }}>
                <Radio
                  selected={unavailableAction === "remove"}
                  onPress={() => setUnavailableAction("remove")}
                  label={t("checkout.removeIt")}
                />
                <Radio
                  selected={unavailableAction === "call"}
                  onPress={() => setUnavailableAction("call")}
                  label={t("checkout.callMe")}
                />
              </View>
            </View>
          ) : null}
        </View>

        {scheduleRequired ? (
          <>
            <Divider />
            <View style={[styles.section, sectionCard]}>
              <Text
                variant="sectionTitle"
                style={{ color: tokens.colors.text, marginBottom: 10 }}
              >
                {tt(
                      "checkout.scheduleOrder", "Schedule order")}
              </Text>
              <Text variant="bodyCompact" tone="muted" style={{ marginBottom: 10 }}>
                {storeAvailability?.opensAtLabel
                  ? tt(
                      "checkout.storeClosedOpensAt",
                      "This store is closed. Opens at {{time}} — pick a time to schedule your order.",
                    ).replace("{{time}}", storeAvailability.opensAtLabel)
                  : tt(
                      "checkout.storeClosed",
                      "This store is closed right now — schedule your order for when it opens.",
                    )}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {scheduleSlots.map((slot) => {
                  const selected = scheduledFor === slot.iso;
                  return (
                    <Chip
                      key={slot.iso}
                      label={slot.label}
                      selected={selected}
                      onPress={() => setScheduledFor(selected ? null : slot.iso)}
                    />
                  );
                })}
              </View>
              {scheduledFor ? (
                <Text variant="caption" tone="muted" style={{ marginTop: 8 }}>
                  {tt(
                      "checkout.scheduledSummary",
                    "Your order will be sent to the store at the scheduled time. Card payment required — you will not be charged until the store accepts.",
                  )}
                </Text>
              ) : (
                <Text variant="caption" tone="muted" style={{ marginTop: 8 }}>
                  {tt(
                      "checkout.scheduleHint",
                    "Select a time above to schedule, or come back when the store opens for immediate delivery.",
                  )}
                </Text>
              )}
            </View>
          </>
        ) : null}

        <Divider />

        {/* Payment */}
        <View style={[styles.section, sectionCard]}>
          <Text
            variant="sectionTitle"
            style={{ color: tokens.colors.text, marginBottom: 12 }}
          >
            {t("checkout.payment")}
          </Text>
          <View style={{ gap: 10 }}>
            {storeClosed && scheduledFor ? (
              <Text variant="bodyCompact" tone="muted">
                {tt(
                      "checkout.scheduledCardOnly",
                  "Scheduled orders for closed stores are card-only.",
                )}
              </Text>
            ) : null}
            <Radio
              selected={effectivePaymentMethod === "CASH"}
              disabled={storeClosed && Boolean(scheduledFor)}
              onPress={() => setPaymentMethod("CASH")}
              label={t("checkout.cashOnDelivery")}
            />
            <Radio
              selected={effectivePaymentMethod === "CARD"}
              onPress={() => setPaymentMethod("CARD")}
              label={t("checkout.cardIdram")}
            />
          </View>
        </View>

        <Divider />

        {/* Promo code */}
        <View style={[styles.section, sectionCard]}>
          <Text
            variant="sectionTitle"
            style={{ color: tokens.colors.text, marginBottom: 10 }}
          >
            {t("checkout.promoCode")}
          </Text>
          <View style={styles.promoRow}>
            <TextInput
              value={promoCode}
              onChangeText={(txt) => {
                setPromoCode(txt);
                setPromoError(null);
              }}
              placeholder={t("checkout.promoCode")}
              placeholderTextColor={tokens.colors.textSubtle}
              autoCapitalize="characters"
              style={[
                styles.promoInput,
                {
                  color: tokens.colors.text,
                  backgroundColor: tokens.colors.surfaceMuted,
                  borderColor: promoError
                    ? tokens.colors.danger
                    : tokens.colors.border,
                },
              ]}
            />
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t("checkout.apply")}
              onPress={handleApplyPromo}
              style={[
                styles.applyBtn,
                { backgroundColor: tokens.colors.primary },
              ]}
            >
              <Text
                variant="label"
                weight="semibold"
                style={{ color: tokens.colors.onPrimary }}
              >
                {t("checkout.apply")}
              </Text>
            </TouchableOpacity>
          </View>
          {promoError ? (
            <Text
              variant="captionSmall"
              style={{ color: tokens.colors.danger, marginTop: 6 }}
            >
              {promoError}
            </Text>
          ) : appliedPromo ? (
            <View style={styles.appliedRow}>
              <Text
                variant="captionSmall"
                weight="semibold"
                style={{ color: tokens.colors.success }}
              >
                {quote
                  ? quote.promoDiscountAmd > 0
                    ? `${appliedPromo.code} · -${formatAmd(quote.promoDiscountAmd)}`
                    : appliedPromo.code
                  : `${appliedPromo.code} · ${t("checkout.recalculating")}`}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setAppliedPromo(null);
                  setPromoCode("");
                }}
              >
                <Text
                  variant="captionSmall"
                  weight="semibold"
                  style={{ color: tokens.colors.danger }}
                >
                  Remove
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        <Divider />

        {/* Price breakdown */}
        <View style={[styles.section, sectionCard]}>
          {quote ? (
            <>
              <PriceRow
                label={t("checkout.items")}
                amount={quote.itemSubtotalAmd}
              />
              <PriceRow
                label={t("checkout.deliveryFee")}
                amount={quote.deliveryFeeAmd}
              />
              <Text
                variant="captionSmall"
                style={{ color: tokens.colors.textMuted, marginTop: -4 }}
              >
                {`${quote.deliveryZoneName} · ${quote.deliveryDistanceKm.toFixed(1)} km · ~${quote.deliveryEtaMinutes} min`}
              </Text>
              <PriceRow
                label={t("checkout.serviceFee")}
                amount={quote.serviceFeeAmd}
              />
              {discountAmd > 0 ? (
                <PriceRow
                  label={t("checkout.discount")}
                  amount={-discountAmd}
                  emphasis="discount"
                />
              ) : null}
              <Divider style={{ marginVertical: 8 }} />
              <PriceRow
                label={t("checkout.total")}
                amount={quote.totalAmd}
                emphasis="total"
              />
            </>
          ) : null}
          {!quote ? (
            <View style={{ gap: 10 }}>
              {quoteError ? (
                <Text
                  variant="captionSmall"
                  style={{ color: tokens.colors.danger }}
                  accessibilityRole="alert"
                >
                  {quoteErrorMessage ?? t("food.quoteUnavailable")}
                </Text>
              ) : (
                <>
                  <Skeleton width="100%" height={16} radius={6} />
                  <Skeleton width="72%" height={16} radius={6} />
                </>
              )}
            </View>
          ) : null}
        </View>
      </ScrollView>

      {/* Sticky bottom bar */}
      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: tokens.colors.background,
            borderTopColor: tokens.colors.divider,
          },
        ]}
      >
        {orderError ? (
          <View
            style={{
              flexDirection: "row",
              justifyContent: "center",
              alignItems: "center",
              flexWrap: "wrap",
              marginBottom: 4,
            }}
          >
            <Text
              variant="captionSmall"
              style={{
                color: tokens.colors.danger,
                textAlign: "center",
                marginRight: orderOutOfZone ? 8 : 0,
              }}
              accessibilityRole="alert"
            >
              {orderError}
            </Text>
            {orderOutOfZone ? (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={tt("checkout.changeAddress", "Change address")}
                onPress={() => {
                  selectionHaptic();
                  router.push("/location-picker" as never);
                }}
              >
                <Text
                  variant="captionSmall"
                  weight="semibold"
                  style={{ color: tokens.colors.text, textDecorationLine: "underline" }}
                >
                  {tt("checkout.changeAddress", "Change address")}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
        {requote ? (
          <Text
            variant="captionSmall"
            style={{
              color: tokens.colors.textMuted,
              textAlign: "center",
              marginBottom: 4,
            }}
          >
            {t("checkout.recalculating")}
          </Text>
        ) : quoteError ? (
          <View style={{ flexDirection: "row", justifyContent: "center", alignItems: "center", marginBottom: 4, flexWrap: "wrap" }}>
            <Text
              variant="captionSmall"
              style={{ color: tokens.colors.danger, marginRight: 8 }}
              accessibilityRole="alert"
            >
              {quoteErrorMessage ?? t("food.quoteUnavailable")}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={quoteOutOfZone ? tt("checkout.changeAddress", "Change address") : t("connectivity.retry")}
              onPress={() => {
                selectionHaptic();
                if (quoteOutOfZone) {
                  router.push("/location-picker" as never);
                } else {
                  retryQuote();
                }
              }}
            >
              <Text
                variant="captionSmall"
                weight="semibold"
                style={{ color: tokens.colors.text, textDecorationLine: "underline" }}
              >
                {quoteOutOfZone
                  ? tt("checkout.changeAddress", "Change address")
                  : t("connectivity.retry")}
              </Text>
            </TouchableOpacity>
          </View>
        ) : disabledReason ? (
          <Text
            variant="captionSmall"
            style={{
              color: tokens.colors.danger,
              textAlign: "center",
              marginBottom: 4,
            }}
          >
            {disabledReason}
          </Text>
        ) : null}
        <View style={styles.footerRow}>
          <View>
            <Text variant="captionSmall" style={{ color: tokens.colors.textMuted }}>
              {t("checkout.total")}
            </Text>
            <Text
              variant="cardTitle"
              weight="bold"
              tabular
              style={{ color: tokens.colors.text }}
            >
              {finalTotalAmd === undefined ? "—" : formatAmd(finalTotalAmd)}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <PrimaryButton
              label={t("checkout.placeOrder")}
              loading={placing || requote}
              disabled={
                Boolean(disabledReason) ||
                placing ||
                requote ||
                !quote ||
                quoteError
              }
              onPress={() => void handlePlaceOrder()}
            />
          </View>
        </View>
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
    paddingBottom: 28,
    gap: 12,
  },
  section: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
  },
  mapThumb: {
    width: "100%",
    height: 120,
    borderRadius: 16,
    overflow: "hidden",
    marginBottom: 12,
  },
  mapEmpty: {
    width: "100%",
    height: 120,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  addressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 6,
  },
  tripleInputs: {
    flexDirection: "row",
    gap: 8,
    marginTop: 10,
  },
  handoffRow: {
    paddingTop: 12,
    gap: 8,
  },
  orderLineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 6,
  },
  qtyBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
    paddingVertical: 6,
  },
  paymentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  promoRow: {
    flexDirection: "row",
    gap: 8,
  },
  promoInput: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  applyBtn: {
    height: 46,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  appliedRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 8,
  },
  stickyFooter: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
});
