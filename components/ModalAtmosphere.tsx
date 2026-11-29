import React from "react";
import { StyleSheet, View } from "react-native";
import { useTokens } from "@/components/ui/useTokens";

export function ModalAtmosphere() {
  const tokens = useTokens();
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: tokens.colors.scrim }]}
    />
  );
}
