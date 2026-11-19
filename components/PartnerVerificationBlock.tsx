import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Theme } from "@/constants/Theme";
import type { PartnerRole } from "@/services/partnerOnboarding";
import { useConnectivity } from "@/services/connectivity";

type Props = {
  role?: PartnerRole | null;
  applicationId?: string | null;
  verificationType?: "identity" | "business";
  offline?: boolean;
};

export function PartnerVerificationBlock({
  role,
  applicationId,
  verificationType = "identity",
  offline = false,
}: Props) {
  const router = useRouter();
  const { retry } = useConnectivity();
  const [retrying, setRetrying] = useState(false);

  const openPathway = (pathway: "online" | "office") => {
    if (verificationType === "business") {
      router.replace({
        pathname: "/restaurant/business-onboarding",
        params: { pathway },
      });
      return;
    }

    router.replace({
      pathname: "/verification",
      params: {
        ...(applicationId ? { applicationId } : {}),
        ...(role ? { role } : {}),
        pathway,
      },
    });
  };

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <ScreenHeader title="Partner access" />
      <View style={styles.content}>
        <View style={styles.icon}>
          <Ionicons
            name="lock-closed-outline"
            size={28}
            color={Theme.colors.blue}
          />
        </View>
        <Text style={styles.title}>
          {offline ? "Vonix connection unavailable" : "Active account required"}
        </Text>
        <Text accessibilityRole="alert" style={styles.message}>
          {offline
            ? "Vonix could not be reached from this device. Check the phone’s network connection and try again."
            : "Active account required. Please complete your identity/business verification to unlock full access to all Vonix services and start receiving orders."}
        </Text>
        {offline ? (
          <TouchableOpacity
            accessibilityRole="button"
            disabled={retrying}
            onPress={async () => {
              setRetrying(true);
              try {
                await retry();
              } finally {
                setRetrying(false);
              }
            }}
            style={styles.primaryButton}
          >
            {retrying ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Ionicons name="refresh-outline" size={19} color="#FFFFFF" />
            )}
            <Text style={styles.primaryLabel}>
              {retrying ? "Reconnecting…" : "Retry connection"}
            </Text>
          </TouchableOpacity>
        ) : (
          <>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => openPathway("online")}
              style={styles.primaryButton}
            >
              <Ionicons name="scan-outline" size={19} color="#FFFFFF" />
              <Text style={styles.primaryLabel}>
                Start Instant In-App Verification
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => openPathway("office")}
              style={styles.secondaryButton}
            >
              <Ionicons
                name="business-outline"
                size={19}
                color={Theme.colors.blue}
              />
              <Text style={styles.secondaryLabel}>
                View In-Office Verification Guide & Account ID
              </Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  content: {
    flex: 1,
    justifyContent: "center",
    padding: 22,
    gap: 16,
  },
  icon: {
    width: 60,
    height: 60,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 19,
    backgroundColor: Theme.colors.blueSoft,
  },
  title: { color: Theme.colors.text, fontSize: 24, fontWeight: "900" },
  message: {
    padding: 16,
    overflow: "hidden",
    borderRadius: 17,
    borderWidth: 1,
    borderColor: Theme.colors.amber,
    backgroundColor: Theme.colors.amberSoft,
    color: Theme.colors.text,
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 21,
  },
  primaryButton: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    paddingHorizontal: 13,
    borderRadius: 16,
    backgroundColor: Theme.colors.blue,
  },
  primaryLabel: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
    textAlign: "center",
  },
  secondaryButton: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    paddingHorizontal: 13,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
  },
  secondaryLabel: {
    flexShrink: 1,
    color: Theme.colors.text,
    fontSize: 12,
    fontWeight: "800",
    textAlign: "center",
  },
});
