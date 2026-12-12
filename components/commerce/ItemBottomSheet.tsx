import {
  AppText as Text,
  BottomSheet,
  Checkbox,
  Divider,
  PrimaryButton,
  QuantityStepper,
  Radio,
  TextField,
} from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import type {
  FoodAddon,
  FoodMenuItem,
  FoodOptionGroup,
} from "@/services/foodOrders";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { cartLineTotalAmd, formatAmd } from "@/services/orderTotals";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import {
  Image,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";

export type ItemSheetSelection = {
  item: FoodMenuItem;
  quantity: number;
  selectedAddons: { groupId: string; optionIds: string[] }[];
  addons: FoodAddon[];
  note: string;
};

export function ItemBottomSheet({
  visible,
  item,
  storeOpen = true,
  blockedLabel,
  onBlockedPress,
  onClose,
  onAddToOrder,
}: {
  visible: boolean;
  item: FoodMenuItem | null;
  storeOpen?: boolean;
  /** Shown instead of the add label when the basket is blocked (closed store
   * or out-of-delivery-zone address). */
  blockedLabel?: string;
  /** One-tap recovery for a blocked basket, e.g. open the address picker. */
  onBlockedPress?: () => void;
  onClose: () => void;
  onAddToOrder: (selection: ItemSheetSelection) => void;
}) {
  const tokens = useTokens();
  const { t } = useLanguage();
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");
  const [selectedByGroup, setSelectedByGroup] = useState<
    Record<string, string[]>
  >({});

  useEffect(() => {
    if (!visible || !item) return;
    setQuantity(1);
    setNote("");
    // Do not auto-select required radio options if user should explicitly choose,
    // OR pre-select nothing so "Required" validation is clear and honest.
    setSelectedByGroup({});
  }, [visible, item]);

  const optionGroups = useMemo(() => item?.optionGroups ?? [], [item]);

  const requiredSatisfied = useMemo(() => {
    if (!item) return false;
    return optionGroups.every((group) => {
      if (!group.required && group.minSelections === 0) return true;
      const chosen = selectedByGroup[group.id] ?? [];
      return chosen.length >= Math.max(1, group.minSelections);
    });
  }, [item, optionGroups, selectedByGroup]);

  const selectedAddonsList = useMemo(() => {
    const out: FoodAddon[] = [];
    for (const group of optionGroups) {
      const ids = selectedByGroup[group.id] ?? [];
      for (const id of ids) {
        const opt = group.options.find((o) => o.id === id);
        if (opt) out.push(opt);
      }
    }
    return out;
  }, [optionGroups, selectedByGroup]);

  const lineTotalAmd = item
    ? cartLineTotalAmd({
        priceAmd: item.priceAmd,
        quantity,
        addons: selectedAddonsList,
      })
    : 0;

  const toggleOption = (group: FoodOptionGroup, optionId: string) => {
    selectionHaptic();
    setSelectedByGroup((prev) => {
      const current = prev[group.id] ?? [];
      const isSingle = group.maxSelections === 1;
      if (isSingle) {
        return { ...prev, [group.id]: [optionId] };
      }
      if (current.includes(optionId)) {
        return {
          ...prev,
          [group.id]: current.filter((id) => id !== optionId),
        };
      }
      const limit = Math.min(group.maxSelections, 3);
      if (current.length >= limit) {
        return prev;
      }
      return { ...prev, [group.id]: [...current, optionId] };
    });
  };

  if (!item) return null;

  const photo = item.photoAsset
    ? item.photoAsset
    : item.photoUrl
      ? { uri: item.photoUrl }
      : undefined;

  const isRx = item.requiresPrescription === true;
  const soldOut = item.soldOut === true;
  const blocked = !storeOpen;
  const canAdd = !blocked && !soldOut && !isRx && requiredSatisfied;
  const blockedActionable = blocked && !soldOut && typeof onBlockedPress === "function";

  return (
    <BottomSheet
      visible={visible}
      title={item.name}
      onClose={onClose}
      scrollable={false}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {photo ? (
          <Image source={photo} resizeMode="cover" style={styles.photo} />
        ) : null}

        {item.brand ? (
          <Text
            variant="captionSmall"
            weight="semibold"
            style={{
              color: tokens.colors.textMuted,
              textTransform: "uppercase",
              letterSpacing: 0.6,
              marginBottom: 4,
            }}
          >
            {item.brand}
          </Text>
        ) : null}

        <Text variant="sectionTitle" style={{ color: tokens.colors.text }}>
          {item.name}
        </Text>

        <View style={styles.priceMetaRow}>
          <Text
            variant="cardTitle"
            weight="bold"
            tabular
            style={{ color: tokens.colors.text }}
          >
            {formatAmd(item.priceAmd)}
          </Text>
          {item.unitLabel ? (
            <Text variant="caption" style={{ color: tokens.colors.textMuted }}>
              {`· ${item.unitLabel}`}
            </Text>
          ) : null}
        </View>

        {item.description ? (
          <Text
            variant="bodyCompact"
            style={{ color: tokens.colors.textMuted, marginTop: 8 }}
          >
            {item.description}
          </Text>
        ) : null}

        {isRx ? (
          <View
            style={[
              styles.rxNotice,
              {
                backgroundColor: tokens.colors.warningSoft,
                borderColor: tokens.colors.warning,
              },
            ]}
          >
            <Ionicons
              name="document-text-outline"
              size={20}
              color={tokens.colors.warning}
            />
            <View style={{ flex: 1 }}>
              <Text
                variant="label"
                weight="semibold"
                style={{ color: tokens.colors.warning }}
              >
                {t("food.prescriptionRequired")}
              </Text>
              <Text
                variant="caption"
                style={{ color: tokens.colors.textMuted, marginTop: 2 }}
              >
                {t("food.prescriptionNotice")}
              </Text>
            </View>
          </View>
        ) : null}

        {optionGroups.map((group) => {
          const isVariantChips =
            group.maxSelections === 1 &&
            /size|color|colour|shade/i.test(group.label);
          const chosen = selectedByGroup[group.id] ?? [];

          return (
            <View key={group.id} style={styles.groupBlock}>
              <Divider style={{ marginBottom: 14 }} />
              <View style={styles.groupHeader}>
                <Text
                  variant="cardTitleCompact"
                  style={{ color: tokens.colors.text }}
                >
                  {group.label}
                </Text>
                {group.required ? (
                  <Text
                    variant="captionSmall"
                    weight="semibold"
                    style={{ color: tokens.colors.primary }}
                  >
                    {t("food.required")}
                  </Text>
                ) : (
                  <Text
                    variant="captionSmall"
                    style={{ color: tokens.colors.textMuted }}
                  >
                    {`${t("food.optionalUpTo")} ${Math.min(group.maxSelections, 3)}`}
                  </Text>
                )}
              </View>

              {isVariantChips ? (
                <View style={styles.variantChipsRow}>
                  {group.options.map((opt) => {
                    const active = chosen.includes(opt.id);
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
                        onPress={() => toggleOption(group, opt.id)}
                        style={[
                          styles.variantChip,
                          {
                            backgroundColor: active
                              ? tokens.colors.primarySoft
                              : tokens.colors.surfaceMuted,
                            borderColor: active
                              ? tokens.colors.primary
                              : tokens.colors.border,
                          },
                        ]}
                      >
                        <Text
                          variant="label"
                          weight={active ? "semibold" : "medium"}
                          style={{
                            color: active
                              ? tokens.colors.primary
                              : tokens.colors.text,
                          }}
                        >
                          {opt.label}
                          {opt.priceAmd > 0
                            ? ` (+${formatAmd(opt.priceAmd)})`
                            : ""}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  {group.options.map((opt) => {
                    const active = chosen.includes(opt.id);
                    const isRadio = group.maxSelections === 1;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        accessibilityRole={isRadio ? "radio" : "checkbox"}
                        accessibilityState={{ checked: active }}
                        onPress={() => toggleOption(group, opt.id)}
                        style={styles.optionRow}
                      >
                        {isRadio ? (
                          <Radio
                            selected={active}
                            onPress={() => toggleOption(group, opt.id)}
                            label={opt.label}
                          />
                        ) : (
                          <Checkbox
                            checked={active}
                            onChange={() => toggleOption(group, opt.id)}
                            label={opt.label}
                          />
                        )}
                        {opt.priceAmd > 0 ? (
                          <Text
                            variant="label"
                            tabular
                            style={{ color: tokens.colors.textMuted }}
                          >
                            {`+${formatAmd(opt.priceAmd)}`}
                          </Text>
                        ) : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>
          );
        })}

        {!isRx ? (
          <View style={styles.noteBlock}>
            <Divider style={{ marginBottom: 14 }} />
            <TextField
              label={t("cart.storeNotePlaceholder")}
              value={note}
              onChangeText={setNote}
              placeholder={t("cart.storeNotePlaceholder")}
            />
          </View>
        ) : null}
      </ScrollView>

      {!isRx ? (
        <View
          style={[
            styles.stickyFooter,
            { borderTopColor: tokens.colors.divider },
          ]}
        >
          <QuantityStepper
            value={quantity}
            minimum={1}
            maximum={20}
            onChange={(next) => setQuantity(next)}
          />
          <View style={{ flex: 1 }}>
            <PrimaryButton
              label={
                soldOut
                  ? t("food.soldOut")
                  : blocked
                    ? (blockedLabel ?? t("food.storeClosed"))
                    : `${t("food.addToOrder")} · ${formatAmd(lineTotalAmd)}`
              }
              disabled={!canAdd && !blockedActionable}
              onPress={() => {
                if (blocked) {
                  if (blockedActionable) {
                    selectionHaptic();
                    onBlockedPress?.();
                  }
                  return;
                }
                if (!canAdd) return;
                selectionHaptic();
                const selectedAddons = optionGroups
                  .map((g) => ({
                    groupId: g.id,
                    optionIds: selectedByGroup[g.id] ?? [],
                  }))
                  .filter((g) => g.optionIds.length > 0);
                onAddToOrder({
                  item,
                  quantity,
                  selectedAddons,
                  addons: selectedAddonsList,
                  note: note.trim(),
                });
              }}
            />
          </View>
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 16,
  },
  photo: {
    width: "100%",
    aspectRatio: 16 / 10,
    borderRadius: 16,
    marginBottom: 14,
  },
  priceMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 6,
  },
  rxNotice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 14,
  },
  groupBlock: {
    marginTop: 16,
  },
  groupHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  variantChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  variantChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 4,
  },
  noteBlock: {
    marginTop: 16,
  },
  stickyFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
