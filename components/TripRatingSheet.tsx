import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Theme } from "@/constants/Theme";
import { submitRideReview } from "@/services/vonixApi";
import { useLanguage } from "@/services/language";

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
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("rating.submitError"));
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
            <Ionicons name="checkmark" size={24} color="#FFFFFF" />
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
                color={star <= rating ? Theme.colors.amber : Theme.search.muted}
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
          <TextInput
            accessibilityLabel={t("rating.customTip")}
            keyboardType="number-pad"
            onChangeText={(value) => setCustomTip(value.replace(/\D/g, ""))}
            placeholder={t("rating.customTipHint")}
            placeholderTextColor={Theme.search.muted}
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
        <TextInput
          accessibilityLabel={t("rating.comment")}
          maxLength={800}
          onChangeText={setComment}
          placeholder={t("rating.comment")}
          placeholderTextColor={Theme.search.muted}
          style={[styles.input, styles.comment]}
          value={comment}
        />
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}
        <View style={styles.actions}>
          <TouchableOpacity
            accessibilityRole="button"
            disabled={busy}
            onPress={onDismiss}
            style={styles.later}
          >
            <Text style={styles.laterText}>{t("rating.later")}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityState={{ busy, disabled: busy }}
            disabled={busy}
            onPress={() => void submit()}
            style={styles.submit}
          >
            {busy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.submitText}>{t("rating.submit")}</Text>
            )}
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    gap: 14,
    padding: 20,
    backgroundColor: Theme.search.background,
    borderTopWidth: 1,
    borderColor: "rgba(59,130,246,0.28)",
  },
  header: { alignItems: "center", gap: 7, paddingTop: 10 },
  heroIcon: {
    width: 52,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 26,
    backgroundColor: "#16A34A",
  },
  title: { color: Theme.search.text, fontSize: 22, fontWeight: "900" },
  ratingRow: { flexDirection: "row", justifyContent: "center", gap: 9, paddingVertical: 4 },
  star: { padding: 3 },
  section: {
    color: Theme.search.text,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.7,
    marginTop: 2,
  },
  tipRow: { flexDirection: "row", gap: 7 },
  tipChoice: {
    flex: 1,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Theme.search.border,
    borderRadius: 13,
    backgroundColor: Theme.search.surface,
  },
  tipChoiceSelected: {
    borderColor: Theme.search.accent,
    backgroundColor: Theme.search.accentSoft,
  },
  tipText: { color: Theme.search.text, fontSize: 11, fontWeight: "800" },
  tipTextSelected: { color: Theme.search.accent },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  tag: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: Theme.search.border,
    borderRadius: 20,
    backgroundColor: Theme.search.surface,
  },
  tagSelected: { borderColor: Theme.search.accent, backgroundColor: Theme.search.accentSoft },
  tagText: { color: Theme.search.text, fontSize: 11, fontWeight: "700" },
  tagTextSelected: { color: Theme.search.accent },
  input: {
    minHeight: 45,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: Theme.search.border,
    borderRadius: 13,
    backgroundColor: Theme.search.surface,
    color: Theme.search.text,
    fontSize: 12,
  },
  comment: { minHeight: 65, paddingTop: 12, textAlignVertical: "top" },
  error: { color: Theme.search.danger, fontSize: 12 },
  actions: { flexDirection: "row", gap: 10, marginTop: "auto" },
  later: {
    minHeight: 50,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
    backgroundColor: Theme.search.surface,
  },
  laterText: { color: Theme.search.text, fontSize: 13, fontWeight: "800" },
  submit: {
    minHeight: 50,
    flex: 1.4,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
    backgroundColor: Theme.search.accent,
  },
  submitText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
});
