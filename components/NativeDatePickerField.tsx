import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import React, { useState } from "react";
import { Modal, Platform, Pressable, StyleSheet, TouchableOpacity, View } from "react-native";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { formatNativeDate } from "@/services/nativeDatePicker";
import { ModalAtmosphere } from "@/components/ModalAtmosphere";
import { useAppTheme } from "@/services/theme";

function parseNativeDate(value: string, fallback: Date): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return fallback;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
    ? date
    : fallback;
}

export function NativeDatePickerField({
  accessibilityLabel,
  cancelLabel,
  doneLabel,
  invalid = false,
  maximumDate,
  onChange,
  placeholder,
  value,
}: {
  accessibilityLabel: string;
  cancelLabel: string;
  doneLabel: string;
  invalid?: boolean;
  maximumDate: Date;
  onChange: (value: string) => void;
  placeholder: string;
  value: string;
}) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [visible, setVisible] = useState(false);
  const [draftDate, setDraftDate] = useState(maximumDate);
  const currentDate = parseNativeDate(value, maximumDate);

  const openPicker = () => {
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        value: currentDate,
        mode: "date",
        display: "default",
        minimumDate: new Date(1900, 0, 1),
        maximumDate,
        positiveButton: { label: doneLabel },
        negativeButton: { label: cancelLabel },
        onValueChange: (_event, date) => onChange(formatNativeDate(date)),
        onError: (error) => {
          console.error("Could not open the native Android date picker.", error);
        },
      });
      return;
    }
    setDraftDate(currentDate);
    setVisible(true);
  };

  const handleDateChange = (
    _event: Parameters<NonNullable<React.ComponentProps<typeof DateTimePicker>["onValueChange"]>>[0],
    date: Date,
  ) => {
    setDraftDate(date);
  };

  return (
    <>
      <TouchableOpacity
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        accessibilityHint={placeholder}
        onPress={openPicker}
        style={[
          styles.field,
          darkMode && styles.fieldDark,
          invalid && styles.fieldInvalid,
        ]}
      >
        <Text
          style={[
            styles.value,
            !value && styles.placeholder,
          ]}
        >
          {value || placeholder}
        </Text>
        <Ionicons
          name="calendar-outline"
          size={19}
          color={tokens.colors.muted}
        />
      </TouchableOpacity>
      {Platform.OS === "ios" ? (
        <Modal
          animationType="slide"
          onRequestClose={() => setVisible(false)}
          presentationStyle="overFullScreen"
          transparent
          visible={visible}
        >
          <View style={styles.modalRoot}>
            <ModalAtmosphere />
            <Pressable
              accessibilityLabel={cancelLabel}
              accessibilityRole="button"
              onPress={() => setVisible(false)}
              style={styles.scrim}
            />
            <View style={styles.sheet}>
              <View style={styles.sheetHeader}>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => setVisible(false)}
                  style={styles.sheetAction}
                >
                  <Text style={styles.cancelLabel}>{cancelLabel}</Text>
                </TouchableOpacity>
                <Text style={styles.sheetTitle}>{accessibilityLabel}</Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => {
                    onChange(formatNativeDate(draftDate));
                    setVisible(false);
                  }}
                  style={styles.sheetAction}
                >
                  <Text style={styles.doneLabel}>{doneLabel}</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.pickerBody}>
                <DateTimePicker
                  display={Platform.OS === "ios" ? "spinner" : "default"}
                  maximumDate={maximumDate}
                  minimumDate={new Date(1900, 0, 1)}
                  mode="date"
                  onValueChange={handleDateChange}
                  style={styles.picker}
                  themeVariant={darkMode ? "dark" : "light"}
                  value={draftDate}
                />
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  field: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 15,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    borderRadius: 12,
    backgroundColor: tokens.colors.surface,
  },
  fieldInvalid: {
    borderWidth: 1.5,
    borderColor: tokens.colors.danger,
  },
  fieldDark: {
    borderColor: tokens.colors.border,
    backgroundColor: "#121212",
  },
  value: {
    color: tokens.colors.text,
    fontSize: 15,
  },
  placeholder: {
    color: tokens.colors.muted,
  },
  modalRoot: {
    flex: 1,
    justifyContent: "flex-end",
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "transparent",
  },
  sheet: {
    width: "100%",
    paddingBottom: 28,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    backgroundColor: tokens.colors.surface,
    borderTopWidth: 1,
    borderColor: "rgba(59,130,246,0.28)",
    shadowColor: tokens.colors.shadow,
    shadowOffset: { width: 0, height: -5 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 12,
  },
  pickerBody: {
    minHeight: 224,
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  picker: {
    width: "100%",
    height: 216,
    flexShrink: 0,
  },
  sheetHeader: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: tokens.colors.border,
  },
  sheetAction: {
    minWidth: 64,
    minHeight: 44,
    justifyContent: "center",
  },
  sheetTitle: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
  },
  cancelLabel: {
    color: tokens.colors.muted,
    fontSize: 15,
    fontWeight: "600",
  },
  doneLabel: {
    color: tokens.colors.blue,
    fontSize: 15,
    fontWeight: "700",
    textAlign: "right",
  },
});
