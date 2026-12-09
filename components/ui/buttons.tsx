import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { Animated, Easing } from "react-native";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { type DesignTokens } from "@/constants/tokens";
import { useTokens } from "@/components/ui/useTokens";
import { useLockedPress } from "@/components/useLockedPress";
import { AppText } from "@/components/ui/primitives";

type ButtonVariant = "primary" | "secondary" | "text" | "danger";
type ButtonSize = "md" | "sm";

export type ButtonProps = {
  label: string;
  onPress: () => void | Promise<void>;
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  disabled?: boolean;
  loading?: boolean;
  icon?: ReactNode;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  testID?: string;
};

export function Button({
  label,
  onPress,
  variant = "primary",
  size = "md",
  fullWidth = false,
  disabled = false,
  loading = false,
  icon,
  accessibilityLabel,
  style,
  textStyle,
  testID,
}: ButtonProps) {
  const tokens = useTokens();
  const styles = useMemo(() => createButtonStyles(tokens), [tokens]);
  const [focused, setFocused] = useState(false);
  const [scale] = useState(() => new Animated.Value(1));
  const { run, busy } = useLockedPress(onPress);
  const isBusy = loading || busy;
  const isDisabled = disabled || isBusy;

  // 60 fps tactile press: native-driven scale, no JS-thread work per frame.
  const animateScale = (toValue: number) => {
    Animated.timing(scale, {
      toValue,
      duration: 110,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  };

  const containerVariant: ViewStyle =
    variant === "primary"
      ? { backgroundColor: tokens.colors.primary, borderColor: tokens.colors.primary }
      : variant === "secondary"
        ? { backgroundColor: tokens.colors.surfaceMuted, borderColor: tokens.colors.transparent }
        : variant === "danger"
          ? { backgroundColor: tokens.colors.dangerSurface, borderColor: tokens.colors.dangerSurface }
          : { backgroundColor: tokens.colors.transparent, borderColor: tokens.colors.transparent };

  const labelColor =
    variant === "primary"
      ? tokens.colors.onPrimary
      : variant === "danger"
        ? tokens.colors.onDanger
        : variant === "secondary"
          ? tokens.colors.text
          : tokens.darkMode
            ? tokens.colors.primaryLight
            : tokens.colors.primary;

  return (
    <Animated.View style={[{ transform: [{ scale }] }, fullWidth && styles.fullWidth]}>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: isBusy }}
      disabled={isDisabled}
      onBlur={() => setFocused(false)}
      onFocus={() => setFocused(true)}
      onPress={() => void run()}
      onPressIn={() => animateScale(0.97)}
      onPressOut={() => animateScale(1)}
      style={({ pressed }) => [
        styles.button,
        size === "sm" ? styles.buttonSm : styles.buttonMd,
        fullWidth && styles.fullWidth,
        containerVariant,
        pressed && !isDisabled && styles.pressed,
        focused && styles.focused,
        isDisabled && styles.disabled,
        style,
      ]}
      testID={testID}
    >
      {isBusy ? (
        <ActivityIndicator
          color={variant === "primary" || variant === "danger" ? tokens.colors.onPrimary : labelColor}
        />
      ) : (
        <View style={styles.content}>
          {icon}
          <AppText
            weight="semibold"
            numberOfLines={1}
            style={[
              size === "sm" ? styles.textSm : styles.textMd,
              { color: labelColor },
              textStyle,
            ]}
          >
            {label}
          </AppText>
        </View>
      )}
    </Pressable>
    </Animated.View>
  );
}

export const PrimaryButton = (props: Omit<ButtonProps, "variant">) => (
  <Button {...props} variant="primary" />
);

export const SecondaryButton = (props: Omit<ButtonProps, "variant">) => (
  <Button {...props} variant="secondary" />
);

export const TextButton = (props: Omit<ButtonProps, "variant">) => (
  <Button {...props} variant="text" />
);

export const DangerButton = (props: Omit<ButtonProps, "variant">) => (
  <Button {...props} variant="danger" />
);

export type IconButtonProps = {
  icon: ComponentProps<typeof Ionicons>["name"];
  onPress: () => void | Promise<void>;
  accessibilityLabel: string;
  disabled?: boolean;
  tone?: "surface" | "muted" | "ghost" | "primary";
  size?: number;
  iconSize?: number;
  iconColor?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

export function IconButton({
  icon,
  onPress,
  accessibilityLabel,
  disabled = false,
  tone = "muted",
  size = 44,
  iconSize = 20,
  iconColor,
  style,
  testID,
}: IconButtonProps) {
  const tokens = useTokens();
  const styles = useMemo(() => createButtonStyles(tokens), [tokens]);
  const [focused, setFocused] = useState(false);
  const { run, busy } = useLockedPress(onPress);
  const isDisabled = disabled || busy;

  const backgroundColor =
    tone === "primary"
      ? tokens.colors.primary
      : tone === "surface"
        ? tokens.colors.surface
        : tone === "ghost"
          ? tokens.colors.transparent
          : tokens.colors.surfaceMuted;

  const resolvedIconColor =
    iconColor ??
    (tone === "primary" ? tokens.colors.onPrimary : tokens.colors.text);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: isDisabled, busy }}
      disabled={isDisabled}
      onBlur={() => setFocused(false)}
      onFocus={() => setFocused(true)}
      onPress={() => void run()}
      testID={testID}
      style={({ pressed }) => [
        styles.iconButton,
        {
          minWidth: Math.max(tokens.sizes.touchTarget, size),
          minHeight: Math.max(tokens.sizes.touchTarget, size),
          width: size,
          height: size,
          borderRadius: tokens.radii.pill,
          backgroundColor,
          borderColor: tone === "surface" ? tokens.colors.border : tokens.colors.transparent,
          borderWidth: tone === "surface" ? 1 : 0,
        },
        pressed && !isDisabled && styles.pressed,
        focused && styles.focused,
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator
          size="small"
          color={tone === "primary" ? tokens.colors.onPrimary : tokens.colors.primary}
        />
      ) : (
        <Ionicons name={icon} size={iconSize} color={resolvedIconColor} />
      )}
    </Pressable>
  );
}

export function RoundIconButton(props: IconButtonProps) {
  return <IconButton {...props} />;
}

const createButtonStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    button: {
      minWidth: tokens.sizes.touchTarget,
      borderWidth: 1,
      borderRadius: tokens.radii.button,
      alignItems: "center",
      justifyContent: "center",
    },
    buttonMd: {
      minHeight: tokens.sizes.buttonHeight,
      paddingHorizontal: tokens.spacing.lg,
    },
    buttonSm: {
      minHeight: tokens.sizes.smallButtonHeight,
      paddingHorizontal: tokens.spacing.md,
    },
    fullWidth: {
      width: "100%",
    },
    content: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: tokens.spacing.xs,
    },
    textMd: {
      fontSize: tokens.typography.body.fontSize,
      lineHeight: tokens.typography.body.lineHeight,
    },
    textSm: {
      fontSize: tokens.typography.label.fontSize,
      lineHeight: tokens.typography.label.lineHeight,
    },
    iconButton: {
      alignItems: "center",
      justifyContent: "center",
    },
    pressed: {
      opacity: 0.76,
    },
    focused: {
      borderWidth: 2,
      borderColor: tokens.colors.primary,
    },
    disabled: {
      opacity: 0.5,
    },
  });
