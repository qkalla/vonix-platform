import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useTokens } from "@/components/ui/useTokens";
import { useSplashEntrance } from "@/components/ui/useSplashEntrance";
import { impactHaptic, ImpactFeedbackStyle } from "@/services/haptics";

/**
 * 60 fps tactile press feedback. The whole animation and the haptic run on the
 * native thread (`useNativeDriver: true`), so scrolling never drops frames.
 */
export function TapScale({
  children,
  onPress,
  onLongPress,
  disabled = false,
  haptic = true,
  scaleTo = 0.97,
  duration = 110,
  accessibilityLabel,
  accessibilityRole = "button",
  accessibilityState,
  style,
  contentStyle,
  hitSlop,
}: {
  children: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  haptic?: boolean;
  scaleTo?: number;
  duration?: number;
  accessibilityLabel?: string;
  accessibilityRole?: "button" | "link" | "tab" | "header";
  accessibilityState?: { selected?: boolean; disabled?: boolean; checked?: boolean };
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  /** Extra touch target padding; compact `+ / -` steppers use this. */
  hitSlop?: number | { top?: number; bottom?: number; left?: number; right?: number };
}) {
  const [scale] = useState(() => new Animated.Value(1));

  // Reuse a single animation handle so rapid presses (steppers) never queue
  // competing timings on the JS thread.
  const animationRef = useRef<Animated.CompositeAnimation | null>(null);

  const animateTo = (toValue: number) => {
    animationRef.current?.stop();
    animationRef.current = Animated.timing(scale, {
      toValue,
      duration,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    animationRef.current.start();
  };

  useEffect(
    () => () => {
      animationRef.current?.stop();
      animationRef.current = null;
    },
    [],
  );

  return (
    <Pressable
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState ?? { disabled }}
      disabled={disabled}
      onLongPress={onLongPress}
      onPress={onPress}
      onPressIn={() => {
        animateTo(scaleTo);
        if (haptic) impactHaptic(ImpactFeedbackStyle.Light);
      }}
      onPressOut={() => animateTo(1)}
      style={style}
      hitSlop={
        disabled
          ? undefined
          : typeof hitSlop === "number"
            ? hitSlop
            : hitSlop ?? { top: 6, bottom: 6, left: 6, right: 6 }
      }
    >
      <Animated.View style={[contentStyle, { transform: [{ scale }] }]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Fire-and-forget scale bump on an `Animated.Value` (native driver). Used by the
 * sticky cart bar so a quantity change reads instantly without re-layout.
 */
export function bumpValue(value: Animated.Value, peak = 1.04, duration = 120) {
  value.stopAnimation(() => {
    Animated.sequence([
      Animated.timing(value, {
        toValue: peak,
        duration,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(value, {
        toValue: 1,
        duration,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start();
  });
}

/** Values produced by the splash choreography, ready to spread into styles. */
export type SplashEntrance = {
  /** 0 until the splash has hidden, then eases to 1 over ~420 ms. */
  progress: Animated.Value;
  /** Fade + slide-up for a section, delayed by `index * 50` ms of the timeline. */
  section: (index: number) => {
    opacity: Animated.AnimatedInterpolation<number>;
    transform: { translateY: Animated.AnimatedInterpolation<number> }[];
  };
  /** Slightly stronger settle (logo). */
  logo: () => {
    opacity: Animated.AnimatedInterpolation<number>;
    transform: { translateY: Animated.AnimatedInterpolation<number> }[];
  };
};

/**
 * Choreographed launch reveal: the logo settles first, the location pill slides
 * up, the search bar follows +80 ms, then the service tiles cascade with a
 * 50 ms stagger. Everything is interpolation over one native-driven value.
 */
export function useChoreographedSplashEntrance(): SplashEntrance {
  const splashHidden = useSplashEntrance();
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!splashHidden) return;
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 420,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [progress, splashHidden]);

  const window = (delayMs: number, risePx = 12) => {
    // 420 ms timeline mapped onto 0..1 of the driven value.
    const start = Math.min(0.99, delayMs / 420);
    const end = Math.min(1, start + 260 / 420);
    return {
      opacity: progress.interpolate({
        inputRange: [0, start, end],
        outputRange: [0, 0, 1],
        extrapolate: "clamp" as const,
      }),
      transform: [
        {
          translateY: progress.interpolate({
            inputRange: [0, start, end],
            outputRange: [risePx, risePx, 0],
            extrapolate: "clamp" as const,
          }),
        },
      ],
    };
  };

  return {
    progress,
    logo: () => window(0, 8),
    section: (index: number) => window(80 + index * 50),
  };
}

/** Inline connection banner used on Home: slides in/out, no layout gap once settled. */
export function InlineOfflineBanner({
  visible,
  message,
  actionLabel,
  onAction,
}: {
  visible: boolean;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const tokens = useTokens();
  const [height] = useState(() => new Animated.Value(visible ? 1 : 0));

  useEffect(() => {
    Animated.timing(height, {
      toValue: visible ? 1 : 0,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [height, visible]);

  return (
    <Animated.View
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      style={{
        overflow: "hidden",
        opacity: height,
        height: height.interpolate({ inputRange: [0, 1], outputRange: [0, 36] }),
      }}
    >
      <View
        style={[
          styles.offlineRow,
          { backgroundColor: tokens.colors.surfaceMuted, borderRadius: tokens.radii.small },
        ]}
      >
        <Ionicons name="cloud-offline-outline" size={16} color={tokens.colors.textMuted} />
        <View style={{ flex: 1 }}>
          <Pill message={message} />
        </View>
        {actionLabel && onAction ? (
          <Pressable onPress={onAction} hitSlop={8}>
            <Pill message={actionLabel} color={tokens.colors.blue} />
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
  );
}

function Pill({ message, color }: { message: string; color?: string }) {
  const tokens = useTokens();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 8 }}>
      <Animated.Text
        numberOfLines={1}
        style={{
          color: color ?? tokens.colors.textMuted,
          fontSize: tokens.typography.captionSmall.fontSize,
          fontFamily: tokens.fonts.medium,
          fontWeight: "500",
        }}
      >
        {message}
      </Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  offlineRow: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
  },
});


