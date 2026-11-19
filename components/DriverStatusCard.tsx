import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import {
  Animated,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Theme } from "@/constants/Theme";
import { useLanguage } from "@/services/language";
import type { Driver } from "@/type";

export function DriverStatusCard({
  driver,
  rematching = false,
}: {
  driver: Driver | null;
  rematching?: boolean;
}) {
  const { t } = useLanguage();
  const [pulse] = useState(() => new Animated.Value(0));
  const matching = driver === null;

  useEffect(() => {
    if (!matching) {
      pulse.stopAnimation();
      pulse.setValue(1);
      return;
    }
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1400,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [matching, pulse]);

  const ringStyle = {
    opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.42, 0] }),
    transform: [
      { scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.55] }) },
    ],
  };

  return (
    <View style={styles.card}>
      <View style={styles.iconContainer}>
        {matching ? (
          <>
            <Animated.View style={[styles.pulseRing, ringStyle]} />
            <Ionicons name="navigate" size={19} color={Theme.colors.blue} />
          </>
        ) : (
          <Ionicons name="person" size={19} color={Theme.colors.blue} />
        )}
      </View>
      <View style={styles.copy}>
        <Text style={styles.title}>
          {matching
            ? rematching
              ? t("booking.searchingAgain")
              : t("radar.title")
            : driver.name}
        </Text>
      </View>
      {matching ? (
        <View style={styles.livePill}>
          <View style={styles.liveDot} />
          <Text style={styles.liveText}>{t("activity.live")}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.surfaces.glass,
    ...Theme.card,
  },
  iconContainer: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: Theme.colors.soft,
  },
  pulseRing: {
    position: "absolute",
    width: 26,
    height: 26,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: Theme.colors.blue,
  },
  copy: { flex: 1, gap: 3 },
  title: { color: Theme.colors.text, fontSize: 12, fontWeight: "800" },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: Theme.colors.successSoft,
  },
  liveDot: { width: 6, height: 6, borderRadius: 4, backgroundColor: "#22C55E" },
  liveText: { color: Theme.colors.success, fontSize: 8, fontWeight: "900" },
});
