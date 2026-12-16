import React, { type ReactNode, useCallback, useEffect, useMemo, useRef } from "react";
import {
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  type ScrollViewProps,
} from "react-native";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { impactHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";

type SheetSnap = 0 | 1 | 2;
type SnapFractions =
  | readonly [number, number]
  | readonly [number, number, number];

type Props = {
  height: number;
  initialSnap?: SheetSnap;
  bottomInset?: number;
  onSnapChange?: (snap: SheetSnap) => void;
  onVisibleHeightChange?: (visibleHeight: number) => void;
  mapInteracting?: boolean;
  /** Visible fraction of `height` at each snap, from compact to expanded. */
  visibleFractions?: SnapFractions;
  handleColor?: string;
  children: ReactNode;
  scrollProps?: ScrollViewProps;
};

const spring = { damping: 25, stiffness: 220, mass: 0.8, useNativeDriver: true };

export function InteractiveSheet({
  height,
  initialSnap = 0,
  bottomInset = 0,
  onSnapChange,
  onVisibleHeightChange,
  mapInteracting = false,
  visibleFractions,
  handleColor,
  children,
  scrollProps,
}: Props) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const snapTranslations = useMemo(() => {
    const fractions = visibleFractions ?? [0.35, 0.62, 0.86];
    return fractions.map((fraction) => height * (1 - fraction));
  }, [height, visibleFractions]);
  const safeInitialSnap = Math.min(initialSnap, snapTranslations.length - 1);
  const translateY = useRef(new Animated.Value(snapTranslations[safeInitialSnap])).current;
  const position = useRef(snapTranslations[safeInitialSnap]);
  const activeSnap = useRef(safeInitialSnap);
  const previousHeight = useRef(height);
  const previousMapInteracting = useRef(mapInteracting);
  const visibleHeightReportCount = useRef(0);

  const animateToSnap = useCallback((index: number) => {
    const boundedIndex = Math.max(0, Math.min(snapTranslations.length - 1, index));
    const target = snapTranslations[boundedIndex];
    activeSnap.current = boundedIndex;
    position.current = target;
    Animated.spring(translateY, { ...spring, toValue: target }).start();
    onSnapChange?.(boundedIndex as SheetSnap);
    onVisibleHeightChange?.(height - target);
  }, [
    height,
    onSnapChange,
    onVisibleHeightChange,
    snapTranslations,
    translateY,
  ]);

  useEffect(() => {
    if (previousHeight.current === height) return;
    const scale = height / Math.max(1, previousHeight.current);
    const nextPosition = Math.max(
      snapTranslations[snapTranslations.length - 1],
      Math.min(snapTranslations[0], position.current * scale),
    );
    position.current = nextPosition;
    previousHeight.current = height;
    translateY.setValue(nextPosition);
    onVisibleHeightChange?.(height - nextPosition);
  }, [height, onVisibleHeightChange, snapTranslations, translateY]);

  useEffect(() => {
    if (previousMapInteracting.current === mapInteracting) return;
    previousMapInteracting.current = mapInteracting;
    if (mapInteracting) {
      // Partial hide: tuck the sheet down a little (handle stays visible) so
      // the map opens up without the card fully disappearing.
      const peekPosition = height * 0.82;
      position.current = peekPosition;
      Animated.spring(translateY, { ...spring, toValue: peekPosition }).start();
      onVisibleHeightChange?.(height - peekPosition);
    } else {
      animateToSnap(activeSnap.current);
    }
  }, [animateToSnap, height, mapInteracting, onVisibleHeightChange, translateY]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_event, gestureState) =>
          Math.abs(gestureState.dy) > 4 &&
          Math.abs(gestureState.dy) > Math.abs(gestureState.dx),
        onPanResponderMove: (_event, gestureState) => {
          const nextPosition = Math.max(
            snapTranslations[snapTranslations.length - 1],
            Math.min(
              snapTranslations[0],
              position.current + gestureState.dy,
            ),
          );
          translateY.setValue(nextPosition);
          if (
            onVisibleHeightChange &&
            visibleHeightReportCount.current++ % 4 === 0
          ) {
            onVisibleHeightChange(height - nextPosition);
          }
        },
        onPanResponderRelease: (_event, gestureState) => {
          const currentPosition = Math.max(
            snapTranslations[snapTranslations.length - 1],
            Math.min(
              snapTranslations[0],
              position.current + gestureState.dy,
            ),
          );
          position.current = currentPosition;
          impactHaptic();
          const projected = Math.max(
            snapTranslations[snapTranslations.length - 1],
            Math.min(
              snapTranslations[0],
              currentPosition + gestureState.vy * 110,
            ),
          );
          const nearestIndex = snapTranslations.reduce(
            (nearest, candidate, index) =>
              Math.abs(candidate - projected) <
              Math.abs(snapTranslations[nearest] - projected)
                ? index
                : nearest,
            0,
          );
          const targetIndex =
            Math.abs(gestureState.vy) > 0.55
              ? Math.max(
                  0,
                  Math.min(
                    snapTranslations.length - 1,
                    activeSnap.current + (gestureState.vy > 0 ? -1 : 1),
                  ),
                )
              : nearestIndex;
          animateToSnap(targetIndex);
        },
      }),
    [animateToSnap, height, onVisibleHeightChange, snapTranslations, translateY],
  );

  const toggleSnap = () => {
    impactHaptic();
    animateToSnap(
      activeSnap.current >= snapTranslations.length - 1
        ? 0
        : activeSnap.current + 1,
    );
  };

  return (
    <Animated.View
      style={[
        styles.sheet,
        { height, bottom: 0, transform: [{ translateY }] },
      ]}
    >
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: darkMode
              ? "rgba(10,10,10,0.95)"
              : "rgba(255,255,255,0.95)",
          },
        ]}
      />
      <View style={styles.sheetTopBar}>
        <View
          accessibilityLabel="Drag to resize trip options"
          accessibilityRole="adjustable"
          accessibilityActions={[
            { name: "increment", label: "Expand" },
            { name: "decrement", label: "Collapse" },
          ]}
          onAccessibilityAction={(event) => {
            const direction = event.nativeEvent.actionName === "increment" ? 1 : -1;
            animateToSnap(activeSnap.current + direction);
          }}
          {...panResponder.panHandlers}
          style={styles.handleArea}
        >
          <TouchableOpacity
            accessibilityLabel="Change trip sheet size"
            accessibilityRole="button"
            onPress={toggleSnap}
            style={styles.handleArea}
          >
            <View
              style={[
                styles.handle,
                handleColor ? { backgroundColor: handleColor } : null,
              ]}
            />
          </TouchableOpacity>
        </View>
      </View>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.keyboardContent}
      >
        <ScrollView
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          contentContainerStyle={[
            styles.content,
            { paddingBottom: Math.max(28, bottomInset + 18) },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          onScrollBeginDrag={() => Keyboard.dismiss()}
          {...scrollProps}
        >
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </Animated.View>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 3,
    borderTopLeftRadius: tokens.radii.sheet,
    borderTopRightRadius: tokens.radii.sheet,
    borderTopWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: "transparent",
    shadowColor: tokens.shadows.floating.shadowColor,
    shadowOffset: { width: 0, height: -5 },
    shadowOpacity: 0.12,
    shadowRadius: 20,
    elevation: 14,
    overflow: "hidden",
  },
  handleArea: {
    flex: 1,
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
  },
  keyboardContent: { flex: 1 },
  sheetTopBar: {
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 3,
    backgroundColor: tokens.colors.border,
  },
  content: {
    paddingHorizontal: tokens.spacing.screen,
    paddingBottom: tokens.spacing.xl,
  },
});
