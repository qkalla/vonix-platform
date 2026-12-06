import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import type { FoodRestaurant } from "@/services/foodOrders";
import { formatAmd } from "@/services/orderTotals";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import {
  formatRatingDisplay,
  StoreCover,
  StoreLogo,
} from "@/components/commerce/StoreMedia";

export type StoreCardProps = {
  store: FoodRestaurant;
  onPress: (store: FoodRestaurant) => void;
  isFavorite?: boolean;
  onToggleFavorite?: (storeId: string) => void;
  variant?: "full" | "grid";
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
  const isOpen = store.isOpen !== false;
  const ratingLabel = formatRatingDisplay(store.rating, store.ratingCount);
  const etaMinutes = store.deliveryMinutes > 0 ? store.deliveryMinutes : 25;
  const deliveryFee = store.deliveryFeeAmd;
  const isFreeDelivery = deliveryFee === 0;

  const captionParts: string[] = [];
  if (store.cuisineTags && store.cuisineTags.length > 0) {
    captionParts.push(store.cuisineTags.slice(0, 3).join(" · "));
  } else if (store.town) {
    captionParts.push(store.town);
  }

  // Build distance string from distanceMeters if available
  const distanceStr = store.distanceMeters != null && store.distanceMeters > 0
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
        onPress(store);
      }}
      style={[
        styles.card,
        isGrid ? styles.cardGrid : undefined,
        {
          backgroundColor: tokens.colors.surface,
          borderColor: tokens.colors.border,
        },
      ]}
    >
      <View style={styles.coverContainer}>
        <StoreCover
          name={store.name}
          photoUrl={store.photoUrl}
          photoAsset={store.photoAsset}
          aspectRatio={isGrid ? 16 / 10 : 16 / 9}
          radius={isGrid ? 14 : 16}
          isOpen={isOpen}
          opensAt={store.opensAt}
        />

        {/* Bottom gradient overlay for Yandex-style legibility */}
        <LinearGradient
          colors={["transparent", "rgba(0,0,0,0.52)"]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 0, y: 1 }}
          style={styles.coverGradient}
          pointerEvents="none"
        />

        {/* Top-left heart button */}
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
              { backgroundColor: "rgba(255, 255, 255, 0.92)" },
            ]}
          >
            <Ionicons
              name={isFavorite ? "heart" : "heart-outline"}
              size={18}
              color={isFavorite ? "#EF4444" : "#0F172A"}
            />
          </TouchableOpacity>
        ) : null}

        {/* Top-right white EtaPill */}
        <View
          style={[
            styles.etaPill,
            { backgroundColor: "#FFFFFF" },
          ]}
        >
          <Text
            variant="captionSmall"
            weight="semibold"
            tabular
            style={{ color: "#0F172A" }}
          >
            {`${etaMinutes} min`}
          </Text>
        </View>

        {/* Promo badge if present */}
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
              style={{ color: "#FFFFFF" }}
            >
              {store.promoBadge}
            </Text>
          </View>
        ) : null}

        {/* Overlapping circular logo */}
        <View style={isGrid ? styles.logoAnchorGrid : styles.logoAnchor}>
          <StoreLogo
            name={store.name}
            photoUrl={store.photoUrl}
            photoAsset={store.photoAsset}
            size={isGrid ? 38 : 48}
          />
        </View>
      </View>

      <View style={isGrid ? styles.bodyGrid : styles.body}>
        <View style={styles.titleRow}>
          <Text
            variant={isGrid ? "label" : "cardTitle"}
            weight="semibold"
            numberOfLines={1}
            style={{ color: tokens.colors.text, flex: 1 }}
          >
            {store.name}
          </Text>
          {ratingLabel ? (
            <View style={styles.ratingRow}>
              <Ionicons name="star" size={isGrid ? 12 : 14} color="#F59E0B" />
              <Text
                variant={isGrid ? "captionSmall" : "caption"}
                weight="semibold"
                tabular
                style={{ color: tokens.colors.text }}
              >
                {ratingLabel}
              </Text>
            </View>
          ) : null}
        </View>

        {(captionParts.length > 0 || distanceStr) ? (
          <Text
            variant="caption"
            numberOfLines={1}
            style={{ color: tokens.colors.textMuted, marginTop: 2 }}
          >
            {[...(distanceStr ? [distanceStr] : []), ...captionParts].join(" · ")}
          </Text>
        ) : null}

        <View style={styles.metaRow}>
          {isFreeDelivery ? (
            <Text
              variant="captionSmall"
              weight="semibold"
              style={{ color: tokens.colors.success }}
            >
              {t("food.freeDelivery")}
            </Text>
          ) : typeof deliveryFee === "number" && deliveryFee > 0 ? (
            <Text
              variant="caption"
              tabular
              style={{ color: tokens.colors.textMuted }}
            >
              {`${t("checkout.deliveryFee")} ${formatAmd(deliveryFee)}`}
            </Text>
          ) : null}

          {store.minimumOrderAmd > 0 ? (
            <Text
              variant="caption"
              tabular
              style={{ color: tokens.colors.textMuted }}
            >
              {`${isFreeDelivery || (typeof deliveryFee === "number" && deliveryFee > 0) ? " · " : ""}Min ${formatAmd(store.minimumOrderAmd)}`}
            </Text>
          ) : null}
        </View>
      </View>
    </TapScale>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    marginBottom: 16,
  },
  cardGrid: {
    flex: 1,
    marginBottom: 0,
    borderWidth: 1,
    padding: 8,
    borderRadius: 16,
  },
  coverContainer: {
    position: "relative",
    width: "100%",
  },
  coverGradient: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: "55%",
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
  },
  heartButton: {
    position: "absolute",
    top: 10,
    left: 10,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  etaPill: {
    position: "absolute",
    top: 10,
    right: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9999,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  promoPill: {
    position: "absolute",
    bottom: 10,
    right: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  logoAnchor: {
    position: "absolute",
    left: 12,
    bottom: -24,
  },
  logoAnchorGrid: {
    position: "absolute",
    left: 8,
    bottom: -18,
  },
  body: {
    paddingTop: 30,
    paddingBottom: 4,
  },
  bodyGrid: {
    paddingTop: 22,
    paddingBottom: 2,
    paddingHorizontal: 2,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  ratingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingTop: 2,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    marginTop: 4,
  },
});
