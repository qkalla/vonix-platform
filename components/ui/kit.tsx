import { Ionicons } from "@expo/vector-icons";
import React, { type ComponentProps, type ReactNode } from "react";
import {
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";
import { AppText } from "@/components/ui/primitives";
import { EmptyState, ErrorState, SectionHeader } from "@/components/ui/navigationChrome";
import { Skeleton } from "@/components/ui/primitives";
import { InlineOfflineBanner } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import { useConnectivity } from "@/services/connectivity";
import { useLanguage } from "@/services/language";
import type { DesignTokens } from "@/constants/tokens";

export function PlateBadge({ plateNumber }: { plateNumber: string }) {
  const tokens = useTokens();
  const styles = createKitStyles(tokens);
  return (
    <View style={[styles.plateBadge, { borderColor: tokens.colors.primary }]}>
      <AppText variant="captionSmall" weight="bold" style={{ color: tokens.colors.text }}>
        {plateNumber}
      </AppText>
    </View>
  );
}

/**
 * Standard screen container: safe-area aware, token background, optional
 * vertical scroll. Use for every full-screen route in the redesign passes.
 */
export function AppScreen({
  children,
  edges = ["top", "bottom"],
  scroll = false,
  contentStyle,
  style,
}: {
  children: ReactNode;
  edges?: Edge[];
  scroll?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
}) {
  const tokens = useTokens();
  const styles = createKitStyles(tokens);
  if (scroll) {
    return (
      <SafeAreaView edges={edges} style={[styles.screen, style]}>
        <ScrollView
          style={styles.screenScroll}
          contentContainerStyle={[styles.screenScrollContent, contentStyle]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      </SafeAreaView>
    );
  }
  return (
    <SafeAreaView edges={edges} style={[styles.screen, style]}>
      <View style={[styles.screenContent, contentStyle]}>{children}</View>
    </SafeAreaView>
  );
}

/** Connectivity-driven offline strip. Renders nothing while online. */
export function OfflineNotice({ style }: { style?: StyleProp<ViewStyle> }) {
  const { state, retry } = useConnectivity();
  const { t } = useLanguage();
  const tokens = useTokens();
  const styles = createKitStyles(tokens);
  return (
    <View style={[styles.offlineWrap, style]}>
      <InlineOfflineBanner
        visible={state === "offline"}
        message={t("connectivity.offline")}
        actionLabel={t("connectivity.retry")}
        onAction={retry}
      />
    </View>
  );
}

export type ScreenEmptyConfig = {
  title: string;
  description: string;
  action?: ReactNode;
  icon?: ComponentProps<typeof Ionicons>["name"];
};

export type ScreenErrorConfig = {
  title: string;
  description: string;
  onRetry: () => void | Promise<void>;
  retryLabel: string;
};

/**
 * Unified async-state switch for list/detail screens. Priority:
 * loading → error → empty → children. Pair with <OfflineNotice /> for the
 * offline state so every redesigned screen covers all five states.
 */
export function ScreenState({
  loading = false,
  loadingRows = 4,
  error,
  empty,
  children,
}: {
  loading?: boolean;
  loadingRows?: number;
  error?: ScreenErrorConfig | null;
  empty?: ScreenEmptyConfig | null;
  children: ReactNode;
}) {
  const tokens = useTokens();
  const styles = createKitStyles(tokens);
  if (loading) {
    return (
      <View style={styles.stateStack} accessibilityRole="progressbar" accessibilityLabel="Loading">
        {Array.from({ length: loadingRows }, (_, index) => (
          <View key={index} style={styles.stateSkeletonRow}>
            <Skeleton width="38%" height={14} radius={tokens.radii.small} />
            <Skeleton width="92%" height={20} radius={tokens.radii.small} />
            <Skeleton width="64%" height={14} radius={tokens.radii.small} />
          </View>
        ))}
      </View>
    );
  }
  if (error) {
    return (
      <ErrorState
        title={error.title}
        description={error.description}
        onRetry={error.onRetry}
        retryLabel={error.retryLabel}
      />
    );
  }
  if (empty) {
    return (
      <EmptyState
        title={empty.title}
        description={empty.description}
        action={empty.action}
        icon={empty.icon}
      />
    );
  }
  return <>{children}</>;
}

/**
 * Flat section block: optional crisp header + content. No card chrome —
 * per DESIGN_SPEC sections stay flat on the screen background.
 */
export function Section({
  title,
  subtitle,
  action,
  children,
  style,
  contentStyle,
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const tokens = useTokens();
  const styles = createKitStyles(tokens);
  return (
    <View style={[styles.section, style]}>
      {title ? (
        <SectionHeader title={title} subtitle={subtitle} action={action} />
      ) : null}
      <View style={[styles.sectionContent, contentStyle]}>{children}</View>
    </View>
  );
}

/** Flat label → value row for detail/summary screens. */
export function InfoRow({
  label,
  value,
  icon,
  showDivider = false,
}: {
  label: string;
  value?: string;
  icon?: ComponentProps<typeof Ionicons>["name"];
  showDivider?: boolean;
}) {
  const tokens = useTokens();
  const styles = createKitStyles(tokens);
  const content = (
    <View style={styles.infoRow}>
      <View style={styles.infoRowLeft}>
        {icon ? (
          <Ionicons name={icon} size={18} color={tokens.colors.textMuted} />
        ) : null}
        <AppText variant="bodyCompact" tone="muted" style={styles.infoRowLabel}>
          {label}
        </AppText>
      </View>
      {value ? (
        <AppText variant="bodyCompact" weight="medium" numberOfLines={2} style={styles.infoRowValue}>
          {value}
        </AppText>
      ) : null}
    </View>
  );
  if (!showDivider) return content;
  return (
    <View>
      {content}
      <View style={styles.infoRowDivider} />
    </View>
  );
}

const createKitStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: tokens.colors.background,
    },
    screenContent: {
      flex: 1,
    },
    screenScroll: {
      flex: 1,
    },
    screenScrollContent: {
      paddingHorizontal: tokens.spacing.screen,
      paddingBottom: tokens.spacing.xl,
      gap: tokens.spacing.lg,
    },
    offlineWrap: {
      paddingHorizontal: tokens.spacing.screen,
    },
    stateStack: {
      gap: tokens.spacing.md,
      paddingVertical: tokens.spacing.lg,
    },
    stateSkeletonRow: {
      gap: tokens.spacing.xs,
      paddingVertical: tokens.spacing.xs,
    },
    section: {
      gap: tokens.spacing.sm,
    },
    sectionContent: {
      gap: tokens.spacing.xs,
    },
    infoRow: {
      minHeight: tokens.sizes.listRowHeight,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: tokens.spacing.md,
      paddingVertical: tokens.spacing.xs,
    },
    infoRowLeft: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.sm,
      flexShrink: 1,
    },
    infoRowLabel: {
      flexShrink: 1,
    },
    infoRowValue: {
      flexShrink: 1,
      textAlign: "right",
    },
    infoRowDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: tokens.colors.divider,
    },
    plateBadge: {
      paddingHorizontal: tokens.spacing.sm,
      paddingVertical: tokens.spacing.xxs,
      borderWidth: 1,
      borderRadius: tokens.radii.small,
      backgroundColor: tokens.colors.white,
    },
  });
