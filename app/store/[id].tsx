import { LightPalette } from "@/constants/tokens";
import {
  AppText as Text,
  Dialog,
  EmptyState,
  ErrorState,
  SearchBar,
  SecondaryButton,
  StickyCartBar,
} from "@/components/ui";
import { InfoRow, Section } from "@/components/ui/kit";
import { BottomSheet } from "@/components/ui/overlays";
import { TapScale } from "@/components/ui/VonixMotion";
import {
  ItemBottomSheet,
  type ItemSheetSelection,
} from "@/components/commerce/ItemBottomSheet";
import {
  EditorialProductCard,
  ProductGridCard,
  RestaurantProductRow,
} from "@/components/commerce/ProductCards";
import {
  CommerceOfflineBanner,
  StorefrontSkeleton,
} from "@/components/commerce/Skeletons";
import {
  customerFacingMenu,
  isRawLocaleKey,
} from "@/components/commerce/catalogItems";
import {
  formatRatingDisplay,
  StoreCover,
  StoreLogo,
} from "@/components/commerce/StoreMedia";
import {
  applyQuantityDelta,
  quantityForMenuItem,
} from "@/services/basketQuantities";
import { isBrandHeroStore, storeBrandTint } from "@/services/storePresentation";
import { getShopVertical } from "@/constants/shopCatalog";
import { useTokens } from "@/components/ui/useTokens";
import {
  draftBasketFromCart,
  findDraftBasket,
  loadDraftBaskets,
  saveDraftBasket,
  type DraftBasket,
} from "@/services/draftBaskets";
import {
  getCuratedRestaurants,
  getRestaurantMenu,
  getStoreOrganizationInfo,
  type FoodMenuItem,
  type FoodOrganizationInfo,
  type FoodRestaurant,
} from "@/services/foodOrders";
import { selectionHaptic } from "@/services/haptics";
import { isExplicitlySignedOut, useAuthState } from "@/services/authState";
import { useLanguage } from "@/services/language";
import { useUiText } from "@/components/ui/i18n";
import { canAddToBasket, formatAmd } from "@/services/orderTotals";
import { useAppTheme } from "@/services/theme";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useSelector } from "react-redux";
import { selectDestination } from "@/store/vonixSlices";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";

type SectionGroup = {
  title: string;
  items: FoodMenuItem[];
};

export default function StoreScreen() {
  const { language, t } = useLanguage();
  const { tt } = useUiText();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const router = useRouter();
  const { width: screenWidth } = useWindowDimensions();
  const coverHeight = screenWidth * (9 / 16);
  const { origin: liveOrigin } = useLiveOrigin();
  const deliveryPlace = useSelector(selectDestination) ?? liveOrigin;
  const auth = useAuthState();
  const signedIn =
    auth.status === "signedIn" &&
    !auth.isGuest &&
    !auth.deactivated &&
    !isExplicitlySignedOut();
  const { id, item: initialItemId, section: initialSection } =
    useLocalSearchParams<{
      id?: string;
      item?: string;
      section?: string;
    }>();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [store, setStore] = useState<FoodRestaurant | null>(null);
  // Delivery-zone eligibility from the server (branch polygon/radius). Stores
  // outside the zone stay browsable, but the basket is blocked until the
  // customer changes the delivery address — one tap from the banner or item
  // sheet. Missing fields default to deliverable for older cached records.
  const outOfZone = store?.deliversToAddress === false;
  const canAddToCart = canAddToBasket(store);
  const [menu, setMenu] = useState<FoodMenuItem[]>([]);
  const [menuUnavailable, setMenuUnavailable] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isFavorite, setIsFavorite] = useState(false);
  const [activeSection, setActiveSection] = useState<string>("");
  const [organizationInfoVisible, setOrganizationInfoVisible] = useState(false);
  const [organizationInfoLoading, setOrganizationInfoLoading] = useState(false);
  const [organizationInfoError, setOrganizationInfoError] = useState<string | null>(null);
  const [organizationInfo, setOrganizationInfo] =
    useState<FoodOrganizationInfo | null>(null);

  const [basket, setBasket] = useState<DraftBasket | null>(null);
  const [sheetItem, setSheetItem] = useState<FoodMenuItem | null>(null);
  const [pendingSwitch, setPendingSwitch] = useState<ItemSheetSelection | null>(
    null,
  );

  const scrollRef = useRef<Animated.ScrollView>(null);
  const tabsScrollRef = useRef<ScrollView>(null);
  const tabPositionsRef = useRef<Record<string, { x: number; width: number }>>({});
  const scrollY = useSharedValue(0);
  const sectionOffsetsRef = useRef<Record<string, number>>({});
  const handledInitialItemRef = useRef(false);
  const insets = useSafeAreaInsets();
  const [tabsStuck, setTabsStuck] = useState(false);
  const tabsOffsetYRef = useRef(0);

  const loadStore = useCallback(async () => {
    if (!id) {
      setError(t("food.storeNotFound"));
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      const catalog = await getCuratedRestaurants(
        language,
        undefined,
        deliveryPlace?.location,
      );
      const found =
        catalog.restaurants.find(
          (restaurant) =>
            restaurant.id === id && !isRawLocaleKey(restaurant.name),
        ) ?? null;
      setStore(found);
      if (!found) {
        setError(t("food.storeNotFound"));
        setLoading(false);
        return;
      }
      const menuRes = await getRestaurantMenu(
        found.id,
        language,
        undefined,
        found.nearestBranch?.id,
      );
      const customerMenu = customerFacingMenu(menuRes);
      setMenu(customerMenu.items);
      setMenuUnavailable(customerMenu.unavailable);
      const existingDraft = signedIn ? await findDraftBasket(found.id) : null;
      setBasket(existingDraft);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t("food.loadStoreFailed"),
      );
    } finally {
      setLoading(false);
    }
  }, [deliveryPlace?.location, id, language, t]);

  const loadOrganizationInfo = useCallback(async () => {
    if (!id) {
      setOrganizationInfoError(t("food.storeNotFound"));
      return;
    }
    setOrganizationInfoLoading(true);
    setOrganizationInfoError(null);
    setOrganizationInfo(null);
    try {
      setOrganizationInfo(await getStoreOrganizationInfo(id));
    } catch (loadError) {
      setOrganizationInfoError(
        loadError instanceof Error
          ? loadError.message
          : "Store information could not be loaded.",
      );
    } finally {
      setOrganizationInfoLoading(false);
    }
  }, [id, t]);

  const openOrganizationContact = useCallback(
    async (url: string) => {
      try {
        await Linking.openURL(url);
      } catch {
        Alert.alert(
          "Unable to open contact",
          "This contact action is not available on this device.",
        );
      }
    },
    [],
  );

  useEffect(() => {
    void Promise.resolve().then(() => loadStore()).catch(() => undefined);
  }, [loadStore]);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      void findDraftBasket(id).then((d) => setBasket(d)).catch(() => undefined);
    }, [id]),
  );

  // Open ?item=... automatically once menu loads
  useEffect(() => {
    if (handledInitialItemRef.current || !initialItemId || menu.length === 0) {
      return;
    }
    const target = menu.find((m) => m.id === initialItemId);
    if (target) {
      handledInitialItemRef.current = true;
      const timer = setTimeout(() => setSheetItem(target), 0);
      return () => clearTimeout(timer);
    }
  }, [initialItemId, menu]);

  const popularItems = useMemo(
    () => menu.filter((item) => item.popular === true),
    [menu],
  );

  const filteredMenu = useMemo(() => {
    if (searchQuery.trim().length < 2) return menu;
    const q = searchQuery.trim().toLowerCase();
    return menu.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.brand ?? "").toLowerCase().includes(q),
    );
  }, [menu, searchQuery]);

  const sections = useMemo<SectionGroup[]>(() => {
    const map = new Map<string, FoodMenuItem[]>();
    for (const item of filteredMenu) {
      const sectionName = item.sectionName?.trim();
      const sec =
        sectionName && !isRawLocaleKey(sectionName) ? sectionName : "Menu";
      const arr = map.get(sec) ?? [];
      arr.push(item);
      map.set(sec, arr);
    }
    return Array.from(map.entries()).map(([title, items]) => ({
      title,
      items,
    }));
  }, [filteredMenu]);

  const resolvedActiveSection = useMemo(() => {
    if (activeSection && sections.some((s) => s.title === activeSection)) {
      return activeSection;
    }
    if (initialSection) {
      const matched = sections.find(
        (s) => s.title.toLowerCase() === initialSection.toLowerCase(),
      );
      if (matched) return matched.title;
    }
    return sections[0]?.title ?? "";
  }, [activeSection, initialSection, sections]);

  useEffect(() => {
    if (!initialSection || sections.length === 0) return;
    const matched = sections.find(
      (s) => s.title.toLowerCase() === initialSection.toLowerCase(),
    );
    if (!matched) return;
    const y = sectionOffsetsRef.current[matched.title];
    if (typeof y === "number") {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 56), animated: false });
    }
  }, [initialSection, sections]);

  const quantityForItem = useCallback(
    (itemId: string) =>
      basket ? quantityForMenuItem(basket.items, itemId) : 0,
    [basket],
  );

  const commitSelection = useCallback(
    async (selection: ItemSheetSelection, forceNewStore = false) => {
      if (!store) return;
      // Hard gate: undeliverable or closed stores can never add to the basket,
      // so the cart and checkout stay reachable only for valid orders.
      if (store.isOpen === false || store.deliversToAddress === false) return;
      const all = signedIn ? await loadDraftBaskets() : [];
      const otherStore = all.find(
        (b) => b.merchantId !== store.id && b.itemCount > 0,
      );
      if (otherStore && !forceNewStore) {
        setPendingSwitch(selection);
        return;
      }

      const existing = forceNewStore || !basket ? [] : [...basket.items];
      const addonKey = selection.addons.map((a) => a.id).sort().join(",");
      const key = `${selection.item.id}-${addonKey}`;
      const idx = existing.findIndex((l) => l.key === key);
      if (idx >= 0) {
        existing[idx] = {
          ...existing[idx],
          quantity: existing[idx].quantity + selection.quantity,
        };
      } else {
        existing.push({
          key,
          menuItemId: selection.item.id,
          quantity: selection.quantity,
          selectedAddons: selection.selectedAddons,
          item: selection.item,
          addons: selection.addons,
        });
      }

      const nextDraft = draftBasketFromCart({
        merchantId: store.id,
        merchantName: store.name,
        merchantImageUrl: store.photoUrl ?? null,
        storeCategory: store.category,
        retailCategory: store.retailCategory ?? null,
        items: existing,
        deliveryMinutes: store.deliveryMinutes,
      });
      if (nextDraft) {
        if (signedIn) await saveDraftBasket(nextDraft);
        setBasket(nextDraft);
      }
    },
    [store, basket],
  );

  const updateQuickQty = useCallback(
    async (item: FoodMenuItem, delta: number) => {
      if (!store || !basket) return;
      if (delta > 0 && !canAddToCart) {
        if (outOfZone) {
          selectionHaptic();
          router.push("/location-picker" as never);
        }
        return;
      }
      const nextItems = applyQuantityDelta(basket.items, item.id, delta);
      const nextDraft = draftBasketFromCart({
        merchantId: store.id,
        merchantName: store.name,
        merchantImageUrl: store.photoUrl ?? null,
        storeCategory: store.category,
        retailCategory: store.retailCategory ?? null,
        items: nextItems,
        deliveryMinutes: store.deliveryMinutes,
      });
      if (nextDraft) {
        if (signedIn) await saveDraftBasket(nextDraft);
        setBasket(nextDraft);
      } else {
        setBasket(null);
      }
    },
    [basket, canAddToCart, outOfZone, router, store],
  );

  const handleQuickAdd = useCallback(
    (item: FoodMenuItem) => {
      if (store && store.isOpen === false) return;
      if (outOfZone) {
        // Out-of-zone stores stay browsable; one tap fixes the address instead
        // of silently dropping the add-to-cart.
        selectionHaptic();
        router.push("/location-picker" as never);
        return;
      }
      if (
        item.requiresPrescription ||
        item.optionGroups.some((g) => g.required)
      ) {
        setSheetItem(item);
        return;
      }
      void commitSelection({
        item,
        quantity: 1,
        selectedAddons: [],
        addons: [],
        note: "",
      });
    },
    [commitSelection, outOfZone, router, store],
  );

  const syncScrollSpy = useCallback(
    (offsetY: number) => {
      const stuck =
        tabsOffsetYRef.current > 0 && offsetY >= tabsOffsetYRef.current - 2;
      setTabsStuck((current) => (current === stuck ? current : stuck));
      const y = offsetY + 80;
      let current = sections[0]?.title ?? "";
      for (const sec of sections) {
        const offset = sectionOffsetsRef.current[sec.title];
        if (typeof offset === "number" && y >= offset) {
          current = sec.title;
        }
      }
      if (current && current !== activeSection) {
        setActiveSection(current);
        const tabRect = tabPositionsRef.current[current];
        if (tabRect) {
          tabsScrollRef.current?.scrollTo({
            x: Math.max(0, tabRect.x - 16),
            animated: true,
          });
        }
      }
    },
    [sections, activeSection],
  );

  const onScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
      runOnJS(syncScrollSpy)(event.contentOffset.y);
    },
  });

  const coverParallaxStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: interpolate(
          scrollY.value,
          [-120, 0, 220],
          [-48, 0, 64],
          Extrapolation.CLAMP,
        ),
      },
      {
        scale: interpolate(
          scrollY.value,
          [-120, 0],
          [1.2, 1],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const collapsedHeaderStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [120, 170], [0, 1], Extrapolation.CLAMP),
  }));

  const scrollToSection = useCallback((title: string) => {
    selectionHaptic();
    setActiveSection(title);
    const tabRect = tabPositionsRef.current[title];
    if (tabRect) {
      tabsScrollRef.current?.scrollTo({
        x: Math.max(0, tabRect.x - 16),
        animated: true,
      });
    }
    const y = sectionOffsetsRef.current[title];
    if (typeof y === "number") {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 56), animated: true });
    }
  }, []);

  if (loading) {
    return (
      <SafeAreaView
        edges={["top", "bottom"]}
        style={[styles.screen, { backgroundColor: tokens.colors.background }]}
      >
        <StatusBar style={darkMode ? "light" : "dark"} />
        <StorefrontSkeleton />
      </SafeAreaView>
    );
  }

  if (error || !store) {
    return (
      <SafeAreaView
        edges={["top", "bottom"]}
        style={[styles.screen, { backgroundColor: tokens.colors.background }]}
      >
        <StatusBar style={darkMode ? "light" : "dark"} />
        <View style={styles.errorTopBar}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("common.back")}
            onPress={() => router.back()}
            style={[
              styles.floatingCircle,
              { backgroundColor: tokens.colors.surfaceMuted },
            ]}
          >
            <Ionicons name="arrow-back" size={20} color={tokens.colors.text} />
          </TouchableOpacity>
        </View>
        <View style={styles.centerWrap}>
          <ErrorState
            title={t("food.storeNotFound")}
            description={error ?? t("food.loadStoreFailed")}
            retryLabel={t("connectivity.retry")}
            onRetry={() => void loadStore()}
          />
        </View>
      </SafeAreaView>
    );
  }

  const isOpen = store.isOpen !== false;
  const hasAvailability = typeof store.isOpen === "boolean";
  const closedLabel =
    store.opensAtLocalFormatted ??
    (store.opensAt
      ? t("food.closedOpens").replace("{time}", store.opensAt)
      : t("food.storeClosed"));
  const ratingLabel = formatRatingDisplay(store.rating, store.ratingCount);
  const etaMin =
    typeof store.deliveryMinutes === "number" &&
    Number.isFinite(store.deliveryMinutes) &&
    store.deliveryMinutes > 0
      ? Math.round(store.deliveryMinutes)
      : null;
  const isGridRetail =
    store.category === "grocery" || Boolean(store.retailCategory);
  const isEditorialRetail =
    store.retailCategory !== undefined &&
    store.retailCategory !== "grocery" &&
    store.retailCategory !== "pharmacy";
  const brandHero = isBrandHeroStore(store);
  const brandTint = brandHero ? storeBrandTint(store.id) : tokens.colors.primary;
  const freeThreshold = store.freeDeliveryThresholdAmd ?? 0;
  const showFreeDeliveryBar =
    freeThreshold > 0 && (store.deliveryFeeAmd ?? 0) > 0;
  const currentSubtotal = basket?.totalAmd ?? 0;
  const remainingForFree = Math.max(0, freeThreshold - currentSubtotal);
  const freeProgressRatio =
    freeThreshold > 0 ? Math.min(1, currentSubtotal / freeThreshold) : 0;
  const collapsedHeaderMeta = [
    etaMin !== null ? `${etaMin}–${etaMin + 10} min` : null,
    typeof store.deliveryFeeAmd === "number"
      ? store.deliveryFeeAmd === 0
        ? t("food.freeDelivery")
        : formatAmd(store.deliveryFeeAmd)
      : null,
  ]
    .filter((value): value is string => value !== null)
    .join(" · ");

  return (
    <SafeAreaView
      edges={["bottom"]}
      style={[styles.screen, { backgroundColor: tokens.colors.background }]}
    >
      <StatusBar style={darkMode ? "light" : "dark"} />

      <Animated.ScrollView
        ref={scrollRef}
        onScroll={onScroll}
        scrollEventThrottle={16}
        stickyHeaderIndices={[1]}
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={
          basket && basket.itemCount > 0 ? { paddingBottom: 100 } : { paddingBottom: 32 }
        }
      >
        {/* Child 0: Storefront Header */}
        <View>
          <View style={[styles.coverWrap, { height: coverHeight }]}>
            <Animated.View style={coverParallaxStyle}>
              <StoreCover
                name={store.name}
                photoUrl={store.coverImageUrl ?? store.photoUrl}
                photoAsset={store.photoAsset}
                height={coverHeight}
                radius={0}
                isOpen={isOpen}
              />
            </Animated.View>
            <SafeAreaView edges={["top"]} style={styles.floatingBar}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t("common.back")}
                onPress={() => router.back()}
                style={[styles.floatingCircle, { backgroundColor: tokens.colors.surface }]}
              >
                <Ionicons name="arrow-back" size={20} color={tokens.colors.text} />
              </TouchableOpacity>
              <View style={styles.floatingRight}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={isFavorite ? t("store.unsave") : t("store.save")}
                  onPress={() => {
                    selectionHaptic();
                    setIsFavorite((p) => !p);
                  }}
                  style={[styles.floatingCircle, { backgroundColor: tokens.colors.surface }]}
                >
                  <Ionicons
                    name={isFavorite ? "heart" : "heart-outline"}
                    size={20}
                    color={isFavorite ? tokens.colors.danger : tokens.colors.text}
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={t("store.share")}
                  onPress={() => {
                    selectionHaptic();
                    void Share.share({ message: `${store.name} on Vonix` });
                  }}
                  style={[styles.floatingCircle, { backgroundColor: tokens.colors.surface }]}
                >
                  <Ionicons name="share-outline" size={20} color={tokens.colors.text} />
                </TouchableOpacity>
              </View>
            </SafeAreaView>

            {/* Circular store mark overlaps the full-bleed cover. */}
            <View style={styles.logoOverlap}>
              <StoreLogo
                name={store.name}
                photoUrl={store.photoUrl}
                photoAsset={store.photoAsset}
                size={64}
              />
            </View>
          </View>

          <View style={styles.headerMeta}>
            <CommerceOfflineBanner />

            {/* S2: out-of-zone banner renders under the facts row. */}

            {brandHero ? (
              <View
                style={[
                  styles.brandBanner,
                  { backgroundColor: brandTint },
                ]}
              >
                <View style={styles.brandBannerBadge}>
                  <Text style={styles.brandBannerInitial}>
                    {store.name.trim().charAt(0).toLocaleUpperCase()}
                  </Text>
                </View>
                <Text style={styles.brandBannerLabel} numberOfLines={1}>
                  {store.retailCategory && store.retailCategory !== "grocery"
                    ? (getShopVertical(store.retailCategory)?.label ??
                      store.retailCategory)
                    : t("food.marketsTitle")}
                </Text>
              </View>
            ) : null}

            <View style={styles.titleRow}>
              <Text
                variant="screenTitle"
                numberOfLines={2}
                style={[
                  { color: tokens.colors.text, flex: 1 },
                  tokens.typography.storeName,
                ]}
              >
                {store.name}
              </Text>
              {ratingLabel ? (
                <View style={styles.ratingBadge}>
                  <Ionicons name="star" size={15} color={tokens.colors.warning} />
                  <Text
                    variant="label"
                    weight="semibold"
                    tabular
                    style={{ color: tokens.colors.text }}
                  >
                    {ratingLabel}
                  </Text>
                </View>
              ) : null}
            </View>

            <Text
              variant="caption"
              style={{ color: tokens.colors.textMuted, marginTop: 4 }}
            >
              {[
                ...(store.cuisineTags ?? []).slice(0, 3),
                store.town,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>

            {hasAvailability ? (
              <Text
                variant="caption"
                weight="semibold"
                style={{
                  color: isOpen ? tokens.colors.success : tokens.colors.danger,
                  marginTop: 4,
                }}
              >
                {isOpen
                  ? store.closesAt
                    ? t("food.openUntil").replace("{time}", store.closesAt)
                    : t("food.openNow")
                  : closedLabel}
              </Text>
            ) : null}

            {/* Store facts stay flat and read as one line. */}
            <View style={styles.infoPillsRow}>
              {[
                etaMin !== null ? `${etaMin}–${etaMin + 10} min` : null,
                typeof store.deliveryFeeAmd === "number"
                  ? store.deliveryFeeAmd === 0
                    ? t("food.freeDelivery")
                    : `${t("checkout.deliveryFee")} ${formatAmd(store.deliveryFeeAmd)}`
                  : null,
                store.minimumOrderAmd > 0
                  ? t("food.minOrder").replace(
                      "{amount}",
                      formatAmd(store.minimumOrderAmd),
                    )
                  : null,
              ]
                .filter((fact): fact is string => Boolean(fact))
                .map((fact, index) => (
                  <React.Fragment key={`${index}-${fact}`}>
                    {index > 0 ? (
                      <Text
                        variant="captionSmall"
                        style={{
                          color: tokens.colors.textSubtle,
                          marginHorizontal: 6,
                        }}
                      >
                        ·
                      </Text>
                    ) : null}
                    <Text
                      variant="captionSmall"
                      weight="semibold"
                      tabular
                      style={{
                        color:
                          fact === t("food.freeDelivery")
                            ? tokens.colors.success
                            : tokens.colors.text,
                      }}
                    >
                      {fact}
                    </Text>
                  </React.Fragment>
                ))}
            </View>

            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => {
                setOrganizationInfoVisible(true);
                void loadOrganizationInfo();
              }}
              style={styles.aboutButton}
            >
              <Ionicons name="information-circle-outline" size={16} color={tokens.colors.textMuted} />
              <Text variant="caption" style={{ color: tokens.colors.textMuted }}>
                Organization & legal info
              </Text>
            </TouchableOpacity>

            {outOfZone ? (
              <View
                style={[
                  styles.zoneBanner,
                  {
                    backgroundColor: tokens.colors.dangerSoft,
                    borderColor: tokens.colors.danger,
                  },
                ]}
                accessibilityRole="alert"
              >
                <Ionicons name="location-outline" size={18} color={tokens.colors.danger} />
                <Text
                  variant="caption"
                  weight="semibold"
                  style={{ color: tokens.colors.danger, flex: 1 }}
                >
                  {tt(
                    "food.outOfZoneBanner",
                    "Outside your delivery area — change address to order",
                  )}
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={tt("checkout.changeAddress", "Change address")}
                  onPress={() => {
                    selectionHaptic();
                    router.push("/location-picker" as never);
                  }}
                  style={styles.zoneBannerAction}
                >
                  <Text
                    variant="caption"
                    weight="semibold"
                    style={{ color: tokens.colors.danger }}
                  >
                    {tt("checkout.changeAddress", "Change address")}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* In-store free-delivery progress bar when applicable */}
            {showFreeDeliveryBar ? (
              <View
                style={[
                  styles.freeDeliveryCard,
                  {
                    backgroundColor: tokens.colors.surface,
                    borderColor: tokens.colors.border,
                  },
                ]}
              >
                <View style={styles.freeDeliveryHeader}>
                  <Ionicons
                    name={
                      remainingForFree === 0
                        ? "checkmark-circle"
                        : "bicycle-outline"
                    }
                    size={16}
                    color={
                      remainingForFree === 0
                        ? tokens.colors.success
                        : tokens.colors.ink
                    }
                  />
                  <Text
                    variant="caption"
                    weight="semibold"
                    style={{
                      color:
                        remainingForFree === 0
                          ? tokens.colors.success
                          : tokens.colors.text,
                      flex: 1,
                    }}
                  >
                    {remainingForFree === 0
                      ? t("food.freeDeliveryUnlocked")
                      : t("food.freeDeliveryProgress").replace(
                          "{amount}",
                          formatAmd(remainingForFree),
                        )}
                  </Text>
                </View>
                <View
                  style={[
                    styles.freeDeliveryTrack,
                    { backgroundColor: tokens.colors.surfaceMuted },
                  ]}
                >
                  <View
                    style={[
                      styles.freeDeliveryFill,
                      {
                        width: `${Math.round(freeProgressRatio * 100)}%`,
                        backgroundColor:
                          remainingForFree === 0
                            ? tokens.colors.success
                            : tokens.colors.ink,
                      },
                    ]}
                  />
                </View>
              </View>
            ) : null}

            <SearchBar
              accessibilityLabel={t("food.searchInStore").replace("{name}", store.name)}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder={t("food.searchInStore").replace("{name}", store.name)}
              onClear={() => setSearchQuery("")}
              style={{ marginTop: 14 }}
            />

            {/* Horizontal Popular shelf (ONLY if items have popular badge) */}
            {popularItems.length > 0 && !searchQuery.trim() ? (
              <View style={{ marginTop: 18 }}>
                <Text
                  variant="sectionTitle"
                  style={{ color: tokens.colors.text, marginBottom: 10 }}
                >
                  {t("food.popular")}
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 10 }}
                >
                  {popularItems.map((item) => {
                    const photo = item.photoAsset
                      ? item.photoAsset
                      : item.photoUrl
                        ? { uri: item.photoUrl }
                        : undefined;
                    return (
                      <TapScale
                        key={`pop-${item.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={
                          typeof item.name === "string" ? item.name : undefined
                        }
                        onPress={() => {
                          selectionHaptic();
                          setSheetItem(item);
                        }}
                        style={[
                          styles.popularCard,
                          {
                            backgroundColor: tokens.colors.surface,
                            borderColor: tokens.colors.border,
                          },
                        ]}
                      >
                        {photo ? (
                          <Image
                            source={photo}
                            resizeMode="cover"
                            style={styles.popularPhoto}
                          />
                        ) : null}
                        <Text
                          variant="label"
                          weight="semibold"
                          numberOfLines={2}
                          style={{ color: tokens.colors.text }}
                        >
                          {item.name || t("menu.unnamedItem")}
                        </Text>
                        <View style={styles.popularFooter}>
                          <Text
                            variant="caption"
                            weight="bold"
                            tabular
                            style={{ color: tokens.colors.text }}
                          >
                            {typeof item.priceAmd === "number"
                              ? formatAmd(item.priceAmd)
                              : "-- ₣"}
                          </Text>
                          {quantityForItem(item.id) > 0 ? (
                            <View style={styles.popularStepper}>
                              <TouchableOpacity
                                accessibilityRole="button"
                                accessibilityLabel={t("common.decrease").replace("{name}", item.name)}
                                onPress={() => void updateQuickQty(item, -1)}
                                style={[
                                  styles.stepperBtn,
                                  { borderColor: tokens.colors.border },
                                ]}
                              >
                                <Ionicons name="remove" size={14} color={tokens.colors.text} />
                              </TouchableOpacity>
                              <Text style={[styles.stepperQty, { color: tokens.colors.text }]}>
                                {quantityForItem(item.id)}
                              </Text>
                              <TouchableOpacity
                                accessibilityRole="button"
                                accessibilityLabel={canAddToCart ? t("common.increase").replace("{name}", item.name) : outOfZone ? tt("food.outOfZoneBanner", "Outside your delivery area — change address to order") : t("food.storeClosed")}
                                accessibilityState={{ disabled: !canAddToCart }}
                                disabled={!canAddToCart}
                                onPress={() => void updateQuickQty(item, 1)}
                                style={[
                                  styles.stepperBtn,
                                  { borderColor: tokens.colors.border, opacity: canAddToCart ? 1 : 0.4 },
                                ]}
                              >
                                <Ionicons name="add" size={14} color={tokens.colors.text} />
                              </TouchableOpacity>
                            </View>
                          ) : (
                            <TouchableOpacity
                              accessibilityRole="button"
                              accessibilityLabel={canAddToCart ? t("common.add").replace("{name}", item.name) : outOfZone ? tt("food.outOfZoneBanner", "Outside your delivery area — change address to order") : t("food.storeClosed")}
                              accessibilityState={{ disabled: !canAddToCart }}
                              disabled={!canAddToCart}
                              onPress={() => handleQuickAdd(item)}
                              style={[styles.stepperBtn, styles.stepperAdd, { backgroundColor: brandTint, opacity: canAddToCart ? 1 : 0.4 }]}
                            >
                              <Ionicons name="add" size={14} color={tokens.colors.onPrimary} />
                            </TouchableOpacity>
                          )}
                        </View>
                      </TapScale>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}
          </View>
        </View>

        {/* Child 1: Sticky Section Tabs */}
        <View
          onLayout={(event) => {
            tabsOffsetYRef.current = event.nativeEvent.layout.y;
          }}
          style={[
            styles.stickyTabsWrap,
            {
              backgroundColor: tokens.colors.background,
              borderBottomColor: tokens.colors.divider,
              paddingTop: tabsStuck ? insets.top : 0,
            },
          ]}
        >
          <ScrollView
            ref={tabsScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.stickyTabsRow}
          >
            {sections.map((sec) => {
              const active = sec.title === resolvedActiveSection;
              const sectionPhoto = sec.items.find(
                (item) => Boolean(item.photoUrl?.trim() || item.photoAsset),
              );
              const sectionPhotoSource = sectionPhoto?.photoUrl?.trim()
                ? { uri: sectionPhoto.photoUrl.trim() }
                : typeof sectionPhoto?.photoAsset === "number"
                  ? sectionPhoto.photoAsset
                  : null;
              return (
                <TouchableOpacity
                  key={sec.title}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onLayout={(event) => {
                    tabPositionsRef.current[sec.title] = {
                      x: event.nativeEvent.layout.x,
                      width: event.nativeEvent.layout.width,
                    };
                  }}
                  onPress={() => scrollToSection(sec.title)}
                  style={[
                    styles.tabItem,
                    {
                      borderBottomColor: active
                        ? tokens.colors.ink
                        : tokens.colors.transparent,
                    },
                  ]}
                >
                  {sectionPhotoSource ? (
                    <Image
                      accessible={false}
                      source={sectionPhotoSource}
                      resizeMode="cover"
                      style={styles.tabThumbnail}
                    />
                  ) : null}
                  <Text
                    variant="label"
                    weight={active ? "semibold" : "medium"}
                    style={{
                      color: active
                        ? tokens.colors.text
                        : tokens.colors.textMuted,
                    }}
                  >
                    {sec.title}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* Child 2: Menu / Catalog Sections */}
        <View style={styles.menuBody}>
          {sections.length === 0 && menuUnavailable ? (
            <View style={{ marginTop: 24 }}>
              <ErrorState
                title={t("food.menuUnavailable")}
                description={t("food.loadStoreFailed")}
                retryLabel={t("connectivity.retry")}
                onRetry={() => void loadStore()}
              />
            </View>
          ) : sections.length === 0 ? (
            <View style={{ marginTop: 24 }}>
              <EmptyState
                icon="search-outline"
                title={
                  searchQuery.trim()
                    ? t("food.noMatchingItems")
                    : t("food.menuEmpty")
                }
                description={
                  searchQuery.trim()
                    ? t("food.noMatchingHint")
                    : t("food.menuEmpty")
                }
                action={
                  searchQuery.trim() ? (
                    <SecondaryButton
                      label={t("common.clearSearch")}
                      onPress={() => setSearchQuery("")}
                    />
                  ) : undefined
                }
              />
            </View>
          ) : (
            sections.map((sec) => {
              const pairs: FoodMenuItem[][] = [];
              if (isGridRetail) {
                for (let i = 0; i < sec.items.length; i += 2) {
                  pairs.push(sec.items.slice(i, i + 2));
                }
              }

              return (
                <View
                  key={sec.title}
                  onLayout={(e) => {
                    sectionOffsetsRef.current[sec.title] = e.nativeEvent.layout.y;
                  }}
                  style={styles.sectionContainer}
                >
                  <Text
                    variant="sectionTitle"
                    style={{ color: tokens.colors.text, marginBottom: 10 }}
                  >
                    {sec.title}
                  </Text>

                  {!isGridRetail ? (
                    sec.items.map((item) => (
                      <RestaurantProductRow
                        key={item.id}
                        item={item}
                        quantity={quantityForItem(item.id)}
                        storeOpen={canAddToCart}
                        closedLabel={
                          outOfZone ? undefined : closedLabel
                        }
                        onPress={(it) => setSheetItem(it)}
                        onQuickAdd={handleQuickAdd}
                        onIncrement={(it) => void updateQuickQty(it, 1)}
                        onDecrement={(it) => void updateQuickQty(it, -1)}
                      />
                    ))
                  ) : (
                    <View style={{ gap: 12 }}>
                      {pairs.map((pair, idx) => (
                        <View key={idx} style={styles.gridRow}>
                          {pair.map((item) =>
                            isEditorialRetail ? (
                              <EditorialProductCard
                                key={item.id}
                                item={item}
                                quantity={quantityForItem(item.id)}
                                storeOpen={canAddToCart}
                                closedLabel={
                                  outOfZone ? undefined : closedLabel
                                }
                                onPress={(it) => setSheetItem(it)}
                                onQuickAdd={handleQuickAdd}
                                onIncrement={(it) => void updateQuickQty(it, 1)}
                                onDecrement={(it) => void updateQuickQty(it, -1)}
                              />
                            ) : (
                              <ProductGridCard
                                key={item.id}
                                item={item}
                                quantity={quantityForItem(item.id)}
                                storeOpen={canAddToCart}
                                closedLabel={
                                  outOfZone ? undefined : closedLabel
                                }
                                onPress={(it) => setSheetItem(it)}
                                onQuickAdd={handleQuickAdd}
                                onIncrement={(it) => void updateQuickQty(it, 1)}
                                onDecrement={(it) => void updateQuickQty(it, -1)}
                              />
                            ),
                          )}
                          {pair.length === 1 ? <View style={{ flex: 1 }} /> : null}
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              );
            })
          )}
        </View>
      </Animated.ScrollView>

      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.collapsedHeader,
          {
            paddingTop: insets.top + 6,
            backgroundColor: tokens.colors.background,
            borderBottomColor: tokens.colors.divider,
          },
          collapsedHeaderStyle,
        ]}
      >
        <View style={styles.collapsedHeaderRow}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("common.back")}
            onPress={() => router.back()}
            style={[
              styles.floatingCircle,
              { backgroundColor: tokens.colors.surfaceMuted },
            ]}
          >
            <Ionicons name="arrow-back" size={20} color={tokens.colors.text} />
          </TouchableOpacity>
          <View style={styles.collapsedHeaderMeta}>
            <Text
              numberOfLines={1}
              style={[styles.collapsedHeaderTitle, { color: tokens.colors.text }]}
            >
              {store.name}
            </Text>
            <Text
              numberOfLines={1}
              style={[styles.collapsedHeaderSub, { color: brandTint }]}
            >
              {collapsedHeaderMeta}
            </Text>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={isFavorite ? t("store.unsave") : t("store.save")}
            onPress={() => {
              selectionHaptic();
              setIsFavorite((p) => !p);
            }}
            style={[
              styles.floatingCircle,
              { backgroundColor: tokens.colors.surfaceMuted },
            ]}
          >
            <Ionicons
              name={isFavorite ? "heart" : "heart-outline"}
              size={20}
              color={isFavorite ? tokens.colors.danger : tokens.colors.text}
            />
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("store.share")}
            onPress={() => {
              selectionHaptic();
              void Share.share({ message: `${store.name} on Vonix` });
            }}
            style={[
              styles.floatingCircle,
              { backgroundColor: tokens.colors.surfaceMuted },
            ]}
          >
            <Ionicons name="share-outline" size={20} color={tokens.colors.text} />
          </TouchableOpacity>
        </View>
      </Animated.View>

      {basket && basket.itemCount > 0 && canAddToCart ? (
        <StickyCartBar
          itemCount={basket.itemCount}
          totalAmount={basket.totalAmd}
          actionLabel={t("food.viewCart")}
          onPress={() => router.push("/cart")}
        />
      ) : null}

      <ItemBottomSheet
        visible={Boolean(sheetItem)}
        item={sheetItem}
        storeOpen={canAddToCart}
        blockedLabel={
          outOfZone
            ? tt("checkout.changeAddress", "Change address")
            : t("food.storeClosed")
        }
        onBlockedPress={
          outOfZone
            ? () => {
                setSheetItem(null);
                selectionHaptic();
                router.push("/location-picker" as never);
              }
            : undefined
        }
        onClose={() => setSheetItem(null)}
        onAddToOrder={(sel) => {
          setSheetItem(null);
          void commitSelection(sel);
        }}
      />

      <Dialog
        visible={Boolean(pendingSwitch)}
        title={t("food.startNewOrderTitle")}
        description={t("food.startNewOrderBody")}
        onClose={() => setPendingSwitch(null)}
        secondaryAction={{
          label: t("common.cancel"),
          onPress: () => setPendingSwitch(null),
        }}
        primaryAction={{
          label: t("food.startNewOrderConfirm"),
          onPress: () => {
            const sel = pendingSwitch;
            setPendingSwitch(null);
            if (sel) void commitSelection(sel, true);
          },
        }}
      />

      <BottomSheet
        visible={organizationInfoVisible}
        title="Organization & legal info"
        onClose={() => setOrganizationInfoVisible(false)}
        scrollable
      >
        {organizationInfoLoading ? (
          <View style={styles.organizationInfoStatus}>
            <ActivityIndicator color={tokens.colors.primary} />
            <Text variant="bodyCompact" style={{ color: tokens.colors.textMuted }}>
              Loading organization information…
            </Text>
          </View>
        ) : organizationInfoError ? (
          <View style={styles.organizationInfoStatus}>
            <Text variant="bodyCompact" style={{ color: tokens.colors.danger }}>
              {organizationInfoError}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => void loadOrganizationInfo()}
              style={styles.organizationRetry}
            >
              <Text variant="label" weight="semibold" style={{ color: tokens.colors.text, textDecorationLine: "underline" }}>
                Retry
              </Text>
            </TouchableOpacity>
          </View>
        ) : organizationInfo ? (
          <>
            <Section title="Organization">
              <InfoRow label="Name" value={organizationInfo.name} showDivider />
              <InfoRow
                label="Category"
                value={[
                  {
                    FOOD: "Restaurant",
                    GROCERY: "Grocery / Market",
                    PHARMACY: "Pharmacy",
                    SHOP: "Shop",
                    BEAUTY: "Beauty",
                  }[organizationInfo.category],
                  organizationInfo.shopActivity,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                showDivider
              />
              <InfoRow
                label="Owner / operator"
                value={organizationInfo.ownerName ?? "Not provided"}
                showDivider
              />
              <InfoRow
                label="Tax ID / TIN"
                value={organizationInfo.taxId ?? "Not provided"}
              />
            </Section>
            <Section title="Addresses">
              <InfoRow label="Main address" value={organizationInfo.address} />
              {organizationInfo.branches.map((branch) => (
                <InfoRow
                  key={branch.id}
                  label={branch.name}
                  value={branch.address}
                  showDivider
                />
              ))}
            </Section>
            <Section title="Contact">
              {organizationInfo.phone ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Call ${organizationInfo.phone}`}
                  onPress={() =>
                    void openOrganizationContact(
                      `tel:${organizationInfo.phone}`,
                    )
                  }
                >
                  <InfoRow
                    label="Phone"
                    value={organizationInfo.phone}
                    icon="call-outline"
                    showDivider
                  />
                </TouchableOpacity>
              ) : (
                <InfoRow label="Phone" value="Not provided" showDivider />
              )}
              {organizationInfo.email ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Email ${organizationInfo.email}`}
                  onPress={() =>
                    void openOrganizationContact(
                      `mailto:${organizationInfo.email}`,
                    )
                  }
                >
                  <InfoRow
                    label="Email"
                    value={organizationInfo.email}
                    icon="mail-outline"
                  />
                </TouchableOpacity>
              ) : (
                <InfoRow label="Email" value="Not provided" />
              )}
            </Section>
          </>
        ) : null}
      </BottomSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  errorTopBar: {
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  centerWrap: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  coverWrap: {
    position: "relative",
    width: "100%",
    height: 220,
    overflow: "hidden",
  },
  freeDeliveryCard: {
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
  freeDeliveryHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  freeDeliveryTrack: {
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
  },
  freeDeliveryFill: {
    height: "100%",
    borderRadius: 3,
  },
  floatingBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  floatingRight: {
    flexDirection: "row",
    gap: 8,
  },
  floatingCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  logoOverlap: {
    position: "absolute",
    left: 20,
    bottom: -32,
  },
  headerMeta: {
    paddingHorizontal: 20,
    paddingTop: 42,
    paddingBottom: 12,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  aboutButton: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    marginTop: 8,
  },
  organizationInfoStatus: {
    minHeight: 120,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: 20,
  },
  organizationRetry: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  ratingBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingTop: 6,
  },
  infoPillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    marginTop: 12,
  },
  statusPill: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    marginTop: 10,
  },
  zoneBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 12,
  },
  zoneBannerAction: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  popularCard: {
    width: 156,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  popularPhoto: {
    width: "100%",
    height: 92,
    borderRadius: 10,
    marginBottom: 8,
  },
  stickyTabsWrap: {
    borderBottomWidth: 0,
  },
  stickyTabsRow: {
    paddingHorizontal: 16,
    paddingVertical: 0,
    gap: 16,
  },
  tabItem: {
    flexDirection: "row",
    gap: 6,
    paddingHorizontal: 4,
    paddingTop: 12,
    paddingBottom: 8,
    borderBottomWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  tabThumbnail: {
    width: 26,
    height: 26,
    borderRadius: 6,
  },
  menuBody: {
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  sectionContainer: {
    marginBottom: 24,
  },
  gridRow: {
    flexDirection: "row",
    gap: 12,
  },
  brandBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
  },
  brandBannerBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  brandBannerInitial: {
    color: LightPalette.onPrimary,
    fontSize: 16,
    fontWeight: "800",
  },
  brandBannerLabel: {
    color: LightPalette.onPrimary,
    fontSize: 13,
    fontWeight: "700",
    flex: 1,
  },
  popularFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
    gap: 6,
  },
  popularStepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  stepperBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  stepperAdd: {
    borderWidth: 0,
  },
  stepperQty: {
    minWidth: 14,
    textAlign: "center",
    fontSize: 12,
    fontWeight: "800",
  },
  collapsedHeader: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  collapsedHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 8,
  },
  collapsedHeaderMeta: {
    flex: 1,
    minWidth: 0,
  },
  collapsedHeaderTitle: {
    fontSize: 15,
    fontWeight: "800",
  },
  collapsedHeaderSub: {
    fontSize: 11,
    fontWeight: "700",
    marginTop: 1,
  },
});
