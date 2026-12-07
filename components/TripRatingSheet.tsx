import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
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
import {
  flushPendingRideReviews,
  queueRideReview,
} from "@/services/pendingRideReviews";
import type { CompletedTripSummary } from "@/type";

const POSITIVE_TAGS = [
  "rating.tagSmooth",
  "rating.tagClean",
  "rating.tagOnTime",
  "rating.tagPolite",
] as const;

const NEGATIVE_TAGS = [
  "rating.tagLatePickup",
  "rating.tagRouteIssue",
  "rating.tagVehicleCondition",
] as const;

const TIP_PILLS = [0, 500, 1000, 2000] as const;

function formatAmd(value: number): string {
  return `${new Intl.NumberFormat("hy-AM", {
    maximumFractionDigits: 0,
  }).format(value)} ֏`;
}

export function TripRatingSheet({
  requestId,
  visible,
  initialRating,
  summary = null,
  onDismiss,
}: {
  requestId: string | null;
  visible: boolean;
  initialRating?: number;
  summary?: CompletedTripSummary | null;
  onDismiss: () => void;
}) {
  const { t } = useLanguage();
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const [rating, setRating] = useState(
    typeof initialRating === "number" &&
      Number.isInteger(initialRating) &&
      initialRating >= 1 &&
      initialRating <= 5
      ? initialRating
      : 0,
  );
  const [tipAmd, setTipAmd] = useState<number>(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fareAmd = summary?.fareAmd ?? null;
  const totalAmd = fareAmd === null ? null : fareAmd + tipAmd;
  const tagKeys =
    rating === 0 ? [] : rating >= 4 ? POSITIVE_TAGS : NEGATIVE_TAGS;

  useEffect(() => {
    void flushPendingRideReviews().catch((cause: unknown) => {
      console.error("Could not flush pending ride reviews.", cause);
    });
  }, []);

  const submit = async () => {
    if (!requestId || rating < 1 || rating > 5) return;
    setBusy(true);
    setError(null);
    const payload = {
      requestId,
      rating,
      tipAmd,
      tags: selectedTags.map((key) => t(key)),
      ...(comment.trim() ? { comment: comment.trim() } : {}),
    };
    try {
      await submitRideReview(payload);
      onDismiss();
    } catch {
      // Never trap the rider: queue the review for a later retry and let
      // them leave the screen.
      void queueRideReview(payload).catch((cause: unknown) => {
        console.error("Could not queue the ride review for retry.", cause);
      });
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

  const distanceKm =
    summary?.distanceMeters != null
      ? (summary.distanceMeters / 1000).toFixed(1)
      : null;
  const durationMin =
    summary?.durationSeconds != null
      ? Math.max(1, Math.round(summary.durationSeconds / 60))
      : null;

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
          {summary ? (
            <Text variant="caption" tone="muted" style={styles.summaryRoute}>
              {summary.origin.description} → {summary.destination.description}
            </Text>
          ) : null}
        </View>

        {summary ? (
          <View style={styles.summaryCard}>
            {summary.driver ? (
              <View style={styles.driverRow}>
                <View style={styles.driverAvatar}>
                  <Text style={styles.driverInitials}>
                    {summary.driver.name
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((part) => part[0]?.toUpperCase())
                      .join("") || "V"}
                  </Text>
                </View>
                <View style={styles.driverCopy}>
                  <Text variant="label" weight="semibold" numberOfLines={1}>
                    {summary.driver.name}
                  </Text>
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {[summary.driver.vehicle, summary.driver.vehicleRegistration]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </View>
              </View>
            ) : null}
            <View style={styles.fareRows}>
              {fareAmd !== null ? (
                <>
                  <FareRow label={t("rating.tripFare")} value={formatAmd(fareAmd)} />
                  <FareRow label={t("rating.tip")} value={formatAmd(tipAmd)} />
                  <View style={styles.fareTotalRow}>
                    <Text variant="label" weight="semibold">
                      {t("rating.total")}
                    </Text>
                    <Text variant="label" weight="semibold" tabular>
                      {formatAmd(totalAmd ?? tipAmd)}
                    </Text>
                  </View>
                </>
              ) : null}
              {distanceKm || durationMin ? (
                <Text variant="caption" tone="muted">
                  {[distanceKm ? `${distanceKm} km` : null, durationMin ? `${durationMin} min` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}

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
          {TIP_PILLS.map((amount) => (
            <TipButton
              key={amount}
              label={amount === 0 ? t("rating.noTip") : formatAmd(amount)}
              selected={tipAmd === amount}
              onPress={() => setTipAmd(amount)}
            />
          ))}
        </View>

        {rating > 0 ? (
          <>
            <Text variant="label" weight="semibold">
              {rating >= 4 ? t("rating.tagsTitle") : t("rating.tagsTitleIssue")}
            </Text>
            <View style={styles.tagRow}>
              {tagKeys.map((key) => (
                <Chip
                  key={key}
                  label={t(key)}
                  selected={selectedTags.includes(key)}
                  onPress={() => toggleTag(key)}
                />
              ))}
            </View>
          </>
        ) : null}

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
            disabled={!requestId || rating === 0}
            style={styles.submit}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function FareRow({ label, value }: { label: string; value: string }) {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  return (
    <View style={styles.fareRow}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="caption" weight="medium" tabular>
        {value}
      </Text>
    </View>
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
    summaryRoute: {
      textAlign: "center",
    },
    summaryCard: {
      gap: tokens.spacing.sm,
      padding: tokens.spacing.md,
      borderRadius: tokens.radii.card,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
    },
    driverRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.sm,
    },
    driverAvatar: {
      width: 40,
      height: 40,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.primarySoft,
    },
    driverInitials: {
      color: tokens.colors.blue,
      fontSize: tokens.typography.label.fontSize,
      fontWeight: "700",
    },
    driverCopy: {
      flex: 1,
      gap: 2,
    },
    fareRows: {
      gap: tokens.spacing.xxs,
      borderTopWidth: 1,
      borderTopColor: tokens.colors.border,
      paddingTop: tokens.spacing.sm,
    },
    fareRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
    },
    fareTotalRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      borderTopWidth: 1,
      borderTopColor: tokens.colors.border,
      paddingTop: tokens.spacing.xs,
      marginTop: tokens.spacing.xxs,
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
