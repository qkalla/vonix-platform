import { AppText as Text } from "@/components/ui";
import React, { useEffect, useState } from "react";
import { Redirect, useRouter } from "expo-router";
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PartnerOnboarding } from "@/components/PartnerOnboarding";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { fetchVerificationStatus } from "@/services/biometrics";
import {
  clearPartnerSession,
  getPartnerAccessToken,
  getPartnerApplicationId,
  getPartnerRole,
  getPartnerVerificationStatus,
  persistPartnerVerificationStatus,
  type PartnerRole,
  type VerificationStatus,
} from "@/services/partnerOnboarding";
import { loadDriverActiveTripSnapshot } from "@/services/driverActiveTripStorage";
import { markDestinationReady } from "@/services/startup";

export default function VonixBusinessHome() {
  if (!IS_BUSINESS_APP) return <Redirect href="/(tabs)" />;
  return <PartnerEntry />;
}

type EntryState = "checking" | "sign-in" | "unavailable";

function dashboardPath(role: PartnerRole): string {
  if (role === "restaurant") return "/restaurant";
  if (role === "moped_courier") return "/moped";
  if (role === "retail_shop" || role === "grocery_store") return "/dashboard";
  return "/driver/dashboard";
}

function PartnerEntry() {
  const router = useRouter();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [state, setState] = useState<EntryState>("checking");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const resolveSession = async () => {
      setState("checking");
      setError("");
      try {
        const [token, applicationId, role] = await Promise.all([
          getPartnerAccessToken(),
          getPartnerApplicationId(),
          getPartnerRole(),
        ]);
        if (!active) return;
        if (!token || !applicationId || !role) {
          markDestinationReady();
          setState("sign-in");
          return;
        }

        if (
          role === "ride_driver" ||
          role === "moped_courier" ||
          role === "cargo_driver"
        ) {
          try {
            const activeTrip = await loadDriverActiveTripSnapshot();
            if (activeTrip) {
              markDestinationReady();
              router.replace("/driver/active-dispatch");
              return;
            }
          } catch (cause) {
            console.error("Could not check the saved driver trip.", cause);
          }
        }

        if (
          role === "restaurant" ||
          role === "retail_shop" ||
          role === "grocery_store"
        ) {
          markDestinationReady();
          router.replace("/restaurant/business-onboarding");
          return;
        }

        if (role === "fleet") {
          markDestinationReady();
          router.replace("/fleet");
          return;
        }

        let status: VerificationStatus;
        try {
          const current = await fetchVerificationStatus();
          status = current.status;
          await persistPartnerVerificationStatus(status);
        } catch (cause) {
          const cachedStatus = await getPartnerVerificationStatus();
          if (!cachedStatus) throw cause;
          status = cachedStatus;
          console.warn(
            "Using the saved partner verification state while the API is unavailable.",
            cause,
          );
        }
        if (!active) return;
        markDestinationReady();
        if (status === "approved") {
          router.replace(dashboardPath(role));
        } else {
          router.replace({
            pathname: "/verification",
            params: { applicationId: (await getPartnerApplicationId()) ?? applicationId, role },
          });
        }
      } catch (cause) {
        if (!active) return;
        console.error("Could not restore the partner session.", cause);
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not restore your partner session.",
        );
        markDestinationReady();
        setState("unavailable");
      }
    };
    void resolveSession();
    return () => {
      active = false;
    };
  }, [attempt, router]);

  if (state === "sign-in") return <PartnerOnboarding />;
  if (state === "checking") {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={tokens.colors.blue} />
          <Text style={styles.message}>Restoring your secure partner session…</Text>
        </View>
      </SafeAreaView>
    );
  }
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.center}>
        <Text style={styles.title}>Could not restore your session</Text>
        <Text accessibilityRole="alert" style={styles.message}>
          {error}
        </Text>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => setAttempt((value) => value + 1)}
          style={styles.button}
        >
          <Text style={styles.buttonText}>Try again</Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => {
            void clearPartnerSession()
              .then(() => setState("sign-in"))
              .catch((cause: unknown) => {
                console.error("Could not clear the partner session.", cause);
                setError("Could not safely clear the saved session.");
              });
          }}
          style={styles.secondaryButton}
        >
          <Text style={styles.secondaryButtonText}>Sign in to another account</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.lg,
    padding: tokens.spacing.xl,
  },
  title: {
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle.fontSize,
    lineHeight: tokens.typography.sectionTitle.lineHeight,
    fontWeight: "700",
    textAlign: "center",
  },
  message: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    textAlign: "center",
  },
  button: {
    minHeight: 56,
    minWidth: 180,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
    paddingHorizontal: 20,
  },
  buttonText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  secondaryButton: { minHeight: tokens.sizes.touchTarget, alignItems: "center", justifyContent: "center", paddingHorizontal: tokens.spacing.md },
  secondaryButtonText: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
});
