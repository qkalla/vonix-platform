import { AppText as Text } from "@/components/ui";
import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { useTokens } from "@/components/ui/useTokens";

type VonixLogoProps = {
  size?: number;
  showWordmark?: boolean;
};

export function VonixLogo({ size = 36, showWordmark = true }: VonixLogoProps) {
  const strokeWidth = Math.max(4, size * 0.15);
  const tokens = useTokens();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
        },
        mark: {
          alignItems: "center",
          justifyContent: "center",
          shadowColor: tokens.colors.primary,
          shadowOffset: { width: 0, height: 0 },
          shadowOpacity: 0.75,
          elevation: 10,
        },
        arm: {
          position: "absolute",
          borderRadius: 99,
          backgroundColor: tokens.colors.primary,
        },
        core: {
          position: "absolute",
          borderRadius: 99,
          backgroundColor: tokens.colors.primary,
          shadowColor: tokens.colors.primary,
          shadowOpacity: 0.9,
          shadowRadius: 7,
          elevation: 6,
        },
        wordmark: {
          color: tokens.colors.text,
          fontWeight: "900",
          letterSpacing: 2.8,
        },
      }),
    [tokens],
  );

  return (
    <View style={styles.container} accessibilityLabel="Vonix">
      <View
        style={[
          styles.mark,
          {
            width: size,
            height: size,
            shadowRadius: size * 0.34,
          },
        ]}
      >
        <View
          style={[
            styles.arm,
            {
              width: strokeWidth,
              height: size * 0.72,
              left: size * 0.23,
              top: size * 0.09,
              transform: [{ rotate: "-25deg" }],
            },
          ]}
        />
        <View
          style={[
            styles.arm,
            {
              width: strokeWidth,
              height: size * 0.72,
              right: size * 0.23,
              top: size * 0.09,
              transform: [{ rotate: "25deg" }],
            },
          ]}
        />
        <View
          style={[
            styles.core,
            {
              width: size * 0.13,
              height: size * 0.13,
              bottom: size * 0.14,
            },
          ]}
        />
      </View>
      {showWordmark ? (
        <Text style={[styles.wordmark, { fontSize: size * 0.47 }]}>
          VONIX
        </Text>
      ) : null}
    </View>
  );
}
