import { AppText as Text } from "@/components/ui";
import React, { useMemo } from "react";
import { Image, StyleSheet, View } from "react-native";
import { useTokens } from "@/components/ui/useTokens";
import { useAppTheme } from "@/services/theme";
import { IS_BUSINESS_APP } from "@/services/appVariant";

const CONSUMER_LOGO = require("@/assets/images/LOGOVONIX.jpeg");
const BUSINESS_LOGO = {
  light: require("@/assets/images/business-logo-light.png"),
  dark: require("@/assets/images/business-logo-dark.png"),
};

type VonixLogoProps = {
  size?: number;
  showWordmark?: boolean;
};

export function VonixLogo({ size = 36, showWordmark = true }: VonixLogoProps) {
  const tokens = useTokens();
  const { darkMode } = useAppTheme();
  const logoSource = IS_BUSINESS_APP
    ? darkMode
      ? BUSINESS_LOGO.dark
      : BUSINESS_LOGO.light
    : CONSUMER_LOGO;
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
        source={logoSource}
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
