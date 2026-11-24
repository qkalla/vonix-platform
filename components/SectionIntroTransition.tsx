import { AppText as Text } from "@/components/ui";
import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Image, StyleSheet, View, type ImageSourcePropType } from "react-native";
import type { VonixSection } from "@/constants/sectionArtwork";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { useAppTheme } from "@/services/theme";

type Props = {
  children: ReactNode;
  section: VonixSection;
  title: string;
  artwork: ImageSourcePropType;
  onIntroVisibilityChange?: (visible: boolean) => void;
};

const INTRO_DURATION_MS = 3000;
const INTRO_FADE_MS = 300;
const completedIntros = new Set<VonixSection>();

export function SectionIntroTransition({
  children,
  section,
  title,
  artwork,
  onIntroVisibilityChange,
}: Props) {
  const { darkMode } = useAppTheme();
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
  const [visible, setVisible] = useState(
    () => !completedIntros.has(section),
  );
  const shouldRunIntro = useRef(!completedIntros.has(section));
  const [opacity] = useState(() => new Animated.Value(1));
  const [translateY] = useState(() => new Animated.Value(0));
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    onIntroVisibilityChange?.(visible);
  }, [onIntroVisibilityChange, visible]);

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

const createStyles = (colors: ThemePalette) => StyleSheet.create({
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
    paddingHorizontal: Theme.spacing.xl,
    backgroundColor: colors.background,
  },
  brandLine: {
    position: "absolute",
    top: Theme.spacing.xxl + Theme.spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xs,
  },
  brandMark: {
    width: Theme.spacing.xs,
    height: Theme.spacing.xs,
    borderRadius: Theme.radii.pill,
    backgroundColor: colors.blue,
  },
  brand: {
    color: colors.muted,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
    letterSpacing: 2,
  },
  artwork: { width: "100%", height: 280, marginBottom: Theme.spacing.lg },
  title: {
    maxWidth: 320,
    color: colors.text,
    fontSize: Theme.typography.heading.fontSize,
    lineHeight: Theme.typography.heading.lineHeight,
    fontWeight: "700",
    letterSpacing: Theme.typography.heading.letterSpacing,
    textAlign: "center",
  },
  progressTrack: {
    width: 38,
    height: 3,
    marginTop: Theme.spacing.lg,
    borderRadius: 2,
    overflow: "hidden",
    backgroundColor: colors.soft,
  },
  progressFill: {
    width: "100%",
    height: "100%",
    borderRadius: 2,
    backgroundColor: colors.blue,
  },
});
