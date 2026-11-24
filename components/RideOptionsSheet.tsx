import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Theme, type ThemePalette } from "@/constants/Theme";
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
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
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
    <TouchableOpacity
      key={title}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={styles.option}
    >
      <View style={styles.optionIcon}>
        <Ionicons name={icon} size={20} color={colors.blue} />
      </View>
      <View style={styles.optionCopy}>
        <Text style={styles.optionTitle}>{title}</Text>
        <Text style={styles.optionDescription}>{description}</Text>
      </View>
      <Ionicons
        name={selected ? "checkmark-circle" : "ellipse-outline"}
        size={21}
        color={selected ? colors.blue : colors.muted}
      />
    </TouchableOpacity>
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
              <Ionicons name="close" size={21} color={colors.text} />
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
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                  value={value.passengerName}
                />
                <PhoneNumberInput
                  accessibilityLabel={t("rideOptions.passengerPhone")}
                  onChangeText={(passengerPhone) =>
                    onChange({ ...value, passengerPhone })
                  }
                  placeholder="+374 XXXXXXXXX"
                  placeholderTextColor={colors.muted}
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
                placeholderTextColor={colors.muted}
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

const createStyles = (colors: ThemePalette) => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
    borderTopWidth: 1,
    borderColor: "rgba(59,130,246,0.28)",
  },
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Theme.spacing.screen,
    paddingVertical: Theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  title: { color: colors.text, fontSize: Theme.typography.heading.fontSize, lineHeight: Theme.typography.heading.lineHeight, fontWeight: "700" },
  close: {
    width: Theme.touchTarget,
    height: Theme.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.pill,
    backgroundColor: colors.surface,
  },
  content: { gap: Theme.spacing.md, padding: Theme.spacing.lg, paddingBottom: Theme.spacing.xl },
  section: {
    color: colors.muted,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
    letterSpacing: 0.4,
    marginTop: Theme.spacing.sm,
    textTransform: "uppercase",
  },
  option: {
    minHeight: 80,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.md,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  optionIcon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.inner,
    backgroundColor: colors.blueSoft,
  },
  optionCopy: { flex: 1, gap: Theme.spacing.xxs },
  optionTitle: { color: colors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  optionDescription: { color: colors.muted, fontSize: Theme.typography.bodySmall.fontSize },
  passengerFields: { gap: Theme.spacing.sm, marginTop: -Theme.spacing.xxs },
  field: { gap: Theme.spacing.xs },
  fieldLabel: { color: colors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  input: {
    minHeight: 52,
    paddingHorizontal: Theme.spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: Theme.radii.button,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: Theme.typography.bodySmall.fontSize,
  },
  multiline: { minHeight: 80, paddingTop: 12, textAlignVertical: "top" },
  done: {
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    marginHorizontal: Theme.spacing.lg,
    marginBottom: Theme.spacing.sm,
    borderRadius: Theme.radii.button,
    backgroundColor: colors.blue,
  },
  doneText: { color: Theme.brand.white, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
});
