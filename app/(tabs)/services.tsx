import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import MapContent from "@/components/MapContent";
import NavigateCard from "@/components/NavigateCard";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Theme } from "@/constants/Theme";

export default function Services() {
  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style="auto" />
      <ScreenHeader title="Services" />
      <View style={styles.map}>
        <MapContent />
        <View pointerEvents="none" style={styles.mapBadge}>
          <Ionicons name="navigate" size={15} color={Theme.colors.amber} />
          <Text style={styles.mapBadgeText}>LIVE DISPATCH</Text>
        </View>
      </View>
      <View style={styles.planner}>
        <View style={styles.heading}>
          <Text style={styles.title}>Choose your service</Text>
        </View>
        <NavigateCard />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  map: { flex: 0.75, minHeight: 230 },
  mapBadge: {
    position: "absolute",
    top: 13,
    left: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
  },
  mapBadgeText: {
    color: Theme.colors.text,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1,
  },
  planner: {
    flex: 1.25,
    minHeight: 350,
    borderTopWidth: 1,
    borderColor: Theme.colors.border,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: "hidden",
    backgroundColor: Theme.colors.background,
  },
  heading: { paddingHorizontal: 17, paddingTop: 14, paddingBottom: 3 },
  eyebrow: {
    color: Theme.colors.amber,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.4,
  },
  title: {
    color: Theme.colors.text,
    fontSize: 19,
    fontWeight: "800",
    marginTop: 3,
  },
});
