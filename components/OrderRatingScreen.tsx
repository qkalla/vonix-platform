import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Theme } from "@/constants/Theme";
import { submitFoodOrderFeedback } from "@/services/vonixApi";
import { useLanguage } from "@/services/language";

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

  return (
    <View style={styles.screen}>
      <View style={styles.hero}>
        <View style={styles.heroIcon}>
          <Ionicons name="checkmark" size={34} color="#FFFFFF" />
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
        disabled={!deliveryRating || !merchantRating || submitting}
        onPress={() => void submit()}
        style={[
          styles.submit,
          (!deliveryRating || !merchantRating || submitting) && styles.disabled,
        ]}
      >
        {submitting ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <>
            <Text style={styles.submitText}>{t("food.submitRating")}</Text>
            <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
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
  return (
    <View style={styles.ratingCard}>
      <View style={styles.ratingHeader}>
        <View style={styles.ratingIcon}>
          <Ionicons name={icon} size={20} color={Theme.colors.blue} />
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
            color={rating === 2 ? Theme.colors.danger : Theme.colors.muted}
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
            color={rating === 5 ? Theme.colors.blue : Theme.colors.muted}
          />
          <Text style={[styles.choiceText, rating === 5 && styles.choicePositiveText]}>
            {positive}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    gap: 13,
    padding: 16,
    paddingTop: 22,
    backgroundColor: Theme.colors.background,
  },
  hero: { alignItems: "center", gap: 7, paddingBottom: 4 },
  heroIcon: {
    width: 62,
    height: 62,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    backgroundColor: Theme.colors.blue,
  },
  title: { color: Theme.colors.text, fontSize: 21, fontWeight: "900" },
  ratingCard: {
    gap: 13,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.surface,
  },
  ratingHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  ratingIcon: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: Theme.colors.blueSoft,
  },
  question: { flex: 1, color: Theme.colors.text, fontSize: 13, fontWeight: "900" },
  ratingChoices: { flexDirection: "row", gap: 9 },
  choice: {
    flex: 1,
    minHeight: 53,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.background,
  },
  choiceSelected: { borderColor: Theme.colors.danger, backgroundColor: Theme.colors.dangerSoft },
  choicePositive: { borderColor: Theme.colors.blue, backgroundColor: Theme.colors.blueSoft },
  choiceText: { color: Theme.colors.muted, fontSize: 10, fontWeight: "800" },
  choiceSelectedText: { color: Theme.colors.danger },
  choicePositiveText: { color: Theme.colors.blue },
  error: { color: Theme.colors.danger, fontSize: 11, lineHeight: 16 },
  submit: {
    minHeight: 51,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: "auto",
    borderRadius: 16,
    backgroundColor: Theme.colors.blue,
  },
  submitText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
  disabled: { opacity: 0.45 },
});
