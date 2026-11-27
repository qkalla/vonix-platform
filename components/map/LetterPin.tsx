import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useTokens } from "@/components/ui/useTokens";
import { AppText } from "@/components/ui/primitives";

/**
 * Minimal, legible map pins:
 * - Origin (`A`): pulsing blue dot with a soft ring.
 * - Destination (`B`): rounded dark pin with a blue accent tail.
 * No walking bags, no checkerboard flags.
 */
export const LETTER_PIN_WIDTH = 44;
export const LETTER_PIN_HEIGHT = 56;

export function LetterPin({
  letter,
  kind,
  onPress,
}: {
  letter: "A" | "B";
  kind: "origin" | "destination";
  onPress?: () => void;
}) {
  const tokens = useTokens();
  const isOrigin = kind === "origin";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={letter === "A" ? "Pickup point" : "Drop-off point"}
      disabled={!onPress}
      hitSlop={10}
      onPress={onPress}
      style={styles.wrap}
    >
      {isOrigin ? (
        <View style={styles.originWrap}>
          <View style={[styles.originRing, { borderColor: tokens.colors.blueLight }]} />
          <View style={[styles.originDot, { backgroundColor: tokens.colors.blue }]}>
            <AppText weight="semibold" style={[styles.letter, { color: tokens.colors.onPrimary }]}>
              {letter}
            </AppText>
          </View>
        </View>
      ) : (
        <View style={styles.destWrap}>
          <View style={[styles.destBody, { backgroundColor: tokens.colors.ink }]}>
            <AppText weight="semibold" style={[styles.letter, { color: tokens.colors.background }]}>
              {letter}
            </AppText>
          </View>
          <View style={[styles.destTail, { borderTopColor: tokens.colors.ink }]} />
          <View style={[styles.destGround, { backgroundColor: tokens.colors.blue }]} />
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: LETTER_PIN_WIDTH,
    height: LETTER_PIN_HEIGHT,
    alignItems: "center",
    justifyContent: "flex-end",
  },
  originWrap: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  originRing: {
    position: "absolute",
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    opacity: 0.45,
  },
  originDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  destWrap: { alignItems: "center", justifyContent: "flex-end" },
  destBody: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  destTail: {
    width: 0,
    height: 0,
    borderLeftWidth: 7,
    borderRightWidth: 7,
    borderTopWidth: 9,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    marginTop: -1,
  },
  destGround: { width: 6, height: 3, borderRadius: 2, marginTop: 2, opacity: 0.9 },
  letter: { fontSize: 13, lineHeight: 16 },
});
