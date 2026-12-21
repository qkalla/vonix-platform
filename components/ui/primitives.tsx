import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import {
  Animated,
  Image,
  Pressable,
  StyleSheet,
  Text as NativeText,
  View,
  type ImageSourcePropType,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { type DesignTokens } from "@/constants/tokens";
import { useTokens } from "@/components/ui/useTokens";
import { useLockedPress } from "@/components/useLockedPress";
import { formatCurrencyAMD } from "@/components/ui/format";

export type Weight = "regular" | "medium" | "semibold" | "bold" | "extraBold";
export type TextVariant =
  | "screenTitle"
  | "sectionTitle"
  | "cardTitle"
  | "cardTitleCompact"
  | "body"
  | "bodyCompact"
  | "label"
  | "caption"
  | "captionSmall"
  | "vehicleName"
  | "vehiclePrice";

export function AppText({
  children,
  weight,
  variant,
  tabular = false,
  tone,
  style,
  ...props
}: ComponentProps<typeof NativeText> & {
  weight?: Weight;
  variant?: TextVariant;
  tabular?: boolean;
  tone?: "default" | "muted" | "subtle" | "primary" | "danger" | "success" | "warning" | "onPrimary" | "onMonochrome";
}) {
  const tokens = useTokens();
  const fontByWeight: Record<Weight, string> = {
    regular: tokens.fonts.regular,
    medium: tokens.fonts.medium,
    semibold: tokens.fonts.semibold,
    bold: tokens.fonts.bold,
    extraBold: tokens.fonts.bold,
  };
  const declaredWeight = StyleSheet.flatten(style)?.fontWeight;
  const resolvedWeight =
    weight ??
    (declaredWeight === "bold" || declaredWeight === "700"
      ? "bold"
      : declaredWeight === "800" || declaredWeight === "900"
        ? "extraBold"
        : declaredWeight === "600"
          ? "semibold"
          : declaredWeight === "500"
            ? "medium"
            : variant
              ? (tokens.typography[variant].fontWeight === "600"
                ? "semibold"
                : tokens.typography[variant].fontWeight === "500"
                  ? "medium"
                  : "regular")
              : "regular");

  const toneColor =
    tone === "muted"
      ? tokens.colors.textMuted
      : tone === "subtle"
        ? tokens.colors.textSubtle
        : tone === "primary"
          ? (tokens.darkMode ? tokens.colors.primaryLight : tokens.colors.primary)
          : tone === "danger"
            ? tokens.colors.danger
            : tone === "success"
              ? tokens.colors.success
              : tone === "warning"
                ? tokens.colors.warning
                : tone === "onPrimary"
                  ? tokens.colors.onPrimary
                  : tone === "onMonochrome"
                    ? tokens.colors.onMonochrome
                    : undefined;

  return (
    <NativeText
      {...props}
      style={[
        variant ? tokens.typography[variant] : null,
        {
          fontFamily: fontByWeight[resolvedWeight],
          writingDirection: "auto",
          color: toneColor ?? tokens.colors.text,
        },
        tabular ? tokens.tabular : null,
        style,
      ]}
    >
      {children}
    </NativeText>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const tokens = useTokens();
  return (
    <View
      style={[
        { height: StyleSheet.hairlineWidth, backgroundColor: tokens.colors.divider },
        style,
      ]}
    />
  );
}

export function Card({
  children,
  style,
  accessibilityLabel,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createPrimitiveStyles(tokens), [tokens]);
  return (
    <View accessibilityLabel={accessibilityLabel} style={[styles.card, style]}>
      {children}
    </View>
  );
}

export type StatusTone = "neutral" | "primary" | "success" | "warning" | "danger";

export function Badge({
  label,
  tone = "neutral",
  style,
}: {
  label: string;
  tone?: StatusTone;
  style?: StyleProp<ViewStyle>;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createPrimitiveStyles(tokens), [tokens]);
  const surface = {
    neutral: tokens.colors.surfaceMuted,
    primary: tokens.colors.monochromeSoft,
    success: tokens.colors.successSoft,
    warning: tokens.colors.warningSoft,
    danger: tokens.colors.dangerSoft,
  }[tone];
  const ink = {
    neutral: tokens.colors.textMuted,
    primary: tokens.colors.monochrome,
    success: tokens.colors.success,
    warning: tokens.colors.warning,
    danger: tokens.colors.danger,
  }[tone];
  return (
    <View style={[styles.badge, { backgroundColor: surface }, style]}>
      <AppText variant="captionSmall" weight="medium" style={{ color: ink }}>
        {label}
      </AppText>
    </View>
  );
}

export function StatusPill({
  label,
  tone = "neutral",
  style,
}: {
  label: string;
  tone?: StatusTone;
  style?: StyleProp<ViewStyle>;
}) {
  return <Badge label={label} tone={tone} style={style} />;
}

export function StatusBadge(props: ComponentProps<typeof StatusPill>) {
  return <StatusPill {...props} />;
}

export function Avatar({
  name,
  source,
  emoji,
  size = 48,
}: {
  name: string;
  source?: ImageSourcePropType;
  emoji?: string;
  size?: number;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createPrimitiveStyles(tokens), [tokens]);
  const [imageFailed, setImageFailed] = useState(false);
  const initials = name
    .trim()
    .split(/\s+/u)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toLocaleUpperCase();

  return (
    <View
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: tokens.colors.monochromeSoft,
        },
      ]}
    >
      {emoji ? (
        <AppText
          accessibilityLabel={name}
          style={{ fontSize: Math.round(size * 0.58) }}
        >
          {emoji}
        </AppText>
      ) : source && !imageFailed ? (
        <Image
          accessibilityLabel={name}
          onError={() => setImageFailed(true)}
          source={source}
          style={{ width: size, height: size, borderRadius: size / 2 }}
        />
      ) : (
        <AppText
          weight="semibold"
          style={{
            color: tokens.darkMode ? tokens.colors.monochromePressed : tokens.colors.monochrome,
            fontSize: Math.max(12, Math.round(size * 0.34)),
          }}
        >
          {initials || "V"}
        </AppText>
      )}
    </View>
  );
}

export function RatingStars({
  rating,
  accessibilityLabel,
  onChange,
  size = 16,
}: {
  rating: number;
  accessibilityLabel: string;
  onChange?: (nextRating: number) => void;
  size?: number;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createPrimitiveStyles(tokens), [tokens]);
  const pendingRef = useRef(rating);
  const { run: handleSelect } = useLockedPress(() => {
    onChange?.(pendingRef.current);
  }, 150);
  const bounded = Math.max(0, Math.min(5, rating));
  const spokenRating =
    bounded > 0
      ? `${accessibilityLabel}: ${bounded.toFixed(1)} out of 5`
      : accessibilityLabel;

  if (onChange) {
    return (
      <View
        accessibilityLabel={spokenRating}
        style={styles.ratingStarsInteractive}
      >
        {Array.from({ length: 5 }, (_, index) => {
          const starValue = index + 1;
          const filled = starValue <= Math.round(bounded);
          return (
            <Pressable
              key={starValue}
              accessibilityRole="button"
              accessibilityLabel={`${starValue} star`}
              accessibilityState={{ selected: filled }}
              onPress={() => {
                pendingRef.current = starValue;
                void handleSelect();
              }}
              style={styles.starTouch}
            >
              <Ionicons
                name={filled ? "star" : "star-outline"}
                size={Math.max(24, size)}
                color={filled ? tokens.colors.warning : tokens.colors.textSubtle}
              />
            </Pressable>
          );
        })}
      </View>
    );
  }

  return (
    <View
      accessibilityLabel={spokenRating}
      style={styles.ratingStars}
    >
      {Array.from({ length: 5 }, (_, index) => (
        <Ionicons
          key={index}
          name={index + 1 <= Math.round(bounded) ? "star" : "star-outline"}
          size={size}
          color={index + 1 <= Math.round(bounded) ? tokens.colors.warning : tokens.colors.textSubtle}
        />
      ))}
    </View>
  );
}

export function Skeleton({
  width = "100%",
  height = 16,
  radius,
  style,
}: {
  width?: number | `${number}%`;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const tokens = useTokens();
  const [pulse] = useState(() => new Animated.Value(0.6));

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.55,
          duration: 750,
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse]);

  return (
    <Animated.View
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={[
        {
          width,
          height,
          borderRadius: radius ?? tokens.radii.inner,
          backgroundColor: tokens.colors.surfaceMuted,
          opacity: pulse,
        },
        style,
      ]}
    />
  );
}

export function SkeletonLoader(props: ComponentProps<typeof Skeleton>) {
  return <Skeleton {...props} />;
}

/**
 * Yandex-style shimmer ("وميض"): a light sweep travelling left-to-right over
 * a muted base bar. Use inside fare/ETA slots while a server quote is
 * loading or recalculating instead of static placeholder text.
 */
export function ShimmerBar({
  width = "100%",
  height = 14,
  radius,
  style,
}: {
  width?: number | `${number}%`;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const tokens = useTokens();
  const [sweep] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const animation = Animated.loop(
      Animated.timing(sweep, {
        toValue: 1,
        duration: 1200,
        useNativeDriver: true,
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [sweep]);

  const translateX = sweep.interpolate({
    inputRange: [0, 1],
    outputRange: [-90, 270],
  });

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={[
        {
          width,
          height,
          borderRadius: radius ?? tokens.radii.inner,
          backgroundColor: tokens.darkMode
            ? tokens.colors.soft
            : tokens.colors.border,
          overflow: "hidden",
        },
        style,
      ]}
    >
      <Animated.View
        style={{
          width: "45%",
          height: "100%",
          backgroundColor: tokens.darkMode
            ? "rgba(255,255,255,0.16)"
            : "rgba(255,255,255,0.8)",
          transform: [{ translateX }],
        }}
      />
    </View>
  );
}

export function ProgressBar({
  progress,
  accessibilityLabel = "Progress",
}: {
  progress: number;
  accessibilityLabel?: string;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createPrimitiveStyles(tokens), [tokens]);
  const normalized = Math.max(0, Math.min(1, progress));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(normalized * 100) }}
      style={styles.progressTrack}
    >
      <View style={[styles.progressFill, { width: `${normalized * 100}%` }]} />
    </View>
  );
}

export type TimelineItem = {
  title: string;
  subtitle?: string;
  time?: string;
  complete?: boolean;
  current?: boolean;
};

export function Timeline({ items }: { items: readonly TimelineItem[] }) {
  const tokens = useTokens();
  const styles = useMemo(() => createPrimitiveStyles(tokens), [tokens]);
  return (
    <View style={styles.timeline}>
      {items.map((item, index) => (
        <View key={`${item.title}-${index}`} style={styles.timelineRow}>
          <View style={styles.timelineRail}>
            <View
              style={[
                styles.timelineDot,
                item.complete && styles.timelineDotComplete,
                item.current && styles.timelineDotCurrent,
              ]}
            />
            {index < items.length - 1 ? <View style={styles.timelineLine} /> : null}
          </View>
          <View style={styles.timelineCopy}>
            <View style={styles.timelineHeader}>
              <AppText
                variant="bodyCompact"
                weight={item.current ? "semibold" : "medium"}
                style={{ flex: 1 }}
              >
                {item.title}
              </AppText>
              {item.time ? (
                <AppText variant="caption" tone="muted" tabular>
                  {item.time}
                </AppText>
              ) : null}
            </View>
            {item.subtitle ? (
              <AppText variant="caption" tone="muted">
                {item.subtitle}
              </AppText>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

export function PriceRow({
  label,
  amount,
  amountText,
  emphasis = "default",
  strikethroughAmount,
}: {
  label: string;
  amount?: number;
  amountText?: string;
  emphasis?: "default" | "muted" | "discount" | "total";
  strikethroughAmount?: number;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createPrimitiveStyles(tokens), [tokens]);
  const formatted = amountText ?? formatCurrencyAMD(amount);
  const isTotal = emphasis === "total";
  const isDiscount = emphasis === "discount";
  const valueColor = isDiscount
    ? tokens.colors.success
    : emphasis === "muted"
      ? tokens.colors.textMuted
      : tokens.colors.text;

  return (
    <View style={styles.priceRow}>
      <AppText
        variant={isTotal ? "cardTitleCompact" : "bodyCompact"}
        weight={isTotal ? "semibold" : "regular"}
        tone={emphasis === "muted" ? "muted" : "default"}
        style={{ flex: 1 }}
      >
        {label}
      </AppText>
      <View style={styles.priceValues}>
        {typeof strikethroughAmount === "number" ? (
          <AppText
            variant="caption"
            tone="muted"
            tabular
            style={styles.strikethrough}
          >
            {formatCurrencyAMD(strikethroughAmount)}
          </AppText>
        ) : null}
        <AppText
          variant={isTotal ? "cardTitleCompact" : "bodyCompact"}
          weight={isTotal ? "semibold" : "medium"}
          tabular
          style={{ color: valueColor }}
        >
          {formatted}
        </AppText>
      </View>
    </View>
  );
}

const createPrimitiveStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    card: {
      padding: tokens.spacing.md,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      borderRadius: tokens.radii.card,
      backgroundColor: tokens.colors.surface,
    },
    badge: {
      alignSelf: "flex-start",
      paddingHorizontal: tokens.spacing.sm,
      paddingVertical: tokens.spacing.xxs,
      borderRadius: tokens.radii.pill,
    },
    avatar: {
      overflow: "hidden",
      alignItems: "center",
      justifyContent: "center",
    },
    ratingStars: {
      flexDirection: "row",
      alignItems: "center",
      gap: 2,
    },
    ratingStarsInteractive: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
    },
    starTouch: {
      minWidth: tokens.sizes.touchTarget,
      minHeight: tokens.sizes.touchTarget,
      alignItems: "center",
      justifyContent: "center",
    },
    progressTrack: {
      height: 6,
      overflow: "hidden",
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    progressFill: {
      height: "100%",
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.monochrome,
    },
    timeline: {
      gap: tokens.spacing.xxs,
    },
    timelineRow: {
      minHeight: 44,
      flexDirection: "row",
      gap: tokens.spacing.md,
    },
    timelineRail: {
      width: 16,
      alignItems: "center",
    },
    timelineDot: {
      width: 10,
      height: 10,
      marginTop: 5,
      borderRadius: tokens.radii.pill,
      borderWidth: 2,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
    },
    timelineDotComplete: {
      borderColor: tokens.colors.success,
      backgroundColor: tokens.colors.success,
    },
    timelineDotCurrent: {
      borderColor: tokens.colors.monochrome,
      backgroundColor: tokens.colors.monochromeSoft,
    },
    timelineLine: {
      flex: 1,
      width: 2,
      marginVertical: 3,
      backgroundColor: tokens.colors.divider,
    },
    timelineCopy: {
      flex: 1,
      gap: 2,
      paddingBottom: tokens.spacing.sm,
    },
    timelineHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
    },
    priceRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: tokens.spacing.md,
      paddingVertical: tokens.spacing.xxs,
    },
    priceValues: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
    },
    strikethrough: {
      textDecorationLine: "line-through",
    },
  });
