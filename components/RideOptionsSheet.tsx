import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { selectionHaptic } from "@/services/haptics";
import { formatAmd } from "@/services/orderTotals";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import type { RideOptions } from "@/type";
import { useLanguage } from "@/services/language";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";
import { useAppTheme } from "@/services/theme";

const CONFIRM_BG = "#111827";
const CONFIRM_TEXT = "#FFFFFF";
const CHECKBOX_SIZE = 22;
const ICON_BADGE_SIZE = 36;

const accessibilityChoices: RideOptions["accessibilityOptions"] = [
  "wheelchair_access",
  "extra_time",
  "hearing_support",
];

export function RideOptionsSheet({
  visible,
  value,
  onChange,
  onClose,
  promoCode,
  promoDiscountAmd,
  onApplyPromo,
  onClearPromo,
}: {
  visible: boolean;
  value: RideOptions;
  onChange: (next: RideOptions) => void;
  onClose: () => void;
  promoCode?: string;
  promoDiscountAmd?: number;
  onApplyPromo?: (code: string) => void;
  onClearPromo?: () => void;
}) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [showPassenger, setShowPassenger] = useState(value.bookForSomeoneElse);
  const [promoInput, setPromoInput] = useState(promoCode ?? "");
  const hasPromo = Boolean(promoCode && promoDiscountAmd && promoDiscountAmd > 0);

  useEffect(() => {
    setShowPassenger(value.bookForSomeoneElse);
  }, [value.bookForSomeoneElse]);

  const toggle = (key: "childSeat" | "petTransport" | "bookForSomeoneElse") => {
    const nextValue = !value[key];
    onChange({
      ...value,
      [key]: nextValue,
      ...(key === "bookForSomeoneElse"
        ? nextValue
          ? { passengerPhone: value.passengerPhone || "+374" }
          : { passengerName: "", passengerPhone: "" }
        : {}),
    });
    if (key === "bookForSomeoneElse") setShowPassenger(nextValue);
  };

  const toggleAccessibility = (
    choice: (typeof accessibilityChoices)[number],
  ) => {
    const selected = value.accessibilityOptions.includes(choice);
    onChange({
      ...value,
      accessibilityOptions: selected
        ? value.accessibilityOptions.filter((item) => item !== choice)
        : [...value.accessibilityOptions, choice],
    });
  };

  const optionRow = (
    title: string,
    description: string,
    selected: boolean,
    onPress: () => void,
    icon: React.ComponentProps<typeof Ionicons>["name"],
  ) => (
    <TapScale
      key={title}
      accessibilityRole="button"
      accessibilityState={{ checked: selected }}
      onPress={() => {
        selectionHaptic();
        onPress();
      }}
      style={styles.option}
    >
      <View style={[styles.iconBadge, selected && styles.iconBadgeSelected]}>
        <Ionicons
          name={icon}
          size={20}
          color={selected ? "#111827" : tokens.colors.textMuted}
        />
      </View>
      <View style={styles.optionCopy}>
        <Text style={[styles.optionTitle, { color: tokens.colors.ink }]} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[styles.optionDescription, { color: tokens.colors.textMuted }]} numberOfLines={1}>
          {description}
        </Text>
      </View>
      <View style={[styles.checkboxWrap, selected && styles.checkboxSelected]}>
        <Ionicons
          name={selected ? "checkmark" : "ellipse-outline"}
          size={18}
          color={selected ? "#FFFFFF" : tokens.colors.muted}
        />
      </View>
    </TapScale>
  );

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={visible}
    >
      <SafeAreaView edges={["top", "bottom"]} style={styles.safeArea}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.container}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: tokens.colors.text }]}>
              {t("rideOptions.title")}
            </Text>
            <TouchableOpacity
              accessibilityLabel={t("nav.close")}
              accessibilityRole="button"
              onPress={onClose}
              style={[styles.close, { backgroundColor: tokens.colors.surface }]}
            >
              <Ionicons name="close" size={21} color={tokens.colors.text} />
            </TouchableOpacity>
          </View>
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={[styles.section, { color: tokens.colors.textMuted }]}>
              {t("rideOptions.addOns")}
            </Text>
            {optionRow(
              t("rideOptions.childSeat"),
              t("rideOptions.childSeatDetail"),
              value.childSeat,
              () => toggle("childSeat"),
              "happy-outline",
            )}
            {optionRow(
              t("rideOptions.pet"),
              t("rideOptions.petDetail"),
              value.petTransport,
              () => toggle("petTransport"),
              "paw-outline",
            )}

            <Text style={[styles.section, { color: tokens.colors.textMuted }]}>
              {t("checkout.promoCode")}
            </Text>
            <View style={styles.promoRow}>
              <TextInput
                value={promoInput}
                onChangeText={setPromoInput}
                placeholder={t("checkout.promoCode")}
                placeholderTextColor={tokens.colors.muted}
                autoCapitalize="characters"
                autoCorrect={false}
                style={[styles.promoInput, { color: tokens.colors.text }]}
              />
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => {
                  selectionHaptic();
                  const code = promoInput.trim().toUpperCase();
                  if (code) onApplyPromo?.(code);
                  setPromoInput("");
                  onClose();
                }}
                style={[styles.promoApplyBtn, { backgroundColor: "#32BB78" }]}
              >
                <Text style={[styles.promoApplyText, { color: CONFIRM_TEXT }]}>
                  {t("checkout.apply")}
                </Text>
              </TouchableOpacity>
            </View>
            {hasPromo ? (
              <View style={styles.promoAppliedRow}>
                <Ionicons name="checkmark-circle" size={18} color={tokens.colors.success} />
                <Text style={[styles.promoAppliedText, { color: tokens.colors.text }]}>
                  {promoCode} · -{formatAmd(promoDiscountAmd ?? 0)}
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => {
                    selectionHaptic();
                    onClearPromo?.();
                    setPromoInput("");
                  }}
                  style={styles.promoClearBtn}
                >
                  <Ionicons name="close" size={16} color={tokens.colors.textMuted} />
                </TouchableOpacity>
              </View>
            ) : null}

            <Text style={[styles.section, { color: tokens.colors.textMuted }]}>
              {t("rideOptions.requests")}
            </Text>
            {optionRow(
              t("rideOptions.bookForSomeone"),
              t("rideOptions.bookForSomeoneDetail"),
              value.bookForSomeoneElse,
              () => toggle("bookForSomeoneElse"),
              "person-add-outline",
            )}
            {showPassenger ? (
              <View style={styles.passengerFields}>
                <TextInput
                  accessibilityLabel={t("rideOptions.passengerName")}
                  autoCapitalize="words"
                  maxLength={120}
                  onChangeText={(passengerName) =>
                    onChange({ ...value, passengerName })
                  }
                  placeholder={t("rideOptions.passengerName")}
                  placeholderTextColor={tokens.colors.muted}
                  style={[styles.input, { color: tokens.colors.text }]}
                  value={value.passengerName}
                />
                <PhoneNumberInput
                  accessibilityLabel={t("rideOptions.passengerPhone")}
                  onChangeText={(passengerPhone) =>
                    onChange({ ...value, passengerPhone })
                  }
                  placeholder="+374 XXXXXXXXX"
                  placeholderTextColor={tokens.colors.muted}
                  style={[styles.input, { color: tokens.colors.text }]}
                  value={value.passengerPhone ?? ""}
                />
              </View>
            ) : null}

            <View style={styles.field}>
              <Text style={[styles.fieldLabel, { color: tokens.colors.text }]}>
                {t("rideOptions.instructions")}
              </Text>
              <TextInput
                accessibilityLabel={t("rideOptions.instructions")}
                maxLength={500}
                multiline
                onChangeText={(driverInstructions) =>
                  onChange({ ...value, driverInstructions })
                }
                placeholder={t("rideOptions.instructionsHint")}
                placeholderTextColor={tokens.colors.muted}
                style={[styles.input, styles.multiline, { color: tokens.colors.text }]}
                value={value.driverInstructions}
              />
            </View>

            <Text style={[styles.section, { color: tokens.colors.textMuted }]}>
              {t("rideOptions.accessibility")}
            </Text>
            {accessibilityChoices.map((choice) => (
              <View key={choice}>
                {optionRow(
                  t(`rideOptions.${choice}`),
                  t(`rideOptions.${choice}Detail`),
                  value.accessibilityOptions.includes(choice),
                  () => toggleAccessibility(choice),
                  choice === "wheelchair_access"
                    ? "accessibility-outline"
                    : choice === "extra_time"
                      ? "time-outline"
                      : "ear-outline",
                )}
              </View>
            ))}
          </ScrollView>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={onClose}
            style={[styles.done, { backgroundColor: CONFIRM_BG }]}
          >
            <Text style={[styles.doneText, { color: CONFIRM_TEXT }]}>
              {t("rideOptions.done")}
            </Text>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function createStyles(tokens: DesignTokens) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: tokens.colors.background,
      borderTopWidth: 1,
      borderColor: tokens.colors.border,
    },
    container: { flex: 1 },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: tokens.spacing.screen,
      paddingVertical: tokens.spacing.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
    },
    title: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, lineHeight: tokens.typography.sectionTitle.lineHeight, fontWeight: "700" },
    close: {
      width: tokens.sizes.touchTarget,
      height: tokens.sizes.touchTarget,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: tokens.radii.pill,
    },
    content: { gap: tokens.spacing.md, padding: tokens.spacing.lg, paddingBottom: tokens.spacing.xl },
    section: {
      color: tokens.colors.muted,
      fontSize: tokens.typography.captionSmall.fontSize,
      fontWeight: "600",
      marginTop: tokens.spacing.sm,
    },
    option: {
      minHeight: 72,
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.md,
      padding: tokens.spacing.md,
      borderRadius: tokens.radii.card,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
    },
    iconBadge: {
      width: ICON_BADGE_SIZE,
      height: ICON_BADGE_SIZE,
      borderRadius: ICON_BADGE_SIZE / 2,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: "#F4F5F6",
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },
    iconBadgeSelected: {
      borderColor: "#111827",
      backgroundColor: "#F4F5F6",
    },
    optionCopy: { flex: 1, gap: 2, minWidth: 0 },
    optionTitle: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
    optionDescription: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize },
    checkboxWrap: {
      width: CHECKBOX_SIZE,
      height: CHECKBOX_SIZE,
      borderRadius: CHECKBOX_SIZE / 2,
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
      marginLeft: 12,
    },
    checkboxSelected: {
      backgroundColor: "#111827",
      borderColor: "#111827",
    },
    passengerFields: { gap: tokens.spacing.sm, marginTop: -tokens.spacing.xs },
    field: { gap: tokens.spacing.xs },
    fieldLabel: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
    input: {
      minHeight: tokens.sizes.inputHeight,
      paddingHorizontal: tokens.spacing.md,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      borderRadius: tokens.radii.input,
      backgroundColor: tokens.colors.surfaceMuted,
      fontSize: tokens.typography.caption.fontSize,
    },
    multiline: { minHeight: 80, paddingTop: 12, textAlignVertical: "top" },
    promoRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.sm,
      marginTop: tokens.spacing.xs,
    },
    promoInput: {
      flex: 1,
      minHeight: tokens.sizes.inputHeight,
      paddingHorizontal: tokens.spacing.md,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      borderRadius: tokens.radii.input,
      backgroundColor: tokens.colors.surfaceMuted,
      fontSize: tokens.typography.caption.fontSize,
    },
    promoApplyBtn: {
      minHeight: 44,
      paddingHorizontal: tokens.spacing.md,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: tokens.radii.button,
    },
    promoApplyText: { color: CONFIRM_TEXT, fontWeight: "600" },
    promoAppliedRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.sm,
      marginTop: tokens.spacing.sm,
    },
    promoAppliedText: {
      color: tokens.colors.text,
      fontSize: tokens.typography.caption.fontSize,
    },
    promoClearBtn: { padding: 4 },
    done: {
      minHeight: 56,
      alignItems: "center",
      justifyContent: "center",
      marginHorizontal: tokens.spacing.lg,
      marginBottom: tokens.spacing.sm,
      borderRadius: tokens.radii.button,
    },
    doneText: { color: CONFIRM_TEXT, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  });
}
