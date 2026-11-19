import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { MetallicFrame } from "@/components/MetallicFrame";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Theme } from "@/constants/Theme";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";

const dateKey = (date: Date) =>
  `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

function makeTimeOptions(date: Date, now: Date): string[] {
  const minimum = new Date(now.getTime() + 60 * 60 * 1000);
  minimum.setMinutes(Math.ceil(minimum.getMinutes() / 30) * 30, 0, 0);
  return Array.from({ length: 33 }, (_, index) => {
    const hour = 7 + Math.floor(index / 2);
    const minute = (index % 2) * 30;
    return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  }).filter((time) => {
    const [hour, minute] = time.split(":").map(Number);
    const candidate = new Date(date);
    candidate.setHours(hour, minute, 0, 0);
    return candidate.getTime() >= minimum.getTime();
  });
}

export default function ReserveScreen() {
  const router = useRouter();
  const { t, language } = useLanguage();
  const now = useMemo(() => new Date(), []);
  const dates = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) => {
        const day = new Date(now);
        day.setDate(now.getDate() + index);
        day.setHours(0, 0, 0, 0);
        return day;
      }),
    [now],
  );
  const [selectedDate, setSelectedDate] = useState(dates[0]);
  const timeOptions = useMemo(
    () => makeTimeOptions(selectedDate, now),
    [now, selectedDate],
  );
  const [selectedTime, setSelectedTime] = useState(timeOptions[0] ?? "");

  const selectDate = (date: Date) => {
    selectionHaptic();
    setSelectedDate(date);
    const nextTimes = makeTimeOptions(date, now);
    setSelectedTime(nextTimes[0] ?? "");
  };

  const continueToRide = () => {
    if (!selectedTime) return;
    const [hour, minute] = selectedTime.split(":").map(Number);
    const scheduled = new Date(selectedDate);
    scheduled.setHours(hour, minute, 0, 0);
    if (scheduled.getTime() <= Date.now()) return;
    selectionHaptic();
    router.replace({
      pathname: "/ride-selection",
      params: {
        target: "destination",
        scheduledAt: scheduled.toISOString(),
      },
    });
  };

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <StatusBar style="auto" />
      <ScreenHeader title={t("reserve.title")} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t("reserve.chooseDate")}</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.dateRow}
          >
            {dates.map((date) => {
              const active = dateKey(date) === dateKey(selectedDate);
              return (
                <TouchableOpacity
                  key={date.toISOString()}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => selectDate(date)}
                  style={[styles.dateOption, active && styles.optionActive]}
                >
                  <Text style={[styles.dateWeekday, active && styles.activeText]}>
                    {new Intl.DateTimeFormat(language, { weekday: "short" }).format(date)}
                  </Text>
                  <Text style={[styles.dateNumber, active && styles.activeText]}>
                    {date.getDate()}
                  </Text>
                  <Text style={[styles.dateMonth, active && styles.activeText]}>
                    {new Intl.DateTimeFormat(language, { month: "short" }).format(date)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t("reserve.chooseTime")}</Text>
          <View style={styles.timeGrid}>
            {timeOptions.map((time) => {
              const active = time === selectedTime;
              return (
                <TouchableOpacity
                  key={time}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    selectionHaptic();
                    setSelectedTime(time);
                  }}
                  style={[styles.timeOption, active && styles.optionActive]}
                >
                  <Text style={[styles.timeText, active && styles.activeText]}>
                    {time}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {!timeOptions.length ? (
            <Text style={styles.note}>{t("reserve.noTimes")}</Text>
          ) : null}
        </View>

        <View style={styles.notice}>
          <Ionicons name="information-circle-outline" size={18} color={Theme.colors.amber} />
          <Text style={styles.note}>{t("reserve.serverNotice")}</Text>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          disabled={!selectedTime}
          onPress={continueToRide}
          style={[styles.confirm, !selectedTime && styles.disabled]}
        >
          <MetallicFrame radius={28} />
          <Text style={styles.confirmText}>{t("reserve.continue")}</Text>
          <Ionicons name="arrow-forward" size={18} color={Theme.colors.text} />
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  content: { gap: 22, padding: 18, paddingBottom: 32 },
  section: { gap: 12 },
  sectionTitle: { color: Theme.colors.text, fontSize: 17, fontWeight: "800" },
  dateRow: { gap: 9, paddingVertical: 3 },
  dateOption: {
    width: 67,
    minHeight: 92,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
  },
  dateWeekday: { color: Theme.colors.muted, fontSize: 11, fontWeight: "700" },
  dateNumber: { color: Theme.colors.text, fontSize: 23, fontWeight: "800" },
  dateMonth: { color: Theme.colors.muted, fontSize: 10 },
  optionActive: { backgroundColor: Theme.colors.blueSoft, borderColor: Theme.colors.blue },
  activeText: { color: Theme.colors.text },
  timeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  timeOption: {
    width: "22%",
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
  },
  timeText: { color: Theme.colors.text, fontSize: 12, fontWeight: "700" },
  notice: { flexDirection: "row", alignItems: "flex-start", gap: 9, padding: 13, borderRadius: 18, backgroundColor: Theme.colors.white, borderWidth: 1, borderColor: Theme.colors.border },
  note: { flex: 1, color: Theme.colors.muted, fontSize: 11, lineHeight: 16 },
  confirm: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 17,
    borderRadius: 28,
    borderWidth: 0,
    borderColor: "transparent",
    backgroundColor: Theme.colors.blue,
    overflow: "hidden",
  },
  confirmText: { color: Theme.colors.text, fontSize: 14, fontWeight: "800" },
  disabled: { opacity: 0.45 },
});
