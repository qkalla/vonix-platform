import { AppText as Text } from "@/components/ui";
import React, { useMemo } from "react";
import { Image, StyleSheet, View } from "react-native";
import { useTokens } from "@/components/ui/useTokens";
import { IS_BUSINESS_APP } from "@/services/appVariant";

const LOGO_SOURCE = IS_BUSINESS_APP
  ? require("@/assets/images/LOGOBUSSINES.png")
  : require("@/assets/images/LOGOVONIX.jpeg");

type VonixLogoProps = {
  size?: number;
  showWordmark?: boolean;
};

export function VonixLogo({ size = 36, showWordmark = true }: VonixLogoProps) {
  const tokens = useTokens();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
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
      <Image
        source={LOGO_SOURCE}
        resizeMode="contain"
        style={{ width: size * 1.15, height: size * 1.15 }}
        accessibilityLabel={IS_BUSINESS_APP ? "Vonix Business" : "Vonix"}
      />
      {showWordmark ? (
        <Text style={[styles.wordmark, { fontSize: size * 0.47 }]}>
          VONIX
        </Text>
      ) : null}
    </View>
  );
}
