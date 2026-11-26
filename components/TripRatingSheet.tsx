import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  AppText as Text,
  Chip,
  PrimaryButton,
  RatingStars,
  SecondaryButton,
  TextField,
} from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import { useLockedPress } from "@/components/useLockedPress";
import type { DesignTokens } from "@/constants/tokens";
import { useLanguage } from "@/services/language";
import { submitRideReview } from "@/services/vonixApi";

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
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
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
            <Ionicons name="checkmark" size={24} color={tokens.colors.onPrimary} />
          </View>
          <Text variant="sectionTitle" weight="semibold">
            {t("rating.title")}
          </Text>
        </View>

        <View style={styles.ratingRow}>
          <RatingStars
            rating={rating}
            accessibilityLabel={t("rating.stars")}
            onChange={setRating}
            size={34}
          />
        </View>

        <Text variant="label" weight="semibold">
          {t("rating.tipTitle")}
        </Text>
        <View style={styles.tipRow}>
          {(["none", "100", "200", "custom"] as const).map((choice) => (
            <TipButton
              key={choice}
              label={
                choice === "none"
                  ? t("rating.noTip")
                  : choice === "custom"
                    ? t("rating.customTip")
                    : `${choice} ֏`
              }
              selected={choice === tipChoice}
              onPress={() => setTipChoice(choice)}
            />
          ))}
        </View>

        {tipChoice === "custom" ? (
          <TextField
            accessibilityLabel={t("rating.customTip")}
            keyboardType="number-pad"
            onChangeText={(value) => setCustomTip(value.replace(/\D/g, ""))}
            placeholder={t("rating.customTipHint")}
            value={customTip}
          />
        ) : null}

        <Text variant="label" weight="semibold">
          {t("rating.tagsTitle")}
        </Text>
        <View style={styles.tagRow}>
          {QUICK_TAGS.map((key) => (
            <Chip
              key={key}
              label={t(key)}
              selected={selectedTags.includes(key)}
              onPress={() => toggleTag(key)}
            />
          ))}
        </View>

        <TextField
          accessibilityLabel={t("rating.comment")}
          maxLength={800}
          multiline
          onChangeText={setComment}
          placeholder={t("rating.comment")}
          style={styles.comment}
          value={comment}
        />

        {error ? (
          <Text accessibilityRole="alert" variant="caption" tone="danger">
            {error}
          </Text>
        ) : null}

        <View style={styles.actions}>
          <SecondaryButton
            label={t("rating.later")}
            onPress={onDismiss}
            style={styles.later}
            disabled={busy}
          />
          <PrimaryButton
            label={t("rating.submit")}
            onPress={submit}
            loading={busy}
            disabled={!requestId}
            style={styles.submit}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function TipButton({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { run, busy } = useLockedPress(onPress, 150);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, busy }}
      disabled={busy}
      onPress={() => void run()}
      style={({ pressed }) => [
        styles.tipChoice,
        selected && styles.tipChoiceSelected,
        pressed && styles.pressed,
      ]}
    >
      <Text
        variant="label"
        weight="medium"
        tone={selected ? "primary" : "default"}
        tabular
      >
        {label}
      </Text>
    </Pressable>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      gap: tokens.spacing.md,
      padding: tokens.spacing.screen,
      backgroundColor: tokens.colors.background,
    },
    header: {
      alignItems: "center",
      gap: tokens.spacing.xs,
      paddingTop: tokens.spacing.md,
    },
    heroIcon: {
      width: 52,
      height: 52,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.success,
    },
    ratingRow: {
      alignItems: "center",
      paddingVertical: tokens.spacing.xs,
    },
    tipRow: {
      flexDirection: "row",
      gap: tokens.spacing.xs,
    },
    tipChoice: {
      flex: 1,
      minHeight: tokens.sizes.touchTarget,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: tokens.colors.border,
      borderRadius: tokens.radii.button,
      backgroundColor: tokens.colors.surface,
    },
    tipChoiceSelected: {
      borderColor: tokens.colors.primary,
      backgroundColor: tokens.colors.primarySoft,
    },
    tagRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: tokens.spacing.xs,
    },
    comment: {
      minHeight: 84,
      paddingTop: tokens.spacing.sm,
      textAlignVertical: "top",
    },
    actions: {
      flexDirection: "row",
      gap: tokens.spacing.sm,
      marginTop: "auto",
    },
    later: {
      flex: 1,
    },
    submit: {
      flex: 1.4,
    },
    pressed: {
      opacity: 0.76,
    },
  });
