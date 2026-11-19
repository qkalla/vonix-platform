import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Theme } from "@/constants/Theme";
import type { RideOptions } from "@/type";
import { useLanguage } from "@/services/language";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";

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
        <Ionicons name={icon} size={20} color={Theme.search.accent} />
      </View>
      <View style={styles.optionCopy}>
        <Text style={styles.optionTitle}>{title}</Text>
        <Text style={styles.optionDescription}>{description}</Text>
      </View>
      <Ionicons
        name={selected ? "checkmark-circle" : "ellipse-outline"}
        size={21}
        color={selected ? Theme.search.accent : Theme.search.muted}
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
              <Ionicons name="close" size={21} color={Theme.search.text} />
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
                  placeholderTextColor={Theme.search.muted}
                  style={styles.input}
                  value={value.passengerName}
                />
                <PhoneNumberInput
                  accessibilityLabel={t("rideOptions.passengerPhone")}
                  onChangeText={(passengerPhone) =>
                    onChange({ ...value, passengerPhone })
                  }
                  placeholder="+374 XXXXXXXXX"
                  placeholderTextColor={Theme.search.muted}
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
                placeholderTextColor={Theme.search.muted}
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

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Theme.search.background,
    borderTopWidth: 1,
    borderColor: "rgba(59,130,246,0.28)",
  },
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 15,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: Theme.search.border,
  },
  title: { color: Theme.search.text, fontSize: 21, fontWeight: "900" },
  close: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 19,
    backgroundColor: Theme.search.surface,
  },
  content: { gap: 10, padding: 18, paddingBottom: 28 },
  section: {
    color: Theme.search.muted,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 1,
    marginTop: 8,
    textTransform: "uppercase",
  },
  option: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: Theme.search.border,
    backgroundColor: Theme.search.surface,
  },
  optionIcon: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: Theme.search.accentSoft,
  },
  optionCopy: { flex: 1, gap: 3 },
  optionTitle: { color: Theme.search.text, fontSize: 13, fontWeight: "800" },
  optionDescription: { color: Theme.search.muted, fontSize: 11 },
  passengerFields: { gap: 8, marginTop: -2 },
  field: { gap: 7 },
  fieldLabel: { color: Theme.search.text, fontSize: 12, fontWeight: "800" },
  input: {
    minHeight: 48,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: Theme.search.border,
    borderRadius: 14,
    backgroundColor: Theme.search.surface,
    color: Theme.search.text,
    fontSize: 13,
  },
  multiline: { minHeight: 80, paddingTop: 12, textAlignVertical: "top" },
  done: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    marginHorizontal: 18,
    marginBottom: 10,
    borderRadius: 17,
    backgroundColor: Theme.search.accent,
  },
  doneText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" },
});
