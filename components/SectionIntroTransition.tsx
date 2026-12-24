import { AppText as Text } from "@/components/ui";
import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Image, StyleSheet, View, type ImageSourcePropType } from "react-native";
import type { VonixSection } from "@/constants/sectionArtwork";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useAppTheme } from "@/services/theme";

type Props = {
  children: ReactNode;
  section: VonixSection;
  title: string;
  artwork: ImageSourcePropType;
  onIntroVisibilityChange?: (visible: boolean) => void;
};

const INTRO_DURATION_MS = 950;
const INTRO_FADE_MS = 240;
const completedIntros = new Set<VonixSection>();

export function SectionIntroTransition({
  children,
  section,
  title,
  artwork,
  onIntroVisibilityChange,
}: Props) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [visible, setVisible] = useState(
    () => !completedIntros.has(section),
  );
  const shouldRunIntro = useRef(!completedIntros.has(section));
  const [opacity] = useState(() => new Animated.Value(1));
  const [translateY] = useState(() => new Animated.Value(0));
  const [progress] = useState(() => new Animated.Value(0));

  const onIntroVisibilityChangeRef = useRef(onIntroVisibilityChange);
  onIntroVisibilityChangeRef.current = onIntroVisibilityChange;
  const lastVisible = useRef(visible);
  // Only notify the parent when `visible` actually changes. Calling the
  // callback (a setState in the parent) on every render — which happens
  // because the parent passes an inline arrow with unstable identity — caused
  // an infinite setState loop (ERR-X7HBL8: "Maximum update depth exceeded").
  useEffect(() => {
    if (lastVisible.current === visible) return;
    lastVisible.current = visible;
    onIntroVisibilityChangeRef.current?.(visible);
  }, [visible]);

  useEffect(() => {
    if (!shouldRunIntro.current) return;
    completedIntros.add(section);

    let mounted = true;
    let animation: Animated.CompositeAnimation | null = null;
    const progressAnimation = Animated.timing(progress, {
      toValue: 1,
      duration: INTRO_DURATION_MS - INTRO_FADE_MS,
      useNativeDriver: false,
    });
    progressAnimation.start();
    const timer = setTimeout(() => {
      animation = Animated.parallel([
        Animated.timing(opacity, {
          toValue: 0,
          duration: INTRO_FADE_MS,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: -10,
          duration: INTRO_FADE_MS,
          useNativeDriver: true,
        }),
      ]);
      animation.start(({ finished }) => {
        if (mounted && finished) {
          setVisible(false);
        }
      });
    }, INTRO_DURATION_MS - INTRO_FADE_MS);
    return () => {
      mounted = false;
      clearTimeout(timer);
      progressAnimation.stop();
      animation?.stop();
    };
  }, [opacity, progress, section, translateY]);

  return (
    <View style={styles.root}>
      {children}
      {visible ? (
        <Animated.View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="auto"
          style={[styles.intro, { opacity, transform: [{ translateY }] }]}
        >
          <View style={styles.brandLine}>
            <View style={styles.brandMark} />
            <Text style={styles.brand}>VONIX</Text>
          </View>
          <Image
            accessible={false}
            fadeDuration={0}
            resizeMode="contain"
            source={artwork}
            style={styles.artwork}
          />
          <Text numberOfLines={2} style={styles.title}>
            {title}
          </Text>
          <View style={styles.progressTrack}>
            <Animated.View
              style={[
                styles.progressFill,
                {
                  width: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: ["0%", "100%"],
                  }),
                },
              ]}
            />
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  root: { flex: 1 },
  intro: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 100,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: tokens.spacing.xl,
    backgroundColor: tokens.colors.background,
  },
  brandLine: {
    position: "absolute",
    top: tokens.spacing.xxl + tokens.spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
  },
  brandMark: {
    width: tokens.spacing.xs,
    height: tokens.spacing.xs,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.blue,
  },
  brand: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    letterSpacing: 2,
  },
  artwork: { width: "100%", height: 280, marginBottom: tokens.spacing.lg },
  title: {
    maxWidth: 320,
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle.fontSize,
    lineHeight: tokens.typography.sectionTitle.lineHeight,
    fontWeight: "700",
    letterSpacing: tokens.typography.sectionTitle.letterSpacing,
    textAlign: "center",
  },
  progressTrack: {
    width: 38,
    height: 3,
    marginTop: tokens.spacing.lg,
    borderRadius: 2,
    overflow: "hidden",
    backgroundColor: tokens.colors.soft,
  },
  progressFill: {
    width: "100%",
    height: "100%",
    borderRadius: 2,
    backgroundColor: tokens.colors.blue,
  },
});
