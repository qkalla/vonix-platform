import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { MetallicFrame } from "@/components/MetallicFrame";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens } from "@/components/ui/useTokens";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";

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
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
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
          <Ionicons name="information-circle-outline" size={18} color={tokens.colors.blue} />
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
          <Ionicons name="arrow-forward" size={18} color={tokens.colors.text} />
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: {
    gap: tokens.spacing.lg,
    padding: tokens.spacing.screen,
    paddingBottom: tokens.spacing.xl,
  },
  section: { gap: tokens.spacing.md },
  sectionTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.cardTitle.fontSize,
    fontWeight: "600",
  },
  dateRow: { gap: tokens.spacing.sm, paddingVertical: tokens.spacing.xxs },
  dateOption: {
    width: 72,
    minHeight: 100,
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.xxs,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  dateWeekday: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  dateNumber: {
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  dateMonth: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
  },
  optionActive: { backgroundColor: tokens.colors.blueSoft, borderColor: tokens.colors.blue },
  activeText: { color: tokens.colors.text },
  timeGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: tokens.spacing.xs,
  },
  timeOption: {
    width: "22%",
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  timeText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  notice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.white,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  note: {
    flex: 1,
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.label.lineHeight,
  },
  confirm: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    borderWidth: 0,
    borderColor: "transparent",
    backgroundColor: tokens.colors.blue,
    overflow: "hidden",
  },
  confirmText: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "600",
  },
  disabled: { opacity: 0.45 },
});
