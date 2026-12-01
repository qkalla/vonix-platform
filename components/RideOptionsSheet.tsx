import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { selectionHaptic } from "@/services/haptics";
import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import type { RideOptions } from "@/type";
import { useLanguage } from "@/services/language";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";
import { useAppTheme } from "@/services/theme";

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
}: {
  visible: boolean;
  value: RideOptions;
  onChange: (next: RideOptions) => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [showPassenger, setShowPassenger] = useState(value.bookForSomeoneElse);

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
      style={[
        styles.option,
        selected
          ? {
              borderColor: tokens.colors.primary,
              backgroundColor: tokens.colors.primarySoft,
            }
          : undefined,
      ]}
    >
      <View style={styles.optionIcon}>
        <Ionicons name={icon} size={20} color={tokens.colors.blue} />
      </View>
      <View style={styles.optionCopy}>
        <Text style={styles.optionTitle}>{title}</Text>
        <Text style={styles.optionDescription}>{description}</Text>
      </View>
      <Ionicons
        name={selected ? "checkmark-circle" : "ellipse-outline"}
        size={21}
        color={selected ? tokens.colors.blue : tokens.colors.muted}
      />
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
            <Text style={styles.title}>{t("rideOptions.title")}</Text>
<TouchableOpacity
            accessibilityLabel={t("nav.close")}
            accessibilityRole="button"
            onPress={onClose}
            style={styles.close}
          >
            <Ionicons name="close" size={21} color={tokens.colors.text} />
          </TouchableOpacity>
          </View>
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={styles.section}>{t("rideOptions.addOns")}</Text>
            {optionRow(
              t("rideOptions.childSeat"),
              t("rideOptions.childSeatDetail"),
              value.childSeat,
              () => toggle("childSeat"),
              "body-outline",
            )}
            {optionRow(
              t("rideOptions.pet"),
              t("rideOptions.petDetail"),
              value.petTransport,
              () => toggle("petTransport"),
              "paw-outline",
            )}

            <Text style={styles.section}>{t("rideOptions.requests")}</Text>
            {optionRow(
              t("rideOptions.bookForSomeone"),
              t("rideOptions.bookForSomeoneDetail"),
              value.bookForSomeoneElse,
              () => toggle("bookForSomeoneElse"),
              "people-outline",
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
                  style={styles.input}
                  value={value.passengerName}
                />
                <PhoneNumberInput
                  accessibilityLabel={t("rideOptions.passengerPhone")}
                  onChangeText={(passengerPhone) =>
                    onChange({ ...value, passengerPhone })
                  }
                  placeholder="+374 XXXXXXXXX"
                  placeholderTextColor={tokens.colors.muted}
                  style={styles.input}
                  value={value.passengerPhone ?? ""}
                />
              </View>
            ) : null}

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>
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
                style={[styles.input, styles.multiline]}
                value={value.driverInstructions}
              />
            </View>

            <Text style={styles.section}>{t("rideOptions.accessibility")}</Text>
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
            style={styles.done}
          >
            <Text style={styles.doneText}>{t("rideOptions.done")}</Text>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: tokens.colors.background,
    borderTopWidth: 1,
    borderColor: "rgba(59,130,246,0.28)",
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
    backgroundColor: tokens.colors.surface,
  },
  content: { gap: tokens.spacing.md, padding: tokens.spacing.lg, paddingBottom: tokens.spacing.xl },
  section: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    marginTop: tokens.spacing.sm,
  },
  option: {
    minHeight: 80,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  optionIcon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.blueSoft,
  },
  optionCopy: { flex: 1, gap: tokens.spacing.xs },
  optionTitle: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  optionDescription: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize },
  passengerFields: { gap: tokens.spacing.sm, marginTop: -tokens.spacing.xs },
  field: { gap: tokens.spacing.xs },
  fieldLabel: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  input: {
    minHeight: 52,
    paddingHorizontal: tokens.spacing.md,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.surface,
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
  },
  multiline: { minHeight: 80, paddingTop: 12, textAlignVertical: "top" },
  done: {
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    marginHorizontal: tokens.spacing.lg,
    marginBottom: tokens.spacing.sm,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  doneText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
});
