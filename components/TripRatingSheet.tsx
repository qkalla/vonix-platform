import {
  AppText as Text,
  PrimaryButton,
  SecondaryButton,
  TextField,
} from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import { Modal, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { submitRideReview } from "@/services/vonixApi";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";

const QUICK_TAGS = [
  "rating.tagFriendly",
  "rating.tagSmooth",
  "rating.tagClean",
  "rating.tagOnTime",
] as const;

export function TripRatingSheet({
  requestId,
  visible,
  initialRating,
  onDismiss,
}: {
  requestId: string | null;
  visible: boolean;
  initialRating?: number;
  onDismiss: () => void;
}) {
  const { t } = useLanguage();
  const { themeColors, styles } = useTripRatingTheme();
  const [rating, setRating] = useState(initialRating ?? 5);
  const [tipChoice, setTipChoice] = useState<"none" | "100" | "200" | "custom">("none");
  const [customTip, setCustomTip] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tipAmd = useMemo(() => {
    if (tipChoice === "100" || tipChoice === "200") return Number(tipChoice);
    if (tipChoice === "custom") return Number(customTip) || 0;
    return 0;
  }, [customTip, tipChoice]);

  const submit = async () => {
    if (!requestId) return;
    if (
      tipChoice === "custom" &&
      (!/^\d+$/.test(customTip) ||
        !Number.isSafeInteger(tipAmd) ||
        tipAmd < 1 ||
        tipAmd > 1_000_000)
    ) {
      setError(t("rating.invalidTip"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await submitRideReview({
        requestId,
        rating,
        tipAmd,
        tags: selectedTags.map((key) => t(key)),
        ...(comment.trim() ? { comment: comment.trim() } : {}),
      });
      onDismiss();
    } catch {
      setError(t("rating.submitError"));
    } finally {
      setBusy(false);
    }
  };

  const toggleTag = (key: string) => {
    setSelectedTags((current) =>
      current.includes(key)
        ? current.filter((item) => item !== key)
        : [...current, key],
    );
  };

  return (
    <Modal
      animationType="slide"
      onRequestClose={onDismiss}
      presentationStyle="pageSheet"
      visible={visible}
    >
      <SafeAreaView edges={["top", "bottom"]} style={styles.safeArea}>
        <View style={styles.header}>
          <View style={styles.heroIcon}>
            <Ionicons name="checkmark" size={24} color={Theme.brand.white} />
          </View>
          <Text style={styles.title}>{t("rating.title")}</Text>
        </View>

        <View style={styles.ratingRow}>
          {[1, 2, 3, 4, 5].map((star) => (
            <TouchableOpacity
              key={star}
              accessibilityLabel={`${star} ${t("rating.stars")}`}
              accessibilityRole="button"
              accessibilityState={{ selected: rating === star }}
              onPress={() => setRating(star)}
              style={styles.star}
            >
              <Ionicons
                name={star <= rating ? "star" : "star-outline"}
                size={37}
                color={star <= rating ? themeColors.blue : themeColors.muted}
              />
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.section}>{t("rating.tipTitle")}</Text>
        <View style={styles.tipRow}>
          {(["none", "100", "200", "custom"] as const).map((choice) => {
            const selected = choice === tipChoice;
            return (
              <TouchableOpacity
                key={choice}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setTipChoice(choice)}
                style={[styles.tipChoice, selected && styles.tipChoiceSelected]}
              >
                <Text
                  style={[
                    styles.tipText,
                    selected && styles.tipTextSelected,
                  ]}
                >
                  {choice === "none"
                    ? t("rating.noTip")
                    : choice === "custom"
                      ? t("rating.customTip")
                      : `${choice} ֏`}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {tipChoice === "custom" ? (
          <TextField
            accessibilityLabel={t("rating.customTip")}
            keyboardType="number-pad"
            onChangeText={(value) => setCustomTip(value.replace(/\D/g, ""))}
            placeholder={t("rating.customTipHint")}
            style={styles.input}
            value={customTip}
          />
        ) : null}

        <Text style={styles.section}>{t("rating.tagsTitle")}</Text>
        <View style={styles.tagRow}>
          {QUICK_TAGS.map((key) => {
            const selected = selectedTags.includes(key);
            return (
              <TouchableOpacity
                key={key}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => toggleTag(key)}
                style={[styles.tag, selected && styles.tagSelected]}
              >
                <Text style={[styles.tagText, selected && styles.tagTextSelected]}>
                  {t(key)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <TextField
          accessibilityLabel={t("rating.comment")}
          maxLength={800}
          onChangeText={setComment}
          placeholder={t("rating.comment")}
          style={[styles.input, styles.comment]}
          value={comment}
        />
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}
        <View style={styles.actions}>
          <SecondaryButton
            label={t("rating.later")}
            onPress={onDismiss}
            style={styles.later}
            textStyle={styles.laterText}
            disabled={busy}
          />
          <PrimaryButton
            label={t("rating.submit")}
            onPress={() => void submit()}
            loading={busy}
            disabled={!requestId}
            style={styles.submit}
            textStyle={styles.submitText}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function useTripRatingTheme() {
  const { darkMode } = useAppTheme();
  const themeColors = darkMode ? Theme.palette.dark : Theme.palette.light;
  return { themeColors, styles: createStyles(themeColors) };
}

const createStyles = (themeColors: ThemePalette) => StyleSheet.create({
  safeArea: {
    flex: 1,
    gap: Theme.spacing.md,
    padding: Theme.spacing.screen,
    backgroundColor: themeColors.background,
    borderTopWidth: 1,
    borderColor: "rgba(59,130,246,0.28)",
  },
  header: { alignItems: "center", gap: Theme.spacing.xs, paddingTop: Theme.spacing.md },
  heroIcon: {
    width: 56,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 26,
    backgroundColor: "#16A34A",
  },
  title: { color: themeColors.text, fontSize: Theme.typography.heading.fontSize, lineHeight: Theme.typography.heading.lineHeight, fontWeight: "700" },
  ratingRow: { flexDirection: "row", justifyContent: "center", gap: Theme.spacing.sm, paddingVertical: Theme.spacing.xs },
  star: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  section: {
    color: themeColors.text,
    fontSize: Theme.typography.body.fontSize,
    fontWeight: "600",
    letterSpacing: 0,
    marginTop: Theme.spacing.xxs,
  },
  tipRow: { flexDirection: "row", gap: Theme.spacing.xs },
  tipChoice: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: themeColors.border,
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.surface,
  },
  tipChoiceSelected: {
    borderColor: themeColors.blue,
    backgroundColor: themeColors.blueSoft,
  },
  tipText: { color: themeColors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "500" },
  tipTextSelected: { color: themeColors.blue },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: Theme.spacing.xs },
  tag: {
    minHeight: 44,
    paddingHorizontal: Theme.spacing.md,
    paddingVertical: Theme.spacing.xs,
    borderWidth: 1,
    borderColor: themeColors.border,
    borderRadius: Theme.radii.pill,
    backgroundColor: themeColors.surface,
  },
  tagSelected: { borderColor: themeColors.blue, backgroundColor: themeColors.blueSoft },
  tagText: { color: themeColors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "500" },
  tagTextSelected: { color: themeColors.blue },
  input: {
    minHeight: 52,
    paddingHorizontal: Theme.spacing.md,
    borderWidth: 1,
    borderColor: themeColors.border,
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.surface,
    color: themeColors.text,
    fontSize: Theme.typography.body.fontSize,
  },
  comment: { minHeight: 84, paddingTop: 12, textAlignVertical: "top" },
  error: { color: themeColors.danger, fontSize: Theme.typography.bodySmall.fontSize },
  actions: { flexDirection: "row", gap: Theme.spacing.sm, marginTop: "auto" },
  later: {
    minHeight: 56,
    flex: 1,
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.surface,
  },
  laterText: { color: themeColors.text, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
  submit: {
    minHeight: 56,
    flex: 1.4,
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.blue,
  },
  submitText: { color: Theme.brand.white, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
});
