import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import type { FoodMenuItem } from "@/services/foodOrders";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { formatAmd } from "@/services/orderTotals";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import {
  Image,
  StyleSheet,
  TouchableOpacity,
  View,
  type ImageSourcePropType,
} from "react-native";

function resolveItemPhoto(item: FoodMenuItem): ImageSourcePropType | undefined {
  if (item.photoAsset) return item.photoAsset;
  if (item.photoUrl && item.photoUrl.trim().length > 0) {
    return { uri: item.photoUrl };
  }
  return undefined;
}

export function AddOrStepperPill({
  quantity,
  disabled,
  onAdd,
  onIncrement,
  onDecrement,
  accessibilityLabel,
}: {
  quantity: number;
  disabled?: boolean;
  onAdd: () => void;
  onIncrement: () => void;
  onDecrement: () => void;
  accessibilityLabel: string;
}) {
  const tokens = useTokens();

  if (quantity > 0) {
    return (
      <View
        style={[
          styles.stepperPill,
          { backgroundColor: tokens.colors.primary },
        ]}
      >
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${accessibilityLabel}`}
          hitSlop={6}
          onPress={() => {
            selectionHaptic();
            onDecrement();
          }}
          style={styles.stepperSideBtn}
        >
          <Ionicons
            name={quantity === 1 ? "trash-outline" : "remove"}
            size={15}
            color={tokens.colors.onPrimary}
          />
        </TouchableOpacity>
        <Text
          variant="label"
          weight="bold"
          tabular
          style={{ color: tokens.colors.onPrimary, minWidth: 18, textAlign: "center" }}
        >
          {quantity}
        </Text>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Increase ${accessibilityLabel}`}
          disabled={disabled}
          hitSlop={6}
          onPress={() => {
            selectionHaptic();
            onIncrement();
          }}
          style={styles.stepperSideBtn}
        >
          <Ionicons name="add" size={16} color={tokens.colors.onPrimary} />
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`Add ${accessibilityLabel}`}
      disabled={disabled}
      hitSlop={6}
      onPress={() => {
        selectionHaptic();
        onAdd();
      }}
      style={[
        styles.plusCircle,
        {
          backgroundColor: disabled
            ? tokens.colors.disabled
            : tokens.colors.primary,
        },
      ]}
    >
      <Ionicons
        name="add"
        size={20}
        color={disabled ? tokens.colors.disabledText : "#FFFFFF"}
      />
    </TouchableOpacity>
  );
}

/**
 * Compact Restaurant ProductRow:
 * - Left: 2-line BodyStrong title, 2-line muted description, BodyStrong price in ֏, small radius-8 pills.
 * - Right: 96x96 (radius 12) photo with 36px blue + circle (or - qty + pill) ONLY if photo exists.
 * - If no photo exists: omits photo slot completely so text expands cleanly and + aligns to right edge.
 */
export function RestaurantProductRow({
  item,
  quantity = 0,
  storeOpen = true,
  closedLabel,
  onPress,
  onQuickAdd,
  onIncrement,
  onDecrement,
}: {
  item: FoodMenuItem;
  quantity?: number;
  storeOpen?: boolean;
  /** Shown when the item can't be added (closed or out-of-zone). */
  closedLabel?: string;
  onPress: (item: FoodMenuItem) => void;
  onQuickAdd: (item: FoodMenuItem) => void;
  onIncrement: (item: FoodMenuItem) => void;
  onDecrement: (item: FoodMenuItem) => void;
}) {
  const tokens = useTokens();
  const { t } = useLanguage();
  const photo = resolveItemPhoto(item);
  const soldOut = item.soldOut === true;
  const actionDisabled = soldOut || !storeOpen;

  const badges: { label: string; bg: string; color: string }[] = [];
  if (item.popular) {
    badges.push({
      label: "Popular",
      bg: tokens.colors.primarySoft,
      color: tokens.colors.primary,
    });
  }
  if (item.isNew) {
    badges.push({
      label: "New",
      bg: tokens.colors.successSoft,
      color: tokens.colors.success,
    });
  }
  if (item.isSpicy) {
    badges.push({
      label: "Spicy",
      bg: tokens.colors.warningSoft,
      color: tokens.colors.warning,
    });
  }
  if (item.isVegan) {
    badges.push({
      label: "Vegan",
      bg: tokens.colors.successSoft,
      color: tokens.colors.success,
    });
  }

  return (
    <TapScale
      accessibilityRole="button"
      accessibilityLabel={item.name}
      onPress={() => {
        selectionHaptic();
        onPress(item);
      }}
      style={[
        styles.rowContainer,
        { borderBottomColor: tokens.colors.divider },
        soldOut ? { opacity: 0.5 } : undefined,
      ]}
    >
      <View style={styles.rowTextCol}>
        {badges.length > 0 ? (
          <View style={styles.pillRow}>
            {badges.map((b) => (
              <View
                key={b.label}
                style={[styles.smallPill, { backgroundColor: b.bg }]}
              >
                <Text
                  variant="captionSmall"
                  weight="semibold"
                  style={{ color: b.color }}
                >
                  {b.label}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        <Text
          variant="cardTitleCompact"
          weight="semibold"
          numberOfLines={2}
          style={{ color: tokens.colors.text }}
        >
          {item.name}
        </Text>

        {item.description ? (
          <Text
            variant="caption"
            numberOfLines={2}
            style={{ color: tokens.colors.textMuted, marginTop: 3 }}
          >
            {item.description}
          </Text>
        ) : null}

        <View style={styles.rowPriceMeta}>
          <Text
            variant="bodyCompact"
            weight="semibold"
            tabular
            style={{ color: tokens.colors.text }}
          >
            {formatAmd(item.priceAmd)}
          </Text>
          {soldOut ? (
            <Text
              variant="captionSmall"
              weight="semibold"
              style={{ color: tokens.colors.danger }}
            >
              {t("food.soldOut")}
            </Text>
          ) : !storeOpen ? (
            <Text
              variant="captionSmall"
              style={{ color: tokens.colors.textMuted }}
            >
              {closedLabel ?? t("food.storeClosed")}
            </Text>
          ) : null}
        </View>
      </View>

      {photo ? (
        <View style={styles.rowPhotoWrap}>
          <Image source={photo} resizeMode="cover" style={styles.rowPhoto} />
          {!soldOut ? (
            <View style={styles.rowPhotoAction}>
              <AddOrStepperPill
                quantity={quantity}
                disabled={actionDisabled}
                onAdd={() => onQuickAdd(item)}
                onIncrement={() => onIncrement(item)}
                onDecrement={() => onDecrement(item)}
                accessibilityLabel={item.name}
              />
            </View>
          ) : null}
        </View>
      ) : !soldOut ? (
        <View style={styles.rowNoPhotoAction}>
          <AddOrStepperPill
            quantity={quantity}
            disabled={actionDisabled}
            onAdd={() => onQuickAdd(item)}
            onIncrement={() => onIncrement(item)}
            onDecrement={() => onDecrement(item)}
            accessibilityLabel={item.name}
          />
        </View>
      ) : null}
    </TapScale>
  );
}

/**
 * 2-column ProductGridCard for Grocery & Markets and Pharmacy:
 * - 1:1 photo (radius 16) when photo exists; omitted cleanly when missing.
 * - 36px blue + button that transforms into - 2 + pill stepper once added.
 * - Rx badge for requiresPrescription items (cannot be added via +; tapping opens sheet).
 */
export function ProductGridCard({
  item,
  quantity = 0,
  storeOpen = true,
  closedLabel,
  onPress,
  onQuickAdd,
  onIncrement,
  onDecrement,
}: {
  item: FoodMenuItem;
  quantity?: number;
  storeOpen?: boolean;
  closedLabel?: string;
  onPress: (item: FoodMenuItem) => void;
  onQuickAdd: (item: FoodMenuItem) => void;
  onIncrement: (item: FoodMenuItem) => void;
  onDecrement: (item: FoodMenuItem) => void;
}) {
  const tokens = useTokens();
  const { t } = useLanguage();
  const photo = resolveItemPhoto(item);
  const soldOut = item.soldOut === true;
  const isRx = item.requiresPrescription === true;
  const actionDisabled = soldOut || !storeOpen;

  return (
    <TapScale
      accessibilityRole="button"
      accessibilityLabel={item.name}
      onPress={() => {
        selectionHaptic();
        onPress(item);
      }}
      style={[
        styles.gridCard,
        {
          backgroundColor: tokens.colors.surface,
          borderColor: tokens.colors.border,
        },
        soldOut ? { opacity: 0.5 } : undefined,
      ]}
    >
      {photo ? (
        <View style={styles.gridPhotoWrap}>
          <Image source={photo} resizeMode="cover" style={styles.gridPhoto} />
          {isRx ? (
            <View
              style={[
                styles.rxBadge,
                { backgroundColor: tokens.colors.warningSoft },
              ]}
            >
              <Text
                variant="captionSmall"
                weight="bold"
                style={{ color: tokens.colors.warning }}
              >
                Rx
              </Text>
            </View>
          ) : null}
          {!soldOut && !isRx ? (
            <View style={styles.gridPhotoAction}>
              <AddOrStepperPill
                quantity={quantity}
                disabled={actionDisabled}
                onAdd={() => onQuickAdd(item)}
                onIncrement={() => onIncrement(item)}
                onDecrement={() => onDecrement(item)}
                accessibilityLabel={item.name}
              />
            </View>
          ) : null}
        </View>
      ) : (
        <View style={styles.gridNoPhotoTopRow}>
          {isRx ? (
            <View
              style={[
                styles.rxInlineBadge,
                { backgroundColor: tokens.colors.warningSoft },
              ]}
            >
              <Text
                variant="captionSmall"
                weight="bold"
                style={{ color: tokens.colors.warning }}
              >
                Rx
              </Text>
            </View>
          ) : (
            <View />
          )}
          {!soldOut && !isRx ? (
            <AddOrStepperPill
              quantity={quantity}
              disabled={actionDisabled}
              onAdd={() => onQuickAdd(item)}
              onIncrement={() => onIncrement(item)}
              onDecrement={() => onDecrement(item)}
              accessibilityLabel={item.name}
            />
          ) : null}
        </View>
      )}

      <View style={styles.gridBody}>
        <Text
          variant="bodyCompact"
          weight="bold"
          tabular
          style={{ color: tokens.colors.text }}
        >
          {formatAmd(item.priceAmd)}
        </Text>
        <Text
          variant="label"
          weight="semibold"
          numberOfLines={2}
          style={{ color: tokens.colors.text, marginTop: 2 }}
        >
          {item.name}
        </Text>
        {item.unitLabel ? (
          <Text
            variant="captionSmall"
            numberOfLines={1}
            style={{ color: tokens.colors.textMuted, marginTop: 2 }}
          >
            {item.unitLabel}
          </Text>
        ) : null}
        {soldOut ? (
          <Text
            variant="captionSmall"
            weight="semibold"
            style={{ color: tokens.colors.danger, marginTop: 4 }}
          >
            {t("food.soldOut")}
          </Text>
        ) : isRx ? (
          <Text
            variant="captionSmall"
            weight="medium"
            style={{ color: tokens.colors.warning, marginTop: 4 }}
          >
            {t("food.prescriptionRequired")}
          </Text>
        ) : !storeOpen ? (
          <Text
            variant="captionSmall"
            weight="medium"
            style={{ color: tokens.colors.textMuted, marginTop: 4 }}
          >
            {closedLabel ?? t("food.storeClosed")}
          </Text>
        ) : null}
      </View>
    </TapScale>
  );
}

/**
 * Editorial 2-column card for Shops & Beauty:
 * - Taller 4:5 product photo when available (omitted cleanly if missing).
 * - Brand caption above product name.
 */
export function EditorialProductCard({
  item,
  quantity = 0,
  storeOpen = true,
  closedLabel,
  onPress,
  onQuickAdd,
  onIncrement,
  onDecrement,
}: {
  item: FoodMenuItem;
  quantity?: number;
  storeOpen?: boolean;
  closedLabel?: string;
  onPress: (item: FoodMenuItem) => void;
  onQuickAdd: (item: FoodMenuItem) => void;
  onIncrement: (item: FoodMenuItem) => void;
  onDecrement: (item: FoodMenuItem) => void;
}) {
  const tokens = useTokens();
  const { t } = useLanguage();
  const photo = resolveItemPhoto(item);
  const soldOut = item.soldOut === true;
  const actionDisabled = soldOut || !storeOpen;

  return (
    <TapScale
      accessibilityRole="button"
      accessibilityLabel={item.name}
      onPress={() => {
        selectionHaptic();
        onPress(item);
      }}
      style={[
        styles.gridCard,
        {
          backgroundColor: tokens.colors.surface,
          borderColor: tokens.colors.border,
        },
        soldOut ? { opacity: 0.5 } : undefined,
      ]}
    >
      {photo ? (
        <View style={styles.editorialPhotoWrap}>
          <Image source={photo} resizeMode="cover" style={styles.gridPhoto} />
          {!soldOut ? (
            <View style={styles.gridPhotoAction}>
              <AddOrStepperPill
                quantity={quantity}
                disabled={actionDisabled}
                onAdd={() => onQuickAdd(item)}
                onIncrement={() => onIncrement(item)}
                onDecrement={() => onDecrement(item)}
                accessibilityLabel={item.name}
              />
            </View>
          ) : null}
        </View>
      ) : (
        <View style={styles.gridNoPhotoTopRow}>
          <View />
          {!soldOut ? (
            <AddOrStepperPill
              quantity={quantity}
              disabled={actionDisabled}
              onAdd={() => onQuickAdd(item)}
              onIncrement={() => onIncrement(item)}
              onDecrement={() => onDecrement(item)}
              accessibilityLabel={item.name}
            />
          ) : null}
        </View>
      )}

      <View style={styles.gridBody}>
        {item.brand ? (
          <Text
            variant="captionSmall"
            weight="semibold"
            numberOfLines={1}
            style={{
              color: tokens.colors.textMuted,
              textTransform: "uppercase",
              letterSpacing: 0.5,
            }}
          >
            {item.brand}
          </Text>
        ) : null}
        <Text
          variant="label"
          weight="semibold"
          numberOfLines={2}
          style={{ color: tokens.colors.text, marginTop: 2 }}
        >
          {item.name}
        </Text>
        <Text
          variant="bodyCompact"
          weight="bold"
          tabular
          style={{ color: tokens.colors.text, marginTop: 4 }}
        >
          {formatAmd(item.priceAmd)}
        </Text>
        {!storeOpen && !soldOut ? (
          <Text
            variant="captionSmall"
            weight="medium"
            style={{ color: tokens.colors.textMuted, marginTop: 4 }}
          >
            {closedLabel ?? t("food.storeClosed")}
          </Text>
        ) : null}
      </View>
    </TapScale>
  );
}

const styles = StyleSheet.create({
  plusCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  stepperPill: {
    height: 36,
    borderRadius: 18,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    gap: 6,
  },
  stepperSideBtn: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  rowContainer: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  rowTextCol: {
    flex: 1,
    justifyContent: "center",
  },
  pillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 4,
  },
  smallPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  rowPriceMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 6,
  },
  rowPhotoWrap: {
    position: "relative",
    width: 88,
    height: 88,
    borderRadius: 16,
    overflow: "hidden",
  },
  rowPhoto: {
    width: 88,
    height: 88,
    borderRadius: 16,
  },
  rowPhotoAction: {
    position: "absolute",
    bottom: 6,
    right: 6,
  },
  rowNoPhotoAction: {
    justifyContent: "center",
    alignItems: "flex-end",
  },
  gridCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    padding: 10,
  },
  gridPhotoWrap: {
    position: "relative",
    width: "100%",
    aspectRatio: 1,
    borderRadius: 12,
    overflow: "hidden",
    marginBottom: 8,
  },
  editorialPhotoWrap: {
    position: "relative",
    width: "100%",
    aspectRatio: 4 / 5,
    borderRadius: 12,
    overflow: "hidden",
    marginBottom: 8,
  },
  gridPhoto: {
    width: "100%",
    height: "100%",
  },
  gridPhotoAction: {
    position: "absolute",
    bottom: 6,
    right: 6,
  },
  gridNoPhotoTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  rxBadge: {
    position: "absolute",
    top: 6,
    left: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  rxInlineBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  gridBody: {
    flex: 1,
  },
});
