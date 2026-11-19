import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Theme } from "@/constants/Theme";
import { clearPartnerSession } from "@/services/partnerOnboarding";
import { isBusinessDemoMode } from "@/services/businessDemo";
import { useConnectivity } from "@/services/connectivity";

export function BusinessDemoBanner() {
  const router = useRouter();
  const { state: connectionState } = useConnectivity();
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let mounted = true;
    void isBusinessDemoMode()
      .then((enabled) => {
        if (mounted) setActive(enabled);
      })
      .catch((cause: unknown) => {
        console.error("Could not read Business demo status.", cause);
        if (mounted) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not read demo status.",
          );
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  const exitDemo = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await clearPartnerSession();
      router.replace("/driver");
    } catch (cause) {
      console.error("Could not exit Business demo mode.", cause);
      setError(
        cause instanceof Error ? cause.message : "Could not exit demo mode.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (!active && !error) return null;
  return (
    <View style={styles.container}>
      <View style={styles.icon}>
        <Ionicons name="business-outline" size={16} color={Theme.colors.blue} />
      </View>
      <View style={styles.copy}>
        <Text style={styles.title}>
          {error ? "Demo status unavailable" : "Demo mode"}
        </Text>
        <Text style={styles.subtitle}>
          {error ||
            (connectionState === "offline"
              ? "Live demo account · Vonix server unavailable"
              : "Live demo account · using Vonix server data")}
        </Text>
      </View>
      {active ? (
        <TouchableOpacity
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void exitDemo()}
          style={styles.exit}
        >
          {busy ? (
            <ActivityIndicator size="small" color={Theme.colors.blue} />
          ) : (
            <Text style={styles.exitText}>Exit</Text>
          )}
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 15,
    paddingVertical: 8,
    backgroundColor: Theme.colors.blueSoft,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Theme.colors.border,
  },
  icon: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: Theme.colors.white,
  },
  copy: { flex: 1, gap: 2 },
  title: { color: Theme.colors.text, fontSize: 12, fontWeight: "800" },
  subtitle: { color: Theme.colors.muted, fontSize: 10, lineHeight: 14 },
  exit: {
    minWidth: 50,
    minHeight: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: Theme.colors.white,
  },
  exitText: { color: Theme.colors.blue, fontSize: 12, fontWeight: "800" },
});
