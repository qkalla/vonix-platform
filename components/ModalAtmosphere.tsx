import React from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";

export function ModalAtmosphere() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={styles.scrim} />
      <LinearGradient
        colors={[
          "rgba(37,99,235,0.18)",
          "rgba(37,99,235,0.05)",
          "rgba(2,6,23,0)",
        ]}
        locations={[0, 0.42, 1]}
        start={{ x: 0.12, y: 0 }}
        end={{ x: 0.88, y: 0.82 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(2,6,23,0.84)",
  },
});
