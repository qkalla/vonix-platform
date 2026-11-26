import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { type DesignTokens } from "@/constants/tokens";
import { useTokens } from "@/components/ui/useTokens";
import { useLockedPress } from "@/components/useLockedPress";
import { DangerButton, IconButton, PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import { SearchBar } from "@/components/ui/inputs";
import { AppText, Divider } from "@/components/ui/primitives";

export function BottomSheet({
  visible,
  title,
  children,
  onClose,
  scrollable = false,
}: {
  visible: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
  scrollable?: boolean;
}) {
  const tokens = useTokens();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createOverlayStyles(tokens), [tokens]);
  const [dragY] = useState(() => new Animated.Value(0));
  const { run: handleClose } = useLockedPress(onClose, 250);

  useEffect(() => {
    if (visible) {
      dragY.setValue(0);
    }
  }, [dragY, visible]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, gesture) =>
          gesture.dy > 4 && Math.abs(gesture.dy) >= Math.abs(gesture.dx),
        onPanResponderMove: (_, gesture) => {
          dragY.setValue(Math.max(0, gesture.dy));
        },
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dy > 80 || gesture.vy > 0.65) {
            Animated.timing(dragY, {
              toValue: 320,
              duration: 160,
              useNativeDriver: true,
            }).start(() => onClose());
          } else {
            Animated.spring(dragY, {
              toValue: 0,
              useNativeDriver: true,
              bounciness: 0,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(dragY, {
            toValue: 0,
            useNativeDriver: true,
            bounciness: 0,
          }).start();
        },
      }),
    [dragY, onClose],
  );

  return (
    <Modal
      accessibilityViewIsModal
      animationType="slide"
      onRequestClose={onClose}
      transparent
      visible={visible}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.sheetRoot}
      >
        <Pressable
          accessibilityLabel="Close sheet"
          onPress={() => void handleClose()}
          style={styles.modalScrim}
        />
        <Animated.View
          style={[
            styles.sheet,
            tokens.shadows.floating,
            {
              paddingBottom: Math.max(tokens.spacing.lg, insets.bottom + tokens.spacing.md),
              transform: [{ translateY: dragY }],
            },
          ]}
        >
          <View {...panResponder.panHandlers} style={styles.sheetDragArea}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <AppText variant="sectionTitle" weight="semibold" style={{ flex: 1 }}>
                {title}
              </AppText>
              <IconButton
                accessibilityLabel="Close"
                icon="close"
                tone="muted"
                onPress={() => void handleClose()}
              />
            </View>
          </View>
          {scrollable ? (
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {children}
            </ScrollView>
          ) : (
            children
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export type DialogAction = {
  label: string;
  onPress: () => void | Promise<void>;
  tone?: "primary" | "danger" | "secondary";
  loading?: boolean;
  disabled?: boolean;
};

export function Dialog({
  visible,
  title,
  description,
  primaryAction,
  secondaryAction,
  children,
  onClose,
}: {
  visible: boolean;
  title: string;
  description?: string;
  primaryAction?: DialogAction;
  secondaryAction?: DialogAction;
  children?: ReactNode;
  onClose: () => void;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createOverlayStyles(tokens), [tokens]);
  const { run: handleClose } = useLockedPress(onClose, 250);

  return (
    <Modal
      accessibilityViewIsModal
      animationType="fade"
      onRequestClose={onClose}
      transparent
      visible={visible}
    >
      <View style={styles.modalRoot}>
        <Pressable
          accessibilityLabel="Close dialog"
          onPress={() => void handleClose()}
          style={styles.modalScrim}
        />
        <View accessibilityRole="alert" style={[styles.dialog, tokens.shadows.floating]}>
          <View style={styles.dialogCopy}>
            <AppText variant="sectionTitle" weight="semibold">
              {title}
            </AppText>
            {description ? (
              <AppText variant="bodyCompact" tone="muted">
                {description}
              </AppText>
            ) : null}
          </View>
          {children}
          {primaryAction || secondaryAction ? (
            <View style={styles.dialogActions}>
              {secondaryAction ? (
                <SecondaryButton
                  label={secondaryAction.label}
                  onPress={secondaryAction.onPress}
                  disabled={secondaryAction.disabled}
                  loading={secondaryAction.loading}
                  style={styles.dialogActionButton}
                />
              ) : null}
              {primaryAction ? (
                primaryAction.tone === "danger" ? (
                  <DangerButton
                    label={primaryAction.label}
                    onPress={primaryAction.onPress}
                    disabled={primaryAction.disabled}
                    loading={primaryAction.loading}
                    style={styles.dialogActionButton}
                  />
                ) : (
                  <PrimaryButton
                    label={primaryAction.label}
                    onPress={primaryAction.onPress}
                    disabled={primaryAction.disabled}
                    loading={primaryAction.loading}
                    style={styles.dialogActionButton}
                  />
                )
              ) : null}
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

export type SelectOption = { label: string; value: string; subtitle?: string };

export function Select({
  label,
  value,
  options,
  onChange,
  placeholder = "Select an option",
  searchable = false,
  searchPlaceholder = "Search",
  disabled = false,
}: {
  label: string;
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createOverlayStyles(tokens), [tokens]);
  const [visible, setVisible] = useState(false);
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const pendingOption = useRef<string | null>(null);

  const { run: openSelect, busy: opening } = useLockedPress(() => {
    setQuery("");
    setVisible(true);
  });
  const { run: chooseOption, busy: choosing } = useLockedPress(() => {
    const optionValue = pendingOption.current;
    if (optionValue !== null) {
      onChange(optionValue);
      setVisible(false);
    }
  });

  const selectedLabel = options.find((option) => option.value === value)?.label;
  const filteredOptions = useMemo(() => {
    const clean = query.trim().toLocaleLowerCase();
    if (!clean) return options;
    return options.filter(
      (opt) =>
        opt.label.toLocaleLowerCase().includes(clean) ||
        (opt.subtitle?.toLocaleLowerCase().includes(clean) ?? false),
    );
  }, [options, query]);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selectedLabel ?? placeholder}`}
        accessibilityState={{ disabled: disabled || opening, expanded: visible, busy: opening }}
        disabled={disabled || opening}
        onBlur={() => setFocused(false)}
        onFocus={() => setFocused(true)}
        onPress={() => void openSelect()}
        style={({ pressed }) => [
          styles.select,
          pressed && styles.pressed,
          focused && styles.focused,
          disabled && styles.disabled,
        ]}
      >
        <View style={styles.selectCopy}>
          <AppText variant="captionSmall" tone="muted">
            {label}
          </AppText>
          <AppText variant="body" weight="medium" tone={selectedLabel ? "default" : "muted"}>
            {selectedLabel ?? placeholder}
          </AppText>
        </View>
        <Ionicons name="chevron-down" size={20} color={tokens.colors.textMuted} />
      </Pressable>
      <BottomSheet
        visible={visible}
        title={label}
        onClose={() => setVisible(false)}
        scrollable
      >
        <View style={styles.selectSheetBody}>
          {searchable ? (
            <SearchBar
              value={query}
              onChangeText={setQuery}
              onClear={() => setQuery("")}
              placeholder={searchPlaceholder}
              accessibilityLabel={searchPlaceholder}
            />
          ) : null}
          <View accessibilityRole="radiogroup">
            {filteredOptions.map((option, idx) => {
              const selected = option.value === value;
              return (
                <React.Fragment key={option.value}>
                  <Pressable
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected, busy: choosing }}
                    disabled={choosing}
                    onPress={() => {
                      pendingOption.current = option.value;
                      void chooseOption();
                    }}
                    style={({ pressed }) => [
                      styles.selectOption,
                      selected && styles.selectOptionSelected,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <AppText variant="body" weight={selected ? "semibold" : "regular"}>
                        {option.label}
                      </AppText>
                      {option.subtitle ? (
                        <AppText variant="caption" tone="muted">
                          {option.subtitle}
                        </AppText>
                      ) : null}
                    </View>
                    {selected ? (
                      <Ionicons
                        name="checkmark"
                        size={20}
                        color={tokens.darkMode ? tokens.colors.primaryLight : tokens.colors.primary}
                      />
                    ) : null}
                  </Pressable>
                  {idx < filteredOptions.length - 1 ? <Divider /> : null}
                </React.Fragment>
              );
            })}
          </View>
        </View>
      </BottomSheet>
    </>
  );
}

export function Toast({
  message,
  tone = "neutral",
  visible = true,
  style,
}: {
  message: string;
  tone?: "neutral" | "success" | "warning" | "danger";
  visible?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createOverlayStyles(tokens), [tokens]);
  if (!visible || !message) return null;

  const toastBackground = {
    neutral: tokens.colors.text,
    success: tokens.colors.successSoft,
    warning: tokens.colors.warningSoft,
    danger: tokens.colors.dangerSoft,
  }[tone];

  const toastInk = {
    neutral: tokens.colors.background,
    success: tokens.colors.success,
    warning: tokens.colors.warning,
    danger: tokens.colors.danger,
  }[tone];

  const iconName =
    tone === "success"
      ? "checkmark-circle"
      : tone === "danger"
        ? "alert-circle"
        : tone === "warning"
          ? "warning"
          : "information-circle";

  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[
        styles.toast,
        tokens.shadows.floating,
        { backgroundColor: toastBackground },
        style,
      ]}
    >
      <Ionicons name={iconName} size={20} color={toastInk} />
      <AppText
        variant="label"
        weight="medium"
        style={{ flex: 1, color: tone === "neutral" ? tokens.colors.background : tokens.colors.text }}
      >
        {message}
      </AppText>
    </View>
  );
}

const createOverlayStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    modalRoot: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: tokens.spacing.lg,
      backgroundColor: tokens.colors.transparent,
    },
    modalScrim: {
      ...StyleSheet.absoluteFill,
      backgroundColor: tokens.colors.scrim,
    },
    dialog: {
      width: "100%",
      maxWidth: 420,
      gap: tokens.spacing.md,
      padding: tokens.spacing.lg,
      borderRadius: tokens.radii.dialog,
      backgroundColor: tokens.colors.surface,
      borderWidth: 1,
      borderColor: tokens.colors.border,
    },
    dialogCopy: {
      gap: tokens.spacing.xs,
    },
    dialogActions: {
      flexDirection: "row",
      gap: tokens.spacing.sm,
      marginTop: tokens.spacing.xs,
    },
    dialogActionButton: {
      flex: 1,
    },
    sheetRoot: {
      flex: 1,
      justifyContent: "flex-end",
      backgroundColor: tokens.colors.transparent,
    },
    sheet: {
      maxHeight: "90%",
      gap: tokens.spacing.sm,
      paddingHorizontal: tokens.spacing.screen,
      paddingTop: tokens.spacing.xs,
      borderTopLeftRadius: tokens.radii.sheet,
      borderTopRightRadius: tokens.radii.sheet,
      backgroundColor: tokens.colors.surface,
      borderTopWidth: 1,
      borderColor: tokens.colors.border,
    },
    sheetDragArea: {
      gap: tokens.spacing.xs,
    },
    sheetHandle: {
      width: 38,
      height: 4,
      alignSelf: "center",
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.border,
      marginTop: tokens.spacing.xxs,
    },
    sheetHeader: {
      minHeight: tokens.sizes.touchTarget,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: tokens.spacing.md,
    },
    select: {
      minHeight: 58,
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.md,
      paddingHorizontal: tokens.spacing.md,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      borderRadius: tokens.radii.input,
      backgroundColor: tokens.colors.surface,
    },
    selectCopy: {
      flex: 1,
      gap: 2,
    },
    selectSheetBody: {
      gap: tokens.spacing.sm,
      paddingBottom: tokens.spacing.md,
    },
    selectOption: {
      minHeight: tokens.sizes.listRowHeight,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: tokens.spacing.sm,
      paddingVertical: tokens.spacing.xs,
      borderRadius: tokens.radii.inner,
    },
    selectOptionSelected: {
      backgroundColor: tokens.colors.primarySoft,
    },
    toast: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.sm,
      paddingHorizontal: tokens.spacing.md,
      paddingVertical: tokens.spacing.sm,
      borderRadius: tokens.radii.input,
    },
    pressed: {
      opacity: 0.76,
    },
    focused: {
      borderWidth: 1.5,
      borderColor: tokens.colors.primary,
    },
    disabled: {
      opacity: 0.5,
    },
  });
