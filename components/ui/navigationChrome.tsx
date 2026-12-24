import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import {
  ActivityIndicator,
  I18nManager,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, type Href } from "expo-router";
import { useLanguage } from "@/services/language";
import { type DesignTokens } from "@/constants/tokens";
import { useTokens } from "@/components/ui/useTokens";
import { useLockedPress } from "@/components/useLockedPress";
import { IconButton, PrimaryButton } from "@/components/ui/buttons";
import { AppText, Badge, Divider, type StatusTone } from "@/components/ui/primitives";
import { formatCountLabel, formatCurrencyAMD } from "@/components/ui/format";
import { useSafeBack } from "@/components/ui/navigation";

export function TopBar({
  title,
  onBack,
  fallbackRoute,
  showBack = true,
  backIcon,
  right,
  includeSafeArea = false,
  bordered = true,
}: {
  title?: string;
  onBack?: () => boolean | void;
  fallbackRoute?: Href;
  showBack?: boolean;
  backIcon?: ComponentProps<typeof Ionicons>["name"];
  right?: ReactNode;
  includeSafeArea?: boolean;
  bordered?: boolean;
}) {
  const tokens = useTokens();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createNavStyles(tokens), [tokens]);
  const handleBack = useSafeBack({
    fallback: fallbackRoute,
    onBack,
    listenHardwareBack: showBack,
  });

  const resolvedBackIcon =
    backIcon ?? (I18nManager.isRTL ? "arrow-forward" : "arrow-back");

  return (
    <View
      style={[
        styles.topBar,
        includeSafeArea && { paddingTop: Math.max(tokens.spacing.xs, insets.top) },
        bordered && styles.topBarBordered,
      ]}
    >
      <View style={styles.topBarSide}>
        {showBack ? (
          <IconButton
            accessibilityLabel="Back"
            icon={resolvedBackIcon}
            tone="ghost"
            onPress={handleBack}
          />
        ) : null}
      </View>
      <View style={styles.topBarCenter}>
        {title ? (
          <AppText variant="cardTitle" weight="semibold" numberOfLines={1}>
            {title}
          </AppText>
        ) : null}
      </View>
      <View style={[styles.topBarSide, styles.topBarRight]}>{right}</View>
    </View>
  );
}

export function SectionHeader({
  title,
  subtitle,
  action,
  style,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createNavStyles(tokens), [tokens]);
  return (
    <View style={[styles.sectionHeader, style]}>
      <View style={styles.sectionCopy}>
        <AppText variant="sectionTitle" weight="semibold">
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="bodyCompact" tone="muted">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {action}
    </View>
  );
}

export function ListRow({
  title,
  subtitle,
  value,
  badge,
  icon,
  leading,
  trailing,
  onPress,
  disabled = false,
  destructive = false,
  showDivider = false,
  showChevron = true,
  accessibilityLabel,
}: {
  title: string;
  subtitle?: string;
  value?: string;
  badge?: { label: string; tone?: StatusTone };
  icon?: ComponentProps<typeof Ionicons>["name"];
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void | Promise<void>;
  disabled?: boolean;
  destructive?: boolean;
  showDivider?: boolean;
  showChevron?: boolean;
  accessibilityLabel?: string;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createNavStyles(tokens), [tokens]);
  const { run, busy } = useLockedPress(onPress ?? (() => undefined));
  const isDisabled = disabled || busy;
  const [focused, setFocused] = useState(false);

  const chevronName: ComponentProps<typeof Ionicons>["name"] = I18nManager.isRTL
    ? "chevron-back"
    : "chevron-forward";

  const titleColor = destructive ? tokens.colors.danger : tokens.colors.text;
  const iconColor = destructive ? tokens.colors.danger : tokens.colors.textMuted;

  const content = (
    <>
      {leading ?? (icon ? <Ionicons name={icon} size={22} color={iconColor} /> : null)}
      <View style={styles.rowCopy}>
        <AppText variant="body" weight="regular" style={{ color: titleColor }}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="caption" tone="muted" numberOfLines={2}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      <View style={styles.rowRight}>
        {value ? (
          <AppText variant="bodyCompact" tone="muted" numberOfLines={1}>
            {value}
          </AppText>
        ) : null}
        {badge ? <Badge label={badge.label} tone={badge.tone} /> : null}
        {busy ? (
          <ActivityIndicator size="small" color={tokens.colors.monochrome} />
        ) : (
          trailing ??
          (onPress && showChevron ? (
            <Ionicons name={chevronName} size={18} color={tokens.colors.textSubtle} />
          ) : null)
        )}
      </View>
    </>
  );

  const row = onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: isDisabled, busy }}
      disabled={isDisabled}
      onBlur={() => setFocused(false)}
      onFocus={() => setFocused(true)}
      onPress={() => void run()}
      style={({ pressed }) => [
        styles.listRow,
        pressed && !isDisabled && styles.pressed,
        focused && styles.focused,
        isDisabled && styles.disabled,
      ]}
    >
      {content}
    </Pressable>
  ) : (
    <View
      accessibilityLabel={accessibilityLabel}
      style={[styles.listRow, isDisabled && styles.disabled]}
    >
      {content}
    </View>
  );

  if (!showDivider) return row;

  return (
    <View>
      {row}
      <Divider />
    </View>
  );
}

export type TabItem = {
  key: string;
  label: string;
};

export function TabBar({
  tabs,
  activeKey,
  onChange,
  scrollable = false,
}: {
  tabs: readonly TabItem[];
  activeKey: string;
  onChange: (key: string) => void;
  scrollable?: boolean;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createNavStyles(tokens), [tokens]);
  const pendingRef = useRef(activeKey);
  const { run, busy } = useLockedPress(() => onChange(pendingRef.current), 150);

  const tabNodes = tabs.map((tab) => {
    const active = tab.key === activeKey;
    return (
      <Pressable
        key={tab.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: active, busy }}
        disabled={busy}
        onPress={() => {
          pendingRef.current = tab.key;
          void run();
        }}
        style={({ pressed }) => [
          styles.tabItem,
          !scrollable && { flex: 1 },
          pressed && !busy && styles.pressed,
        ]}
      >
        <AppText
          variant="label"
          weight={active ? "semibold" : "medium"}
          tone={active ? "default" : "muted"}
          numberOfLines={1}
        >
          {tab.label}
        </AppText>
        <View
          style={[
            styles.tabIndicator,
            {
              backgroundColor: active
                ? tokens.colors.monochrome
                : tokens.colors.transparent,
            },
          ]}
        />
      </Pressable>
    );
  });

  if (scrollable) {
    return (
      <View style={styles.tabBarRoot}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabBarScroll}
        >
          {tabNodes}
        </ScrollView>
      </View>
    );
  }

  return (
    <View accessibilityRole="tablist" style={styles.tabBarRoot}>
      <View style={styles.tabBarRow}>{tabNodes}</View>
    </View>
  );
}

export type BottomNavItem = {
  key: string;
  label: string;
  icon: ComponentProps<typeof Ionicons>["name"];
  activeIcon?: ComponentProps<typeof Ionicons>["name"];
  badgeCount?: number;
};

export function BottomNav({
  items,
  activeKey,
  onSelect,
}: {
  items: readonly BottomNavItem[];
  activeKey: string;
  onSelect: (key: string) => void;
}) {
  const tokens = useTokens();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createNavStyles(tokens), [tokens]);
  const pendingRef = useRef(activeKey);
  const { run, busy } = useLockedPress(() => onSelect(pendingRef.current), 250);

  return (
    <View
      style={[
        styles.bottomNav,
        { paddingBottom: Math.max(tokens.spacing.xs, insets.bottom) },
      ]}
    >
      {items.map((item) => {
        const active = item.key === activeKey;
        const iconName = active ? (item.activeIcon ?? item.icon) : item.icon;
        const tint = active
          ? tokens.colors.monochrome
          : tokens.colors.textMuted;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: active, busy }}
            disabled={busy}
            onPress={() => {
              pendingRef.current = item.key;
              void run();
            }}
            style={({ pressed }) => [
              styles.bottomNavItem,
              pressed && !busy && styles.pressed,
            ]}
          >
            <Ionicons name={iconName} size={22} color={tint} />
            <AppText variant="captionSmall" weight="medium" style={{ color: tint }} numberOfLines={1}>
              {item.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function SegmentedControl({
  options,
  value,
  onChange,
}: {
  options: readonly string[];
  value: string;
  onChange: (value: string) => void;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createNavStyles(tokens), [tokens]);
  const pendingValue = useRef(value);
  const { run: runChange, busy } = useLockedPress(() => onChange(pendingValue.current), 200);

  return (
    <View accessibilityRole="tablist" style={styles.segmented}>
      {options.map((option) => {
        const selected = value === option;
        return (
          <Pressable
            key={option}
            accessibilityRole="tab"
            accessibilityState={{ selected, busy }}
            disabled={busy}
            onPress={() => {
              pendingValue.current = option;
              void runChange();
            }}
            style={({ pressed }) => [
              styles.segment,
              selected && styles.segmentSelected,
              pressed && !busy && styles.pressed,
              busy && styles.disabled,
            ]}
          >
            <AppText
              variant="label"
              weight={selected ? "semibold" : "medium"}
              tone={selected ? "default" : "muted"}
              numberOfLines={1}
            >
              {option}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function StickyCartBar({
  itemCount,
  storeName,
  totalAmount,
  totalText,
  actionLabel,
  onPress,
  disabled = false,
}: {
  itemCount: number;
  storeName?: string;
  totalAmount: number;
  totalText?: string;
  actionLabel: string;
  onPress: () => void | Promise<void>;
  disabled?: boolean;
}) {
  const tokens = useTokens();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createNavStyles(tokens), [tokens]);
  const { run, busy } = useLockedPress(onPress);
  const isDisabled = disabled || busy;

  return (
    <View
      style={[
        styles.stickyBarContainer,
        tokens.shadows.floating,
        { paddingBottom: Math.max(tokens.spacing.md, insets.bottom + tokens.spacing.xs) },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${actionLabel}, ${formatCountLabel(itemCount, "item", "items")}, ${totalText ?? formatCurrencyAMD(totalAmount)}`}
        accessibilityState={{ disabled: isDisabled, busy }}
        disabled={isDisabled}
        onPress={() => void run()}
        style={({ pressed }) => [
          styles.stickyBarButton,
          pressed && !isDisabled && styles.pressed,
          isDisabled && styles.disabled,
        ]}
      >
        <View style={styles.stickyCountBadge}>
          <AppText variant="captionSmall" weight="semibold" tone="onMonochrome" tabular>
            {String(itemCount)}
          </AppText>
        </View>
        <View style={styles.stickyCenterCopy}>
          <AppText variant="cardTitleCompact" weight="semibold" tone="onMonochrome" numberOfLines={1}>
            {actionLabel}
          </AppText>
          {storeName ? (
            <AppText
              variant="captionSmall"
              tone="onMonochrome"
              numberOfLines={1}
              style={{ color: tokens.colors.onMonochromeMuted }}
            >
              {storeName}
            </AppText>
          ) : null}
        </View>
        <AppText variant="cardTitleCompact" weight="semibold" tone="onMonochrome" tabular>
          {totalText ?? formatCurrencyAMD(totalAmount)}
        </AppText>
      </Pressable>
    </View>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon = "file-tray-outline",
}: {
  title: string;
  description: string;
  action?: ReactNode;
  icon?: ComponentProps<typeof Ionicons>["name"];
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createNavStyles(tokens), [tokens]);
  return (
    <View style={styles.state}>
      <Ionicons name={icon} size={36} color={tokens.colors.textMuted} />
      <AppText variant="sectionTitle" weight="semibold" style={{ textAlign: "center" }}>
        {title}
      </AppText>
      <AppText variant="bodyCompact" tone="muted" style={styles.stateDescription}>
        {description}
      </AppText>
      {action}
    </View>
  );
}

export function ErrorState({
  title,
  description,
  onRetry,
  retryLabel,
}: {
  title: string;
  description: string;
  onRetry: () => void | Promise<void>;
  retryLabel: string;
}) {
  return (
    <EmptyState
      title={title}
      description={description}
      icon="alert-circle-outline"
      action={<PrimaryButton label={retryLabel} onPress={onRetry} />}
    />
  );
}

const createNavStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    topBar: {
      minHeight: tokens.sizes.topBarHeight,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: tokens.spacing.md,
      backgroundColor: tokens.colors.background,
    },
    topBarBordered: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: tokens.colors.divider,
    },
    topBarSide: {
      minWidth: tokens.sizes.touchTarget,
      flexDirection: "row",
      alignItems: "center",
    },
    topBarRight: {
      justifyContent: "flex-end",
      gap: tokens.spacing.xs,
    },
    topBarCenter: {
      flex: 1,
      alignItems: "center",
      paddingHorizontal: tokens.spacing.xs,
    },
    sectionHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: tokens.spacing.md,
    },
    sectionCopy: {
      flex: 1,
      gap: tokens.spacing.xxs,
    },
    listRow: {
      minHeight: tokens.sizes.listRowHeight,
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.md,
      paddingVertical: tokens.spacing.sm,
    },
    rowCopy: {
      flex: 1,
      gap: 2,
    },
    rowRight: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
    },
    tabBarRoot: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: tokens.colors.divider,
      backgroundColor: tokens.colors.background,
    },
    tabBarRow: {
      flexDirection: "row",
    },
    tabBarScroll: {
      paddingHorizontal: tokens.spacing.screen,
      gap: tokens.spacing.lg,
    },
    tabItem: {
      minHeight: tokens.sizes.touchTarget,
      alignItems: "center",
      justifyContent: "flex-end",
      paddingHorizontal: tokens.spacing.xs,
      gap: tokens.spacing.xs,
    },
    tabIndicator: {
      height: 2,
      width: "100%",
      borderRadius: tokens.radii.pill,
    },
    bottomNav: {
      flexDirection: "row",
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: tokens.colors.divider,
      backgroundColor: tokens.colors.background,
      paddingTop: tokens.spacing.xs,
      paddingHorizontal: tokens.spacing.sm,
    },
    bottomNavItem: {
      flex: 1,
      minHeight: tokens.sizes.touchTarget,
      alignItems: "center",
      justifyContent: "center",
      gap: 3,
    },
    segmented: {
      flexDirection: "row",
      gap: tokens.spacing.xxs,
      padding: tokens.spacing.xxs,
      borderRadius: tokens.radii.input,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    segment: {
      flex: 1,
      minHeight: tokens.sizes.touchTarget,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: tokens.spacing.sm,
      borderRadius: tokens.radii.small,
    },
    segmentSelected: {
      backgroundColor: tokens.colors.surface,
    },
    stickyBarContainer: {
      backgroundColor: tokens.colors.surface,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: tokens.colors.divider,
      paddingHorizontal: tokens.spacing.screen,
      paddingTop: tokens.spacing.sm,
    },
    stickyBarButton: {
      minHeight: tokens.sizes.buttonHeight,
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.sm,
      paddingHorizontal: tokens.spacing.md,
      borderRadius: tokens.radii.button,
      backgroundColor: tokens.colors.monochrome,
    },
    stickyCountBadge: {
      minWidth: 26,
      height: 26,
      paddingHorizontal: tokens.spacing.xs,
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.monochromePressed,
      alignItems: "center",
      justifyContent: "center",
    },
    stickyCenterCopy: {
      flex: 1,
      gap: 1,
    },
    state: {
      alignItems: "center",
      justifyContent: "center",
      gap: tokens.spacing.sm,
      paddingVertical: tokens.spacing.lg,
      paddingHorizontal: tokens.spacing.xl,
    },
    stateDescription: {
      maxWidth: 320,
      textAlign: "center",
    },
    pressed: {
      opacity: 0.76,
    },
    focused: {
      borderWidth: 1.5,
      borderColor: tokens.colors.primary,
      borderRadius: tokens.radii.small,
    },
    disabled: {
      opacity: 0.5,
    },
    hubNav: {
      flexDirection: "row",
      alignItems: "center",
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: tokens.colors.divider,
      backgroundColor: tokens.colors.background,
      height: 56,
      paddingTop: 8,
    },
    hubNavItem: {
      flex: 1,
      minHeight: 50,
      alignItems: "center",
      justifyContent: "center",
      gap: 2,
    },
    hubNavLabel: {
      fontSize: 11,
      lineHeight: 14,
    },
  });

export function HubBottomNav({
  active,
}: {
  active: "restaurants" | "markets" | "shops";
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createNavStyles(tokens), [tokens]);
  const insets = useSafeAreaInsets();
  const bottomPad = Math.max(insets.bottom, 8);
  const router = useRouter();
  const { t } = useLanguage();

  const items: {
    id: string;
    label: string;
    icon: ComponentProps<typeof Ionicons>["name"];
    isActive: boolean;
    hidden: boolean;
    onPress: () => void;
  }[] = [
    {
      id: "home",
      label: t("tabs.home"),
      icon: "home-outline",
      isActive: false,
      hidden: false,
      onPress: () => router.replace("/(tabs)" as never),
    },
    {
      id: "restaurants",
      label: t("home.cat.food"),
      icon: active === "restaurants" ? "restaurant" : "restaurant-outline",
      isActive: active === "restaurants",
      hidden: active === "restaurants" ? false : active === "markets" || active === "shops",
      onPress: () => {
        if (active !== "restaurants") router.replace("/services/restaurants" as never);
      },
    },
    {
      id: "markets",
      label: t("home.cat.market"),
      icon: active === "markets" || active === "shops" ? "basket" : "basket-outline",
      isActive: active === "markets" || active === "shops",
      hidden: active === "restaurants",
      onPress: () => {
        if (active !== "markets") router.replace("/services/markets" as never);
      },
    },
    {
      id: "orders",
      label: t("tabs.orders"),
      icon: "receipt-outline",
      isActive: false,
      hidden: false,
      onPress: () => router.push("/(tabs)/activity" as never),
    },
    {
      id: "account",
      label: t("tabs.account"),
      icon: "person-outline",
      isActive: false,
      hidden: false,
      onPress: () => router.push("/(tabs)/account" as never),
    },
  ];

  return (
    <View
      style={[
        styles.hubNav,
        { paddingBottom: bottomPad },
      ]}
    >
      {items.filter((item) => !item.hidden).map((item) => (
        <Pressable
          key={item.id}
          accessibilityRole="tab"
          accessibilityState={{ selected: item.isActive }}
          accessibilityLabel={item.label}
          onPress={item.onPress}
          style={({ pressed }) => [styles.hubNavItem, pressed && styles.pressed]}
        >
          <Ionicons
            name={item.icon}
            size={22}
            color={item.isActive ? tokens.colors.ink : tokens.colors.textMuted}
          />
          <AppText
            variant="captionSmall"
            weight={item.isActive ? "semibold" : "medium"}
            numberOfLines={1}
            style={[
              styles.hubNavLabel,
              { color: item.isActive ? tokens.colors.ink : tokens.colors.textMuted },
            ]}
          >
            {item.label}
          </AppText>
        </Pressable>
      ))}
    </View>
  );
}
