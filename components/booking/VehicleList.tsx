import { Ionicons } from "@expo/vector-icons";
import React, { useCallback } from "react";
import { Pressable, StyleSheet, TouchableOpacity, View } from "react-native";
import { type DesignTokens } from "@/constants/tokens";
import { useTokens } from "@/components/ui/useTokens";
import { AppText, Divider, Skeleton } from "@/components/ui/primitives";
import { useLanguage } from "@/services/language";
import { VehicleRow } from "./VehicleRow";
import type { AvailableVehicleOption } from "@/services/vonixApi";

type VehicleListProps = {
  options: AvailableVehicleOption[];
  selectedId: string | null;
  loading: boolean;
  error: string | null;
  empty: boolean;
  onSelect: (optionId: string) => void;
  onRetry: () => void;
};

export function VehicleList({
  options,
  selectedId,
  loading,
  error,
  empty,
  onSelect,
  onRetry,
}: VehicleListProps) {
  const tokens = useTokens();
  const { t } = useLanguage();
  const styles = useMemoStyles(tokens);

  const handleRetry = useCallback(() => {
    onRetry();
  }, [onRetry]);

  if (loading) {
    return (
      <View style={styles.list}>
        {[0, 1, 2].map((i) => (
          <VehicleSkeleton key={i} />
        ))}
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.list}>
        <View style={styles.errorRow}>
          <Ionicons name="alert-circle-outline" size={20} color={tokens.colors.danger} />
          <AppText variant="bodyCompact" style={styles.errorText}>
            {error}
          </AppText>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("booking.retry")}
            onPress={handleRetry}
            style={styles.retryButton}
            hitSlop={8}
          >
            <AppText variant="captionSmall" weight="semibold" style={styles.retryText}>
              {t("booking.retry")}
            </AppText>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  if (empty || options.length === 0) {
    return (
      <View style={styles.list}>
        <View style={styles.emptyRow}>
          <Ionicons name="car-outline" size={24} color={tokens.colors.muted} />
          <AppText variant="bodyCompact" style={styles.emptyText}>
            {t("booking.noVehicles")}
          </AppText>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.list}>
      {options.map((option) => (
        <VehicleRow
          key={option.id}
          option={option}
          selected={option.id === selectedId}
          onSelect={() => void onSelect(option.id)}
        />
      ))}
    </View>
  );
}

function VehicleSkeleton() {
  const tokens = useTokens();
  const styles = useSkeletonStyles(tokens);
  return (
    <View style={styles.skeletonRow}>
      <View style={styles.artSkeleton} />
      <View style={styles.copySkeleton}>
        <Skeleton width="60%" height={16} radius={tokens.radii.inner} />
        <Skeleton width="40%" height={13} radius={tokens.radii.inner} />
        <Skeleton width="50%" height={13} radius={tokens.radii.inner} />
      </View>
      <Skeleton width="30%" height={16} radius={tokens.radii.inner} />
    </View>
  );
}

function useSkeletonStyles(tokens: ReturnType<typeof useTokens>) {
  return StyleSheet.create({
    skeletonRow: {
      flexDirection: "row",
      alignItems: "center",
      height: 72,
      paddingHorizontal: tokens.spacing.md,
      gap: tokens.spacing.md,
      backgroundColor: tokens.colors.surface,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: tokens.colors.divider,
    },
    artSkeleton: {
      width: 84,
      height: 52,
      borderRadius: tokens.radii.card,
    },
    copySkeleton: {
      flex: 1,
      gap: 4,
    },
  });
}

function useMemoStyles(tokens: ReturnType<typeof useTokens>) {
  return StyleSheet.create({
    list: {
      flex: 1,
    },
    errorRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: tokens.spacing.md,
      paddingVertical: tokens.spacing.md,
      gap: tokens.spacing.md,
    },
    errorText: {
      color: tokens.colors.danger,
      flex: 1,
    },
    retryButton: {
      paddingHorizontal: tokens.spacing.sm,
      paddingVertical: tokens.spacing.xxs,
      borderRadius: tokens.radii.pill,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    retryText: {
      color: tokens.colors.text,
    },
    emptyRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: tokens.spacing.md,
      paddingVertical: tokens.spacing.md,
      gap: tokens.spacing.md,
    },
    emptyText: {
      color: tokens.colors.textMuted,
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: tokens.colors.divider,
    },
  });
}
