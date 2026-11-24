import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from "react-native";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { submitFoodOrderFeedback } from "@/services/vonixApi";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { useLockedPress } from "@/components/useLockedPress";

type Rating = 2 | 5;

export function OrderRatingScreen({
  orderId,
  storeName,
  onSubmitted,
}: {
  orderId: string;
  storeName: string;
  onSubmitted: () => void;
}) {
  const { t } = useLanguage();
  const { themeColors, styles } = useRatingTheme();
  const [deliveryRating, setDeliveryRating] = useState<Rating | null>(null);
  const [merchantRating, setMerchantRating] = useState<Rating | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!deliveryRating || !merchantRating || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await submitFoodOrderFeedback({
        orderId,
        deliveryRating,
        merchantRating,
      });
      onSubmitted();
    } catch (cause) {
      console.error("Could not submit food delivery feedback.", cause);
      setError(t("food.ratingError"));
    } finally {
      setSubmitting(false);
    }
  };
  const submitPress = useLockedPress(submit);

  return (
    <View style={styles.screen}>
      <View style={styles.hero}>
        <View style={styles.heroIcon}>
          <Ionicons name="checkmark" size={34} color={Theme.brand.white} />
        </View>
        <Text style={styles.title}>{t("food.ratingTitle")}</Text>
      </View>

      <RatingCard
        icon="bicycle-outline"
        title={t("food.deliveryRatingQuestion")}
        negative={t("food.deliveryRatingNo")}
        positive={t("food.deliveryRatingYes")}
        rating={deliveryRating}
        onRate={setDeliveryRating}
      />
      <RatingCard
        icon="restaurant-outline"
        title={t("food.merchantRatingQuestion").replace("{store}", storeName)}
        negative={t("food.merchantRatingNo")}
        positive={t("food.merchantRatingYes")}
        rating={merchantRating}
        onRate={setMerchantRating}
      />

      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
      ) : null}
      <TouchableOpacity
        accessibilityRole="button"
        disabled={!deliveryRating || !merchantRating || submitting || submitPress.busy}
        onPress={() => void submitPress.run()}
        style={[
          styles.submit,
          (!deliveryRating || !merchantRating || submitting || submitPress.busy) && styles.disabled,
        ]}
      >
        {submitting ? (
          <ActivityIndicator color={Theme.brand.white} />
        ) : (
          <>
            <Text style={styles.submitText}>{t("food.submitRating")}</Text>
            <Ionicons name="arrow-forward" size={18} color={Theme.brand.white} />
          </>
        )}
      </TouchableOpacity>
    </View>
  );
}

function RatingCard({
  icon,
  title,
  negative,
  positive,
  rating,
  onRate,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  negative: string;
  positive: string;
  rating: Rating | null;
  onRate: (rating: Rating) => void;
}) {
  const { themeColors, styles } = useRatingTheme();
  return (
    <View style={styles.ratingCard}>
      <View style={styles.ratingHeader}>
        <View style={styles.ratingIcon}>
          <Ionicons name={icon} size={20} color={themeColors.blue} />
        </View>
        <Text style={styles.question}>{title}</Text>
      </View>
      <View style={styles.ratingChoices}>
        <TouchableOpacity
          accessibilityRole="radio"
          accessibilityState={{ checked: rating === 2 }}
          onPress={() => onRate(2)}
          style={[styles.choice, rating === 2 && styles.choiceSelected]}
        >
          <Ionicons
            name="thumbs-down-outline"
            size={21}
            color={rating === 2 ? themeColors.danger : themeColors.muted}
          />
          <Text style={[styles.choiceText, rating === 2 && styles.choiceSelectedText]}>
            {negative}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="radio"
          accessibilityState={{ checked: rating === 5 }}
          onPress={() => onRate(5)}
          style={[styles.choice, rating === 5 && styles.choicePositive]}
        >
          <Ionicons
            name="thumbs-up-outline"
            size={21}
            color={rating === 5 ? themeColors.blue : themeColors.muted}
          />
          <Text style={[styles.choiceText, rating === 5 && styles.choicePositiveText]}>
            {positive}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function useRatingTheme() {
  const { darkMode } = useAppTheme();
  const themeColors = darkMode ? Theme.palette.dark : Theme.palette.light;
  return { themeColors, styles: createStyles(themeColors) };
}

const createStyles = (themeColors: ThemePalette) => StyleSheet.create({
  screen: {
    flex: 1,
    gap: Theme.spacing.md,
    padding: Theme.spacing.lg,
    paddingTop: Theme.spacing.xl,
    backgroundColor: themeColors.background,
  },
  hero: { alignItems: "center", gap: Theme.spacing.xs, paddingBottom: Theme.spacing.xs },
  heroIcon: {
    width: 68,
    height: 68,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.card,
    backgroundColor: themeColors.blue,
  },
  title: { color: themeColors.text, fontSize: Theme.typography.heading.fontSize, lineHeight: Theme.typography.heading.lineHeight, fontWeight: "700" },
  ratingCard: {
    gap: Theme.spacing.md,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.surface,
  },
  ratingHeader: { flexDirection: "row", alignItems: "center", gap: Theme.spacing.sm },
  ratingIcon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.inner,
    backgroundColor: themeColors.blueSoft,
  },
  question: { flex: 1, color: themeColors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  ratingChoices: { flexDirection: "row", gap: Theme.spacing.sm },
  choice: {
    flex: 1,
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Theme.spacing.xs,
    paddingHorizontal: Theme.spacing.xs,
    borderRadius: Theme.radii.button,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.background,
  },
  choiceSelected: { borderColor: themeColors.danger, backgroundColor: themeColors.dangerSoft },
  choicePositive: { borderColor: themeColors.blue, backgroundColor: themeColors.blueSoft },
  choiceText: { color: themeColors.muted, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  choiceSelectedText: { color: themeColors.danger },
  choicePositiveText: { color: themeColors.blue },
  error: { color: themeColors.danger, fontSize: Theme.typography.bodySmall.fontSize, lineHeight: Theme.typography.bodySmall.lineHeight },
  submit: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Theme.spacing.sm,
    marginTop: "auto",
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.blue,
  },
  submitText: { color: Theme.brand.white, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
  disabled: { opacity: 0.45 },
});
