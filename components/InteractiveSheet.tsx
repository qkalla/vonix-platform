import React, { type ReactNode, useEffect, useMemo, useRef } from "react";
import {
  Gesture,
  GestureDetector,
} from "react-native-gesture-handler";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  type ScrollViewProps,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { runOnJS } from "react-native-worklets";
import { Theme } from "@/constants/Theme";
import { impactHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";

type Props = {
  height: number;
  initialSnap?: 0 | 1;
  bottomInset?: number;
  onSnapChange?: (snap: 0 | 1) => void;
  onVisibleHeightChange?: (visibleHeight: number) => void;
  mapInteracting?: boolean;
  /** Visible fraction of `height` at snap 0 (compact) and snap 1 (expanded). */
  visibleFractions?: readonly [number, number];
  handleColor?: string;
  children: ReactNode;
  scrollProps?: ScrollViewProps;
};

const spring = { damping: 25, stiffness: 220, mass: 0.8 };

/* Gesture worklets update shared values on the UI thread. */
/* eslint-disable react-hooks/immutability */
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
  const snapTranslations = useMemo(
    () =>
      visibleFractions
        ? ([
            height * (1 - visibleFractions[0]),
            height * (1 - visibleFractions[1]),
          ] as const)
        : ([height * 0.55, height * 0.15] as const),
    [height, visibleFractions],
  );
  const minimumTranslation = snapTranslations[1];
  const maximumTranslation = snapTranslations[0];
  const initialTranslation = snapTranslations[initialSnap];
  const translateY = useSharedValue(initialTranslation);
  const gestureStart = useSharedValue(initialTranslation);
  const previousHeight = useSharedValue(height);
  const heightReportCounter = useSharedValue(0);
  const previousMapInteracting = useRef(mapInteracting);

  useEffect(() => {
    if (previousHeight.value === height) return;
    const scale = height / Math.max(1, previousHeight.value);
    const nextPosition = Math.max(
      minimumTranslation,
      Math.min(maximumTranslation, translateY.value * scale),
    );
    translateY.value = nextPosition;
    gestureStart.value = nextPosition;
    previousHeight.value = height;
    onVisibleHeightChange?.(height - nextPosition);
  }, [
    gestureStart,
    height,
    maximumTranslation,
    minimumTranslation,
    onVisibleHeightChange,
    previousHeight,
    translateY,
  ]);

  useEffect(() => {
    if (previousMapInteracting.current === mapInteracting) return;
    previousMapInteracting.current = mapInteracting;
    const targetIndex = mapInteracting ? 0 : 1;
    const target = snapTranslations[targetIndex];
    translateY.value = withSpring(target, spring);
    onSnapChange?.(targetIndex);
    onVisibleHeightChange?.(height - target);
  }, [
    height,
    mapInteracting,
    onSnapChange,
    onVisibleHeightChange,
    previousMapInteracting,
    snapTranslations,
    translateY,
  ]);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-8, 8])
        .onStart(() => {
          gestureStart.value = translateY.value;
        })
        .onUpdate((event) => {
          translateY.value = Math.max(
            minimumTranslation,
            Math.min(maximumTranslation, gestureStart.value + event.translationY),
          );
          if (
            onVisibleHeightChange &&
            (heightReportCounter.value += 1) % 4 === 0
          ) {
            runOnJS(onVisibleHeightChange)(height - translateY.value);
          }
        })
        .onEnd((event) => {
          runOnJS(impactHaptic)();
          const projected = Math.max(
            minimumTranslation,
            Math.min(maximumTranslation, translateY.value + event.velocityY * 0.12),
          );
          const currentIndex = snapTranslations.reduce(
            (nearest, candidate, index) =>
              Math.abs(candidate - translateY.value) <
              Math.abs(snapTranslations[nearest] - translateY.value)
                ? index
                : nearest,
            0,
          );
          const directionalIndex =
            Math.abs(event.velocityY) > 450
              ? Math.max(
                  0,
                  Math.min(
                    snapTranslations.length - 1,
                    currentIndex + (event.velocityY > 0 ? -1 : 1),
                  ),
                )
              : null;
          const target =
            directionalIndex === null
              ? snapTranslations.reduce((nearest, candidate) =>
                  Math.abs(candidate - projected) <
                  Math.abs(nearest - projected)
                    ? candidate
                    : nearest,
                )
              : snapTranslations[directionalIndex];
          const targetIndex = snapTranslations.indexOf(target);
          if (targetIndex >= 0 && onSnapChange) {
            runOnJS(onSnapChange)(targetIndex as 0 | 1);
          }
          if (onVisibleHeightChange) {
            runOnJS(onVisibleHeightChange)(height - target);
          }
          translateY.value = withSpring(target, spring);
        }),
    [
      gestureStart,
      maximumTranslation,
      minimumTranslation,
      snapTranslations,
      translateY,
      onSnapChange,
      height,
      heightReportCounter,
      onVisibleHeightChange,
    ],
  );

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  const toggleSnap = () => {
    impactHaptic();
    const currentIndex = snapTranslations.reduce(
      (nearest, candidate, index) =>
        Math.abs(candidate - translateY.value) <
        Math.abs(snapTranslations[nearest] - translateY.value)
          ? index
          : nearest,
      0,
    );
    const target = snapTranslations[Math.min(currentIndex + 1, 1)];
    if (onSnapChange) {
      onSnapChange(Math.min(currentIndex + 1, 1) as 0 | 1);
    }
    onVisibleHeightChange?.(height - target);
    translateY.value = withSpring(target, spring);
  };

  return (
    <Animated.View
      style={[
        styles.sheet,
        { height, bottom: 0 },
        sheetStyle,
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
      <LinearGradient
        pointerEvents="none"
        colors={darkMode
          ? ["rgba(37,99,235,0.14)", "rgba(37,99,235,0.03)", "rgba(37,99,235,0)"]
          : ["rgba(37,99,235,0.10)", "rgba(37,99,235,0.02)", "rgba(37,99,235,0)"]}
        locations={[0, 0.45, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={styles.ambientAccent}
      />
      <View style={styles.sheetTopBar}>
        <GestureDetector gesture={panGesture}>
          <TouchableOpacity
            accessibilityLabel="Drag to resize trip options"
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
        </GestureDetector>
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

const styles = StyleSheet.create({
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 3,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    borderTopWidth: 1,
    borderColor: "rgba(59,130,246,0.24)",
    backgroundColor: "transparent",
    shadowColor: Theme.card.shadowColor,
    shadowOffset: { width: 0, height: -5 },
    shadowOpacity: 0.2,
    shadowRadius: 24,
    elevation: 14,
    overflow: "hidden",
  },
  ambientAccent: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 150,
  },
  handleArea: {
    flex: 1,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  keyboardContent: { flex: 1 },
  sheetTopBar: {
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 3,
    backgroundColor: Theme.colors.border,
  },
  content: {
    paddingHorizontal: 18,
    paddingBottom: 28,
  },
});
