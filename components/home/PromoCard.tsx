import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback } from "react";
import { Animated, StyleSheet, TouchableOpacity, View } from "react-native";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { impactHaptic } from "@/services/haptics";

type Props = {
  title: string;
  message: string;
  promoCode?: string;
  ctaLabel?: string;
  accent?: string;
  onPress?: () => void;
};

/**
 * Glassmorphic active promo / status card. Renders entirely from props so it
 * never depends on the network and can never abort launch. Subtle border +
 * semi-transparent surface reads as frosted glass on both light and dark
 * surfaces.
 */
export function PromoCard({
  title,
  message,
  promoCode,
  ctaLabel,
  accent,
  onPress,
}: Props) {
  const tokens = useTokens();
  const styles = createStyles(tokens);

  const resolvedAccent = accent ?? tokens.colors.primary;

  const handlePress = useCallback(() => {
    impactHaptic();
    onPress?.();
  }, [onPress]);

  return (
    <TouchableOpacity
      accessibilityLabel={title}
      accessibilityRole="button"
      onPress={onPress ? handlePress : undefined}
      style={[
        styles.card,
        {
          borderColor: tokens.colors.border,
          backgroundColor: tokens.colors.primarySoft,
        },
      ]}
    >
      <Animated.View style={[styles.cardBase, { transform: [{ scale: 1 }] }]}>
        <View style={[styles.icon, { backgroundColor: resolvedAccent + "14" }]}>
          <Ionicons name="gift-outline" size={18} color={resolvedAccent} />
        </View>
        <View style={styles.copy}>
          <Text style={[styles.title, { color: tokens.colors.text }]}>
            {title}
          </Text>
          <Text style={[styles.message, { color: tokens.colors.textMuted }]}>
            {message}
          </Text>
          {promoCode ? (
            <Text style={[styles.promo, { color: resolvedAccent }]}>
              {promoCode}
            </Text>
          ) : null}
        </View>
        {ctaLabel ? (
          <View style={styles.cta}>
            <Text style={[styles.ctaText, { color: resolvedAccent }]}>{ctaLabel}</Text>
          </View>
        ) : null}
      </Animated.View>
    </TouchableOpacity>
  );
}

function createStyles(tokens: DesignTokens) {
  return StyleSheet.create({
    card: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.md,
      padding: tokens.spacing.md,
      borderRadius: tokens.radii.card,
      borderWidth: 1,
      maxHeight: 100,
      ...StyleSheet.flatten({
        shadowColor: tokens.colors.shadow,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06,
        shadowRadius: 10,
        elevation: 3,
      }),
    },
    cardBase: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.md,
    },
    icon: {
      width: 34,
      height: 34,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: tokens.radii.pill,
    },
    copy: { flex: 1, gap: tokens.spacing.xxs },
    title: {
      fontSize: tokens.typography.label.fontSize,
      fontWeight: "600",
    },
    message: {
      fontSize: tokens.typography.captionSmall.fontSize,
      fontWeight: "500",
    },
    promo: {
      marginTop: 2,
      fontSize: tokens.typography.captionSmall.fontSize,
      fontWeight: "800",
      letterSpacing: 0.8,
    },
    cta: { marginLeft: tokens.spacing.sm },
    ctaText: {
      fontSize: tokens.typography.captionSmall.fontSize,
      fontWeight: "700",
    },
  });
}
