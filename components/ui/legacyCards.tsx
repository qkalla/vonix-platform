import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, type ReactNode } from "react";
import {
  Image,
  Pressable,
  StyleSheet,
  View,
  type ImageSourcePropType,
} from "react-native";
import { type DesignTokens } from "@/constants/tokens";
import { useTokens } from "@/components/ui/useTokens";
import { useLockedPress } from "@/components/useLockedPress";
import { IconButton, TextButton } from "@/components/ui/buttons";
import { formatCurrencyAMD } from "@/components/ui/format";
import { AppText, Card, StatusPill } from "@/components/ui/primitives";

export function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createLegacyStyles(tokens), [tokens]);
  return (
    <Card style={styles.statCard}>
      <AppText variant="caption" tone="muted">
        {label}
      </AppText>
      <AppText variant="sectionTitle" weight="semibold" tabular>
        {value}
      </AppText>
      {hint ? (
        <AppText variant="captionSmall" tone="success">
          {hint}
        </AppText>
      ) : null}
    </Card>
  );
}

export function EarningsCard({
  label,
  amount,
  period,
}: {
  label: string;
  amount: number;
  currency?: string;
  period?: string;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createLegacyStyles(tokens), [tokens]);
  return (
    <Card style={styles.earningsCard}>
      <AppText variant="label" style={{ color: tokens.colors.onPrimaryMuted }}>
        {label}
      </AppText>
      <AppText variant="screenTitle" weight="semibold" tone="onPrimary" tabular>
        {formatCurrencyAMD(amount)}
      </AppText>
      {period ? (
        <AppText variant="captionSmall" style={{ color: tokens.colors.onPrimaryMuted }}>
          {period}
        </AppText>
      ) : null}
    </Card>
  );
}

export function RequestCard({
  title,
  subtitle,
  amount,
  status,
  children,
}: {
  title: string;
  subtitle?: string;
  amount?: string;
  status?: ReactNode;
  children?: ReactNode;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createLegacyStyles(tokens), [tokens]);
  return (
    <Card style={styles.operationCard}>
      <View style={styles.operationHeader}>
        <View style={styles.rowCopy}>
          <AppText variant="cardTitleCompact" weight="semibold">
            {title}
          </AppText>
          {subtitle ? (
            <AppText variant="caption" tone="muted">
              {subtitle}
            </AppText>
          ) : null}
        </View>
        {amount ? (
          <AppText variant="cardTitle" weight="semibold" tabular>
            {amount}
          </AppText>
        ) : (
          status
        )}
      </View>
      {children}
    </Card>
  );
}

export function OrderCard(props: React.ComponentProps<typeof RequestCard>) {
  return <RequestCard {...props} />;
}

export function RestaurantCard({
  name,
  description,
  rating,
  source,
  onPress,
}: {
  name: string;
  description?: string;
  rating?: string;
  source?: ImageSourcePropType;
  onPress?: () => void | Promise<void>;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createLegacyStyles(tokens), [tokens]);
  const { run, busy } = useLockedPress(onPress ?? (() => undefined));

  const content = (
    <>
      {source ? (
        <Image source={source} resizeMode="cover" style={styles.restaurantImage} />
      ) : null}
      <View style={styles.restaurantCopy}>
        <AppText variant="cardTitleCompact" weight="semibold" numberOfLines={1}>
          {name}
        </AppText>
        {description ? (
          <AppText variant="caption" tone="muted" numberOfLines={2}>
            {description}
          </AppText>
        ) : null}
        {rating ? (
          <View style={styles.ratingRow}>
            <Ionicons name="star" size={14} color={tokens.colors.warning} />
            <AppText variant="captionSmall" weight="medium" tone="muted" tabular>
              {rating}
            </AppText>
          </View>
        ) : null}
      </View>
    </>
  );

  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ busy }}
      disabled={busy}
      onPress={() => void run()}
      style={({ pressed }) => [
        styles.restaurantCard,
        pressed && styles.pressed,
      ]}
    >
      {content}
    </Pressable>
  ) : (
    <View style={styles.restaurantCard}>{content}</View>
  );
}

export function ProductRow({
  name,
  description,
  price,
  actionLabel,
  onAction,
}: {
  name: string;
  description?: string;
  price: string;
  actionLabel: string;
  onAction: () => void | Promise<void>;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createLegacyStyles(tokens), [tokens]);
  return (
    <View style={styles.productRow}>
      <View style={styles.rowCopy}>
        <AppText variant="cardTitleCompact" weight="semibold">
          {name}
        </AppText>
        {description ? (
          <AppText variant="caption" tone="muted" numberOfLines={2}>
            {description}
          </AppText>
        ) : null}
        <AppText variant="label" weight="semibold" tabular>
          {price}
        </AppText>
      </View>
      <IconButton
        accessibilityLabel={actionLabel}
        icon="add"
        tone="muted"
        onPress={onAction}
      />
    </View>
  );
}

export function DocumentUploadCard({
  title,
  detail,
  status,
  reason,
  actionLabel,
  onPress,
}: {
  title: string;
  detail?: string;
  status: "empty" | "uploaded" | "review" | "rejected" | "approved";
  reason?: string;
  actionLabel: string;
  onPress: () => void | Promise<void>;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createLegacyStyles(tokens), [tokens]);
  const tone =
    status === "approved"
      ? "success"
      : status === "rejected"
        ? "danger"
        : status === "review"
          ? "warning"
          : status === "uploaded"
            ? "primary"
            : "neutral";
  const statusLabel =
    status === "review"
      ? "Under review"
      : status.charAt(0).toUpperCase() + status.slice(1);

  return (
    <Card style={styles.documentCard}>
      <Ionicons
        name={
          status === "approved"
            ? "checkmark-circle"
            : status === "rejected"
              ? "alert-circle"
              : "document-text-outline"
        }
        size={24}
        color={
          tone === "danger"
            ? tokens.colors.danger
            : tone === "success"
              ? tokens.colors.success
              : tokens.colors.textMuted
        }
      />
      <View style={styles.rowCopy}>
        <AppText variant="cardTitleCompact" weight="semibold">
          {title}
        </AppText>
        {detail ? (
          <AppText variant="caption" tone="muted">
            {detail}
          </AppText>
        ) : null}
        {reason ? (
          <AppText variant="caption" tone="danger">
            {reason}
          </AppText>
        ) : null}
        <StatusPill label={statusLabel} tone={tone} />
      </View>
      <TextButton size="sm" label={actionLabel} onPress={onPress} />
    </Card>
  );
}

const createLegacyStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    statCard: {
      flex: 1,
      minWidth: 120,
      gap: tokens.spacing.xs,
    },
    earningsCard: {
      gap: tokens.spacing.xs,
      padding: tokens.spacing.lg,
      borderColor: tokens.colors.primary,
      backgroundColor: tokens.colors.primary,
    },
    operationCard: {
      gap: tokens.spacing.md,
    },
    operationHeader: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: tokens.spacing.md,
    },
    rowCopy: {
      flex: 1,
      gap: 2,
    },
    restaurantCard: {
      minHeight: 88,
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.md,
      padding: tokens.spacing.sm,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      borderRadius: tokens.radii.card,
      backgroundColor: tokens.colors.surface,
    },
    restaurantImage: {
      width: 72,
      height: 72,
      borderRadius: tokens.radii.photo,
    },
    restaurantCopy: {
      flex: 1,
      gap: tokens.spacing.xxs,
    },
    ratingRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
    },
    productRow: {
      minHeight: 84,
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.md,
      paddingVertical: tokens.spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: tokens.colors.divider,
    },
    documentCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.md,
    },
    pressed: {
      opacity: 0.76,
    },
  });
