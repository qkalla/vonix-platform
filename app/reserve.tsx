import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useMemo, useState } from "react";
import { ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useTokens } from "@/components/ui/useTokens";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { api } from "@/services/api";
import { ActivityIndicator } from "react-native";

const RESERVE_MIN_LEAD_MINUTES = 30;
const RESERVE_MAX_ADVANCE_DAYS = 90;
const RESERVE_SLOT_INTERVAL_MINUTES = 15;
const CONFIRM_BG = "#111827";
const CONFIRM_TEXT = "#FFFFFF";

const dateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

function isSameDay(a: Date, b: Date): boolean {
  return dateKey(a) === dateKey(b);
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function makeTimeOptions(date: Date, now: Date): string[] {
  const minLead = new Date(now.getTime() + RESERVE_MIN_LEAD_MINUTES * 60 * 1000);
  const times: string[] = [];
  const totalMinutes = 24 * 60;
  for (let m = 0; m < totalMinutes; m += RESERVE_SLOT_INTERVAL_MINUTES) {
    const candidate = new Date(date);
    candidate.setHours(Math.floor(m / 60), m % 60, 0, 0);
    const sameDay = isSameDay(candidate, now);
    if (sameDay && candidate.getTime() < minLead.getTime()) continue;
    times.push(
      `${String(candidate.getHours()).padStart(2, "0")}:${String(candidate.getMinutes()).padStart(2, "0")}`,
    );
  }
  return times;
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
      Array.from({ length: RESERVE_MAX_ADVANCE_DAYS + 1 }, (_, index) => {
        const day = new Date(now);
        day.setDate(now.getDate() + index);
        return startOfDay(day);
      }),
    [now],
  );
  const [selectedDate, setSelectedDate] = useState(dates[0]);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [isReserving, setIsReserving] = useState(false);
  const [reserveError, setReserveError] = useState<string | null>(null);

  const timeOptions = useMemo(
    () => makeTimeOptions(selectedDate, now),
    [now, selectedDate],
  );

  const selectDate = useCallback((date: Date) => {
    selectionHaptic();
    setSelectedDate(date);
    const nextTimes = makeTimeOptions(date, now);
    setSelectedTime(nextTimes.length > 0 ? nextTimes[0] : null);
    setReserveError(null);
  }, [now]);

  const selectTime = useCallback((time: string) => {
    selectionHaptic();
    setSelectedTime(time);
    setReserveError(null);
  }, []);

  const isPastSlot = useCallback((time: string): boolean => {
    const [hour, minute] = time.split(":").map(Number);
    const candidate = new Date(selectedDate);
    candidate.setHours(hour, minute, 0, 0);
    const minLead = new Date(now.getTime() + RESERVE_MIN_LEAD_MINUTES * 60 * 1000);
    return candidate.getTime() < minLead.getTime();
  }, [now, selectedDate]);

  const handleReserve = useCallback(async () => {
    if (!selectedTime) return;
    setIsReserving(true);
    setReserveError(null);
    try {
      const [hour, minute] = selectedTime.split(":").map(Number);
      const scheduled = new Date(selectedDate);
      scheduled.setHours(hour, minute, 0, 0);
      const iso = scheduled.toISOString();
      // Call backend reserve endpoint with idempotency key to prevent double-charge
      const idempotencyKey = `reserve-${iso}-${Math.random().toString(36).slice(2)}`;
      await api.post("/v1/rides/reserve", {
        scheduledPickupAt: iso,
        service: "taxi",
      }, {
        headers: { "idempotency-key": idempotencyKey },
      });
      void router.replace("/ride-selection" as never, { scheduledAt: iso } as never);
    } catch (cause: unknown) {
      const message =
        cause instanceof Error ? cause.message : t("reserve.serverNotice");
      setReserveError(message);
    } finally {
      setIsReserving(false);
    }
  }, [selectedTime, selectedDate, now, router, t]);

  const timezoneLabel = useMemo(
    () =>
      new Intl.DateTimeFormat(language, {
        timeZone: "Asia/Yerevan",
        timeZoneName: "short",
      }).format(now),
    [language, now],
  );

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.headerSection}>
          <Text variant="screenTitle" weight="bold" style={styles.headerTitle}>
            {t("reserve.title")}
          </Text>
          <Text variant="captionSmall" style={styles.headerSubtitle}>
            {timezoneLabel}
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t("reserve.chooseDate")}</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.dateRow}
          >
            {dates.map((date) => {
              const active = isSameDay(date, selectedDate);
              const isToday = indexIsToday(date, now);
              return (
                <TouchableOpacity
                  key={date.toISOString()}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => selectDate(date)}
                  style={[
                    styles.dateOption,
                    active && styles.optionActive,
                  ]}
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
                  {isToday && (
                    <View style={styles.todayDot} />
                  )}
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
              const disabled = isPastSlot(time);
              return (
                <TouchableOpacity
                  key={time}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active, disabled }}
                  disabled={disabled}
                  onPress={() => selectTime(time)}
                  style={[
                    styles.timeOption,
                    active && styles.optionActive,
                    disabled && styles.timeOptionDisabled,
                  ]}
                >
                  <Text style={[styles.timeText, active && styles.activeText]}>
                    {time}
                  </Text>
                </TouchableOpacity>
              );
            })}
            {!timeOptions.length ? (
              <Text style={styles.note}>{t("reserve.noTimes")}</Text>
            ) : null}
          </View>
        </View>

        <View style={styles.policyCard}>
          <View style={styles.policyRow}>
            <Ionicons name="shield-checkmark-outline" size={18} color="#32BB78" />
            <Text style={styles.policyText}>
              {t("reserve.policyFreeCancel")}
            </Text>
          </View>
          <View style={styles.policyRow}>
            <Ionicons name="time-outline" size={18} color="#32BB78" />
            <Text style={styles.policyText}>
              {t("reserve.policyFreeWait")}
            </Text>
          </View>
          <View style={styles.policyRow}>
            <Ionicons name="information-circle-outline" size={18} color="#6B7280" />
            <Text style={styles.policyText}>
              {t("reserve.policyConfirm")}
            </Text>
          </View>
        </View>

        {reserveError && (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle-outline" size={18} color="#B91C1C" />
            <Text style={styles.errorText}>{reserveError}</Text>
          </View>
        )}

        <TouchableOpacity
          accessibilityRole="button"
          disabled={!selectedTime || isReserving}
          onPress={handleReserve}
          style={[
            styles.confirm,
            !selectedTime && styles.confirmDisabled,
            isReserving && styles.confirmLoading,
          ]}
        >
          {isReserving ? (
            <View style={styles.confirmLoadingRow}>
              <ActivityIndicator color="#FFFFFF" size="small" />
              <Text style={styles.confirmText}>{t("booking.calculating")}</Text>
            </View>
          ) : !selectedTime ? (
            <Text style={styles.confirmText}>{t("reserve.selectTime")}</Text>
          ) : (
            <Text style={styles.confirmText}>
              {`${t("reserve.reserveStart")} →`}
            </Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

function indexIsToday(date: Date, now: Date): boolean {
  return isSameDay(date, now);
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: {
    gap: tokens.spacing.lg,
    padding: tokens.spacing.screen,
    paddingBottom: tokens.spacing.xxl,
  },
  headerSection: { gap: tokens.spacing.xs },
  headerTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.screenTitle.fontSize,
    fontWeight: "700",
    lineHeight: tokens.typography.screenTitle.lineHeight,
  },
  headerSubtitle: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.captionSmall.fontSize,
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
  optionActive: { backgroundColor: "#F4F5F6", borderColor: "#111827" },
  activeText: { color: "#111827" },
  todayDot: {
    position: "absolute",
    bottom: 8,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#32BB78",
  },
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
  timeOptionDisabled: {
    backgroundColor: tokens.colors.disabled,
    borderColor: tokens.colors.disabled,
    opacity: 0.5,
  },
  timeText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  note: {
    flex: 1,
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.label.lineHeight,
  },
  policyCard: {
    flexDirection: "column",
    gap: tokens.spacing.xs,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surfaceMuted,
  },
  policyRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: tokens.spacing.sm,
  },
  policyText: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: "#FECACA",
    backgroundColor: "#FEF2F2",
    marginTop: tokens.spacing.sm,
  },
  errorText: {
    flex: 1,
    color: "#B91C1C",
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
  },
  confirm: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.pill,
    borderWidth: 0,
    borderColor: "transparent",
    backgroundColor: CONFIRM_BG,
    overflow: "hidden",
  },
  confirmDisabled: {
    backgroundColor: tokens.colors.disabled,
    opacity: 0.5,
  },
  confirmLoading: {
    opacity: 0.85,
  },
  confirmLoadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
  },
  confirmText: {
    color: CONFIRM_TEXT,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "600",
  },
});
