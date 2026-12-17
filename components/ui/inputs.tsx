import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import {
  I18nManager,
  Pressable,
  StyleSheet,
  Switch as NativeSwitch,
  TextInput as NativeTextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { type DesignTokens } from "@/constants/tokens";
import { useTokens } from "@/components/ui/useTokens";
import { useLockedPress } from "@/components/useLockedPress";
import { IconButton } from "@/components/ui/buttons";
import { AppText } from "@/components/ui/primitives";

export function TextField({
  label,
  error,
  hint,
  secureTextEntry,
  showPasswordToggle = false,
  leftIcon,
  rightElement,
  style,
  containerStyle,
  onFocus,
  onBlur,
  ...props
}: TextInputProps & {
  label?: string;
  error?: string;
  hint?: string;
  showPasswordToggle?: boolean;
  leftIcon?: ComponentProps<typeof Ionicons>["name"];
  rightElement?: React.ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createInputStyles(tokens), [tokens]);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(Boolean(secureTextEntry));
  const { run: toggleHidden } = useLockedPress(() => setHidden((prev) => !prev), 150);

  return (
    <View style={[styles.field, containerStyle]}>
      {label ? (
        <AppText variant="label" weight="medium">
          {label}
        </AppText>
      ) : null}
      <View
        style={[
          styles.inputWrap,
          {
            backgroundColor: tokens.colors.surfaceMuted,
            borderColor: error
              ? tokens.colors.danger
              : focused
                ? tokens.colors.text
                : tokens.colors.border,
          },
          focused && !error && styles.inputFocused,
        ]}
      >
        {leftIcon ? (
          <Ionicons name={leftIcon} size={18} color={tokens.colors.textMuted} />
        ) : null}
        <NativeTextInput
          {...props}
          secureTextEntry={showPasswordToggle ? hidden : secureTextEntry}
          accessibilityLabel={props.accessibilityLabel ?? label}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          placeholderTextColor={tokens.colors.textMuted}
          style={[
            styles.inputInner,
            {
              color: tokens.colors.text,
              textAlign: I18nManager.isRTL ? "right" : "left",
            },
            style,
          ]}
        />
        {showPasswordToggle ? (
          <IconButton
            accessibilityLabel={hidden ? "Show password" : "Hide password"}
            icon={hidden ? "eye-outline" : "eye-off-outline"}
            tone="ghost"
            size={44}
            iconColor={tokens.colors.textMuted}
            onPress={() => void toggleHidden()}
          />
        ) : (
          rightElement
        )}
      </View>
      {error ? (
        <AppText variant="captionSmall" tone="danger" accessibilityRole="alert">
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="caption" tone="muted">
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

export function SearchBar({
  value,
  onChangeText,
  placeholder,
  accessibilityLabel,
  onClear,
  onPress,
  editable = true,
  autoFocus = false,
  style,
}: {
  value: string;
  onChangeText?: (value: string) => void;
  placeholder: string;
  accessibilityLabel: string;
  onClear?: () => void;
  onPress?: () => void | Promise<void>;
  editable?: boolean;
  autoFocus?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createInputStyles(tokens), [tokens]);
  const [focused, setFocused] = useState(false);
  const { run: handlePress } = useLockedPress(onPress ?? (() => undefined));

  if (onPress && !editable) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={() => void handlePress()}
        style={({ pressed }) => [
          styles.searchBar,
          pressed && styles.pressed,
          style,
        ]}
      >
        <Ionicons name="search" size={20} color={tokens.colors.textMuted} />
        <AppText
          variant="body"
          tone={value ? "default" : "muted"}
          numberOfLines={1}
          style={{ flex: 1 }}
        >
          {value || placeholder}
        </AppText>
      </Pressable>
    );
  }

  return (
    <View style={[styles.searchBar, focused && styles.inputFocused, style]}>
      <Ionicons name="search" size={20} color={tokens.colors.textMuted} />
      <NativeTextInput
        accessibilityLabel={accessibilityLabel}
        autoFocus={autoFocus}
        editable={editable}
        onBlur={() => setFocused(false)}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        placeholder={placeholder}
        placeholderTextColor={tokens.colors.textMuted}
        returnKeyType="search"
        style={[
          styles.searchInput,
          { textAlign: I18nManager.isRTL ? "right" : "left" },
        ]}
        value={value}
      />
      {value.length > 0 && onClear ? (
        <IconButton
          accessibilityLabel="Clear search"
          icon="close-circle"
          tone="ghost"
          iconColor={tokens.colors.textMuted}
          onPress={onClear}
          size={44}
        />
      ) : null}
    </View>
  );
}

export function OTPInput({
  value,
  onChangeText,
  onComplete,
  length = 6,
  error,
  disabled = false,
  autoFocus = true,
  accessibilityLabel = "One-time code",
}: {
  value: string;
  onChangeText: (value: string) => void;
  onComplete?: (code: string) => void;
  length?: number;
  error?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  accessibilityLabel?: string;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createInputStyles(tokens), [tokens]);
  const inputRef = useRef<NativeTextInput>(null);
  const lastCompletedRef = useRef<string>("");
  const { run: focusInput } = useLockedPress(() => inputRef.current?.focus(), 100);
  const digits = value.slice(0, length).split("");

  useEffect(() => {
    if (value.length === length && lastCompletedRef.current !== value) {
      lastCompletedRef.current = value;
      onComplete?.(value);
    } else if (value.length < length) {
      lastCompletedRef.current = "";
    }
  }, [length, onComplete, value]);

  return (
    <View style={styles.otpContainer}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${accessibilityLabel}, ${value.length} of ${length} digits entered`}
        disabled={disabled}
        onPress={() => void focusInput()}
        style={styles.otpCells}
      >
        {Array.from({ length }, (_, index) => {
          const isActive = index === Math.min(value.length, length - 1);
          return (
            <View
              key={index}
              style={[
                styles.otpCell,
                isActive && !disabled && styles.otpCellActive,
                Boolean(error) && styles.otpCellError,
                disabled && styles.disabled,
              ]}
            >
              <AppText weight="semibold" tabular style={styles.otpDigit}>
                {digits[index] ?? ""}
              </AppText>
            </View>
          );
        })}
        <NativeTextInput
          ref={inputRef}
          accessibilityLabel={accessibilityLabel}
          autoComplete="one-time-code"
          autoFocus={autoFocus}
          editable={!disabled}
          keyboardType="number-pad"
          maxLength={length}
          onChangeText={(text) => {
            const clean = text.replace(/\D/gu, "").slice(0, length);
            onChangeText(clean);
          }}
          style={styles.otpInput}
          textContentType="oneTimeCode"
          value={value}
        />
      </Pressable>
      {error ? (
        <AppText variant="captionSmall" tone="danger" accessibilityRole="alert">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

export function Chip({
  label,
  selected = false,
  disabled = false,
  icon,
  onPress,
}: {
  label: string;
  selected?: boolean;
  disabled?: boolean;
  icon?: ComponentProps<typeof Ionicons>["name"];
  onPress?: () => void | Promise<void>;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createInputStyles(tokens), [tokens]);
  const { run, busy } = useLockedPress(onPress ?? (() => undefined));
  const isDisabled = disabled || !onPress || busy;
  const ink = selected
    ? tokens.darkMode
      ? tokens.colors.monochromePressed
      : tokens.colors.monochrome
    : tokens.colors.text;

  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityState={{ selected, disabled: isDisabled, busy }}
      disabled={isDisabled}
      onPress={() => void run()}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? tokens.colors.monochromeSoft : tokens.colors.surfaceMuted,
          borderColor: selected ? tokens.colors.monochrome : tokens.colors.transparent,
        },
        pressed && !isDisabled && styles.pressed,
        isDisabled && styles.disabled,
      ]}
    >
      {icon ? <Ionicons name={icon} size={16} color={ink} /> : null}
      <AppText variant="label" weight="medium" style={{ color: ink }}>
        {label}
      </AppText>
    </Pressable>
  );
}

export function Checkbox({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createInputStyles(tokens), [tokens]);
  const { run, busy } = useLockedPress(() => onChange(!checked), 200);
  const isDisabled = disabled || busy;

  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled: isDisabled, busy }}
      disabled={isDisabled}
      onPress={() => void run()}
      style={({ pressed }) => [styles.choiceRow, pressed && !isDisabled && styles.pressed]}
    >
      <View
        style={[
          styles.checkbox,
          checked && styles.checkboxChecked,
          isDisabled && styles.disabled,
        ]}
      >
        {checked ? <Ionicons name="checkmark" size={15} color={tokens.colors.onPrimary} /> : null}
      </View>
      <AppText variant="body" style={{ flex: 1 }}>
        {label}
      </AppText>
    </Pressable>
  );
}

export function Radio({
  label,
  subtitle,
  selected,
  onPress,
  disabled = false,
}: {
  label: string;
  subtitle?: string;
  selected: boolean;
  onPress: () => void | Promise<void>;
  disabled?: boolean;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createInputStyles(tokens), [tokens]);
  const { run, busy } = useLockedPress(onPress, 200);
  const isDisabled = disabled || busy;

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled: isDisabled, busy }}
      disabled={isDisabled}
      onPress={() => void run()}
      style={({ pressed }) => [styles.choiceRow, pressed && !isDisabled && styles.pressed]}
    >
      <View style={styles.choiceCopy}>
        <AppText variant="body">{label}</AppText>
        {subtitle ? (
          <AppText variant="caption" tone="muted">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      <View
        style={[
          styles.radio,
          selected && styles.radioSelected,
          isDisabled && styles.disabled,
        ]}
      >
        {selected ? <View style={styles.radioDot} /> : null}
      </View>
    </Pressable>
  );
}

export function Switch({
  label,
  subtitle,
  value,
  onValueChange,
  disabled = false,
  trackColor,
  thumbColor,
}: {
  label: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  trackColor?: { false: string; true: string };
  thumbColor?: string;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createInputStyles(tokens), [tokens]);

  return (
    <View style={styles.switchRow}>
      <View style={styles.choiceCopy}>
        <AppText variant="body">{label}</AppText>
        {subtitle ? (
          <AppText variant="caption" tone="muted">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      <NativeSwitch
        accessibilityLabel={label}
        disabled={disabled}
        value={value}
        onValueChange={onValueChange}
        trackColor={trackColor ?? { false: tokens.colors.disabled, true: tokens.colors.monochrome }}
        thumbColor={thumbColor ?? tokens.colors.onMonochrome}
      />
    </View>
  );
}

export function Stepper({
  value,
  onChange,
  decreaseLabel = "Decrease quantity",
  increaseLabel = "Increase quantity",
  minimum = 0,
  maximum = Number.MAX_SAFE_INTEGER,
  disabled = false,
}: {
  value: number;
  onChange: (value: number) => void;
  decreaseLabel?: string;
  increaseLabel?: string;
  minimum?: number;
  maximum?: number;
  disabled?: boolean;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createInputStyles(tokens), [tokens]);

  return (
    <View style={styles.stepper}>
      <IconButton
        icon="remove"
        accessibilityLabel={decreaseLabel}
        disabled={disabled || value <= minimum}
        onPress={() => onChange(Math.max(minimum, value - 1))}
        tone="muted"
        size={44}
        iconSize={18}
      />
      <AppText variant="cardTitleCompact" weight="semibold" tabular style={styles.stepperValue}>
        {String(value)}
      </AppText>
      <IconButton
        icon="add"
        accessibilityLabel={increaseLabel}
        disabled={disabled || value >= maximum}
        onPress={() => onChange(Math.min(maximum, value + 1))}
        tone="muted"
        size={44}
        iconSize={18}
      />
    </View>
  );
}

export function QuantityStepper(props: ComponentProps<typeof Stepper>) {
  return <Stepper {...props} />;
}

const createInputStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    field: {
      gap: tokens.spacing.xs,
    },
    inputWrap: {
      minHeight: tokens.sizes.inputHeight,
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
      borderWidth: 1,
      borderRadius: tokens.radii.input,
      paddingHorizontal: tokens.spacing.md,
    },
    inputInner: {
      flex: 1,
      minWidth: 0,
      minHeight: tokens.sizes.inputHeight,
      paddingVertical: tokens.spacing.xs,
      fontFamily: tokens.fonts.regular,
      fontSize: tokens.typography.body.fontSize,
    },
    inputFocused: {
      borderColor: tokens.colors.text,
      borderWidth: 1.5,
    },
    searchBar: {
      minHeight: tokens.sizes.inputHeight,
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.sm,
      paddingHorizontal: tokens.spacing.md,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      borderRadius: tokens.radii.search,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    searchInput: {
      flex: 1,
      minWidth: 0,
      minHeight: tokens.sizes.inputHeight,
      paddingVertical: tokens.spacing.xs,
      color: tokens.colors.text,
      fontFamily: tokens.fonts.regular,
      fontSize: tokens.typography.body.fontSize,
    },
    otpContainer: {
      gap: tokens.spacing.xs,
    },
    otpCells: {
      flexDirection: "row",
      justifyContent: "space-between",
      gap: tokens.spacing.xs,
      position: "relative",
    },
    otpCell: {
      flex: 1,
      minWidth: 0,
      height: 56,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: tokens.colors.border,
      borderRadius: tokens.radii.input,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    otpCellActive: {
      borderColor: tokens.colors.text,
      borderWidth: 1.5,
    },
    otpCellError: {
      borderColor: tokens.colors.danger,
    },
    otpDigit: {
      fontSize: 22,
      lineHeight: 28,
    },
    otpInput: {
      ...StyleSheet.absoluteFill,
      zIndex: 1,
      color: tokens.colors.transparent,
      backgroundColor: tokens.colors.transparent,
      opacity: 0.02,
    },
    chip: {
      minHeight: tokens.sizes.touchTarget,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: tokens.spacing.xs,
      paddingHorizontal: tokens.spacing.md,
      borderRadius: tokens.radii.pill,
      borderWidth: 1,
    },
    choiceRow: {
      minHeight: tokens.sizes.listRowHeight,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: tokens.spacing.md,
      paddingVertical: tokens.spacing.xs,
    },
    choiceCopy: {
      flex: 1,
      gap: 2,
    },
    checkbox: {
      width: 22,
      height: 22,
      borderRadius: tokens.radii.small,
      borderWidth: 1.5,
      borderColor: tokens.colors.textMuted,
      alignItems: "center",
      justifyContent: "center",
    },
    checkboxChecked: {
      backgroundColor: tokens.colors.monochrome,
      borderColor: tokens.colors.monochrome,
    },
    radio: {
      width: 22,
      height: 22,
      borderRadius: tokens.radii.pill,
      borderWidth: 1.5,
      borderColor: tokens.colors.textMuted,
      alignItems: "center",
      justifyContent: "center",
    },
    radioSelected: {
      borderColor: tokens.colors.monochrome,
    },
    radioDot: {
      width: 10,
      height: 10,
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.monochrome,
    },
    switchRow: {
      minHeight: tokens.sizes.listRowHeight,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: tokens.spacing.md,
      paddingVertical: tokens.spacing.xs,
    },
    stepper: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
    },
    stepperValue: {
      minWidth: 28,
      textAlign: "center",
    },
    pressed: {
      opacity: 0.76,
    },
    disabled: {
      opacity: 0.5,
    },
  });
