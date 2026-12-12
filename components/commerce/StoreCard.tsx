import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import type { FoodRestaurant } from "@/services/foodOrders";
import { formatAmd } from "@/services/orderTotals";
import { selectionHaptic } from "@/services/haptics";
import { isRawLocaleKey } from "@/components/commerce/catalogItems";
import {
  trackAnnouncementClick,
  trackAnnouncementImpression,
} from "@/services/announcements";
import { useLanguage } from "@/services/language";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useRef } from "react";
import { Image, StyleSheet, TouchableOpacity, View } from "react-native";
import {
  formatRatingDisplay,
  StoreCover,
  getStoreInitials,
} from "@/components/commerce/StoreMedia";

export type StoreCardProps = {
  store: FoodRestaurant;
  onPress: (store: FoodRestaurant) => void;
  isFavorite?: boolean;
  onToggleFavorite?: (storeId: string) => void;
  variant?: "full" | "grid" | "rail";
};

export function StoreCard({
  store,
  onPress,
  isFavorite = false,
  onToggleFavorite,
  variant = "full",
}: StoreCardProps) {
  const tokens = useTokens();
  const { t } = useLanguage();
  const isGrid = variant === "grid";
  const isRail = variant === "rail";
  const isCompact = isGrid || isRail;
  const isOpen = store.isOpen !== false;
  const hasCoverImage = Boolean(store.coverImageUrl);
  const brandLogoSource = store.photoAsset
    ? store.photoAsset
    : store.photoUrl
      ? { uri: store.photoUrl }
      : null;
  const ratingLabel = formatRatingDisplay(store.rating, store.ratingCount);
  const etaMinutes =
    typeof store.deliveryMinutes === "number" &&
    Number.isFinite(store.deliveryMinutes) &&
    store.deliveryMinutes > 0
      ? Math.round(store.deliveryMinutes)
      : null;
  const deliveryFee = store.deliveryFeeAmd;
  const isFreeDelivery = deliveryFee === 0;
  const sponsoredCampaignId = store.sponsoredCampaignId ?? null;
  const impressionTracked = useRef(false);
  useEffect(() => {
    if (sponsoredCampaignId && !impressionTracked.current) {
      impressionTracked.current = true;
      trackAnnouncementImpression(sponsoredCampaignId);
    }
  }, [sponsoredCampaignId]);

  if (isRawLocaleKey(store.name)) return null;

  const captionParts: string[] = [];
  const cuisineTags = (store.cuisineTags ?? [])
    .filter((tag) => !isRawLocaleKey(tag))
    .slice(0, 2);
  if (cuisineTags.length > 0) {
    captionParts.push(cuisineTags.join(" · "));
  } else if (store.town && !isRawLocaleKey(store.town)) {
    captionParts.push(store.town);
  }

  const distanceStr =
    store.distanceMeters != null && store.distanceMeters > 0
      ? store.distanceMeters >= 1000
        ? `${(store.distanceMeters / 1000).toFixed(1)} km`
        : `${Math.round(store.distanceMeters)} m`
      : null;

  return (
    <TapScale
      accessibilityRole="button"
      accessibilityLabel={store.name}
      onPress={() => {
        selectionHaptic();
        if (sponsoredCampaignId) trackAnnouncementClick(sponsoredCampaignId);
        onPress(store);
      }}
      style={[
        styles.card,
        isGrid && styles.cardGrid,
        isRail && styles.cardRail,
      ]}
    >
      <View style={styles.coverContainer}>
        {hasCoverImage ? (
          <StoreCover
            name={store.name}
            photoUrl={store.coverImageUrl}
            aspectRatio={16 / 9}
            radius={16}
            isOpen={isOpen}
            opensAt={store.opensAt}
          />
        ) : (
          <View
            style={[
              styles.logoFallback,
              {
                aspectRatio: 16 / 9,
                backgroundColor: tokens.colors.surfaceMuted,
              },
            ]}
          >
            {brandLogoSource ? (
              <Image
                accessibilityLabel={`${store.name} logo`}
                source={brandLogoSource}
                resizeMode="contain"
                style={styles.brandLogo}
              />
            ) : (
              <Text
                accessibilityLabel={store.name}
                weight="bold"
                style={{ color: tokens.colors.textMuted, fontSize: 32 }}
              >
                {getStoreInitials(store.name)}
              </Text>
            )}
          </View>
        )}

        {/* Top-left discount badge when active */}
        {store.promoBadge ? (
          <View
            style={[
              styles.promoPill,
              { backgroundColor: tokens.colors.success },
            ]}
          >
            <Text
              variant="captionSmall"
              weight="bold"
              style={{ color: tokens.colors.onPrimary, fontSize: 11 }}
            >
              {store.promoBadge}
            </Text>
          </View>
        ) : null}

        {/* Sponsored pill for campaign-pinned #1 results */}
        {sponsoredCampaignId ? (
          <View
            style={[
              styles.promoPill,
              {
                backgroundColor: tokens.colors.text,
                top: store.promoBadge ? 34 : 10,
              },
            ]}
          >
            <Text
              variant="captionSmall"
              weight="bold"
              style={{ color: tokens.colors.surface, fontSize: 11 }}
            >
              {t("food.sponsored")}
            </Text>
          </View>
        ) : null}
        {store.isPinned ? (
          <View
            style={[
              styles.promoPill,
              {
                backgroundColor: tokens.colors.text,
                top: store.promoBadge
                  ? sponsoredCampaignId
                    ? 58
                    : 34
                  : sponsoredCampaignId
                    ? 34
                    : 10,
              },
            ]}
          >
            <Text
              variant="captionSmall"
              weight="bold"
              style={{ color: tokens.colors.surface, fontSize: 11 }}
            >
              {t("food.pinned")}
            </Text>
          </View>
        ) : null}

        {store.deliversToAddress === false ? (
          <View
            style={[
              styles.zonePill,
              { backgroundColor: tokens.colors.dangerSoft },
            ]}
          >
            <Ionicons
              name="location-outline"
              size={12}
              color={tokens.colors.danger}
            />
            <Text
              variant="captionSmall"
              weight="bold"
              numberOfLines={1}
              style={{ color: tokens.colors.danger, fontSize: 11 }}
            >
              {t("food.outsideDeliveryAreaBadge")}
            </Text>
          </View>
        ) : null}

        {/* Favorite action stays clear of the ETA pill. */}
        {onToggleFavorite ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={isFavorite ? "Remove from favorites" : "Save store"}
            hitSlop={8}
            onPress={() => {
              selectionHaptic();
              onToggleFavorite(store.id);
            }}
            style={[
              styles.heartButton,
              { backgroundColor: tokens.colors.surface },
            ]}
          >
            <Ionicons
              name={isFavorite ? "heart" : "heart-outline"}
              size={17}
              color={isFavorite ? tokens.colors.danger : tokens.colors.text}
            />
          </TouchableOpacity>
        ) : null}

        {/* ETA is shown only when the live catalog provides a positive estimate. */}
        {etaMinutes !== null ? (
          <View
            style={[
              styles.etaPill,
              { backgroundColor: tokens.colors.surface },
            ]}
          >
            <Text
              variant="captionSmall"
              weight="bold"
              tabular
              style={{ color: tokens.colors.text, fontSize: 11 }}
            >
              {`${etaMinutes}–${etaMinutes + 10} min`}
            </Text>
          </View>
        ) : null}

      </View>

      <View style={isCompact ? styles.bodyCompact : styles.body}>
        <View style={styles.titleRow}>
          <Text
            variant={isCompact ? "label" : "cardTitle"}
            weight="bold"
            numberOfLines={1}
            style={{ color: tokens.colors.text, flex: 1 }}
          >
            {store.name}
          </Text>
          {ratingLabel ? (
            <View style={styles.ratingRow}>
              <Ionicons
                name="star"
                size={isCompact ? 12 : 14}
                color={tokens.colors.warning}
              />
              <Text
                variant={isCompact ? "captionSmall" : "caption"}
                weight="semibold"
                tabular
                style={{ color: tokens.colors.text }}
              >
                {ratingLabel.split(" ")[0]}
              </Text>
            </View>
          ) : null}
        </View>

        {(captionParts.length > 0 || distanceStr) ? (
          <Text
            variant="captionSmall"
            numberOfLines={1}
            style={{ color: tokens.colors.textMuted, marginTop: 2 }}
          >
            {[...(distanceStr ? [distanceStr] : []), ...captionParts].join(" · ")}
          </Text>
        ) : null}

        <View style={styles.metaRow}>
          {isFreeDelivery ? (
            <View
              style={[
                styles.freeTag,
                { backgroundColor: tokens.colors.successSoft },
              ]}
            >
              <Text
                variant="captionSmall"
                weight="bold"
                style={{ color: tokens.colors.success, fontSize: 11 }}
              >
                {t("food.freeDelivery")}
              </Text>
            </View>
          ) : typeof deliveryFee === "number" && deliveryFee > 0 ? (
            <Text
              variant="captionSmall"
              tabular
              style={{ color: tokens.colors.textMuted }}
            >
              {`${t("checkout.deliveryFee")} ${formatAmd(deliveryFee)}`}
            </Text>
          ) : null}
        </View>
      </View>
    </TapScale>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: 18,
  },
  cardGrid: {
    flex: 1,
    marginBottom: 4,
  },
  cardRail: {
    width: 248,
    marginBottom: 0,
  },
  coverContainer: {
    position: "relative",
    width: "100%",
  },
  logoFallback: {
    width: "100%",
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
    overflow: "hidden",
  },
  brandLogo: {
    width: "100%",
    height: "100%",
  },
  promoPill: {
    position: "absolute",
    top: 10,
    left: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  zonePill: {
    position: "absolute",
    bottom: 10,
    left: 10,
    maxWidth: "70%",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  heartButton: {
    position: "absolute",
    bottom: 10,
    right: 10,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  etaPill: {
    position: "absolute",
    top: 10,
    right: 10,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 9999,
  },
  body: {
    paddingTop: 28,
    paddingHorizontal: 2,
  },
  bodyCompact: {
    paddingTop: 28,
    paddingHorizontal: 2,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  ratingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    marginTop: 5,
  },
  freeTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
});
