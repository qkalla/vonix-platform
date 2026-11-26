import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from "react-native";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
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
  const tokens = useTokens();

  return (
    <View style={styles.screen}>
      <View style={styles.hero}>
        <View style={styles.heroIcon}>
          <Ionicons name="checkmark" size={34} color={tokens.colors.onPrimary} />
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
          <ActivityIndicator color={tokens.colors.onPrimary} />
        ) : (
          <>
            <Text style={styles.submitText}>{t("food.submitRating")}</Text>
            <Ionicons name="arrow-forward" size={18} color={tokens.colors.onPrimary} />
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
  const tokens = useTokens();
  return { themeColors: tokens.colors, styles: createStyles(tokens) };
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: {
    flex: 1,
    gap: tokens.spacing.md,
    padding: tokens.spacing.lg,
    paddingTop: tokens.spacing.xl,
    backgroundColor: tokens.colors.background,
  },
  hero: { alignItems: "center", gap: tokens.spacing.xs, paddingBottom: tokens.spacing.xs },
  heroIcon: {
    width: 68,
    height: 68,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.blue,
  },
  title: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, lineHeight: tokens.typography.sectionTitle.lineHeight, fontWeight: "700" },
  ratingCard: {
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  ratingHeader: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm },
  ratingIcon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.primarySoft,
  },
  question: { flex: 1, color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  ratingChoices: { flexDirection: "row", gap: tokens.spacing.sm },
  choice: {
    flex: 1,
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.xs,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.background,
  },
  choiceSelected: { borderColor: tokens.colors.danger, backgroundColor: tokens.colors.danger },
  choicePositive: { borderColor: tokens.colors.blue, backgroundColor: tokens.colors.primarySoft },
  choiceText: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  choiceSelectedText: { color: tokens.colors.danger },
  choicePositiveText: { color: tokens.colors.blue },
  error: { color: tokens.colors.danger, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  submit: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.sm,
    marginTop: "auto",
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  submitText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  disabled: { opacity: 0.45 },
});
