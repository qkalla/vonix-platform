import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import React, { useMemo } from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { VonixLogo } from "@/components/VonixLogo";
import { useTokens } from "@/components/ui/useTokens";

export function HeaderLogo() {
  const router = useRouter();
  const tokens = useTokens();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        touchTarget: {
          minWidth: 44,
          minHeight: 44,
          justifyContent: "center",
          overflow: "visible",
        },
        logo: {
          minHeight: 40,
          flexDirection: "row",
          alignItems: "center",
          overflow: "visible",
        },
        emblem: {
          zIndex: 2,
          width: 32,
          height: 40,
          justifyContent: "center",
          alignItems: "center",
          backgroundColor: "transparent",
        },
        wordmark: {
          overflow: "hidden",
          color: tokens.colors.text,
          fontSize: 13,
          fontWeight: "900",
          letterSpacing: 2.2,
        },
      }),
    [tokens],
  );

  const toggle = () => {
    router.dismissTo("/(tabs)");
  };

  return (
    <TouchableOpacity
      accessibilityLabel="Go to home and expand Vonix logo"
      accessibilityRole="button"
      onPress={toggle}
      style={styles.touchTarget}
    >
      <View style={styles.logo}>
        <View style={styles.emblem}>
          <VonixLogo size={28} showWordmark={false} />
        </View>
        <Text style={styles.wordmark}>VONIX</Text>
      </View>
    </TouchableOpacity>
  );
}
