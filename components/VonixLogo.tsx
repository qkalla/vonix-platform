import { BrandTokens } from "@/constants/tokens";
import { AppText as Text } from "@/components/ui";
import React, { useMemo } from "react";
import { Image, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useTokens } from "@/components/ui/useTokens";
import { useAppTheme } from "@/services/theme";
import { IS_BUSINESS_APP } from "@/services/appVariant";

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
  const businessSource = darkMode ? BUSINESS_LOGO.dark : BUSINESS_LOGO.light;
  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
        },
        businessWrap: {
          paddingBottom: 2,
          alignItems: "center",
          justifyContent: "center",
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
    <View style={styles.container} accessibilityLabel={IS_BUSINESS_APP ? "Vonix Business" : "Vonix"}>
      {IS_BUSINESS_APP ? (
        <View style={styles.businessWrap}>
          <Image
            source={businessSource}
            resizeMode="contain"
            style={{ width: size * 1.15, height: size * 1.15 }}
            accessibilityLabel="Vonix Business"
          />
        </View>
      ) : (
        <Svg
          width={size}
          height={size}
          viewBox="0 0 32 32"
          fill="none"
          accessibilityLabel="Vonix"
        >
          <Path
            d="M5.5 6.5L14.2 25.5C14.8 26.8 17.2 26.8 17.8 25.5L26.5 6.5H21.1L16 18.4L10.9 6.5H5.5Z"
            fill={BrandTokens.logoBlue}
          />
        </Svg>
      )}
      {showWordmark ? (
        <Text style={[styles.wordmark, { fontSize: size * 0.47 }]}>
          VONIX
        </Text>
      ) : null}
    </View>
  );
}
