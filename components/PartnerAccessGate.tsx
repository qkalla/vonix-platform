import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { fetchVerificationStatus } from "@/services/biometrics";
import {
  getPartnerAccessToken,
  getPartnerApplicationId,
  getPartnerRole,
  persistPartnerVerificationStatus,
  type PartnerRole,
} from "@/services/partnerOnboarding";
import { getRestaurantBusinessStatus } from "@/services/restaurant";
import { useConnectivity } from "@/services/connectivity";
import { PartnerVerificationBlock } from "@/components/PartnerVerificationBlock";
import { useAppTheme } from "@/services/theme";

type VerificationRestriction = {
  role: PartnerRole;
  applicationId: string;
  verificationType: "identity" | "business";
};

export function PartnerAccessGate({
  allowedRoles,
  children,
  requireBusinessApproval = allowedRoles.some((role) =>
    ["restaurant", "retail_shop", "grocery_store"].includes(role),
  ),
}: {
  allowedRoles: readonly PartnerRole[];
  children: React.ReactNode;
  requireBusinessApproval?: boolean;
}) {
  const router = useRouter();
  const { darkMode } = useAppTheme();
  const themeColors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(themeColors);
  const { state: connectionState } = useConnectivity();
  const [authorized, setAuthorized] = useState(false);
  const [checking, setChecking] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [restriction, setRestriction] =
    useState<VerificationRestriction | null>(null);

  useEffect(() => {
    if (connectionState === "offline") return;
    let active = true;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    const grantAccess = () => {
      if (!active) return;
      setRestriction(null);
      setAuthorized(true);
    };
    const watchBusinessApproval = (
      role: PartnerRole,
      applicationId: string,
    ) => {
      if (pollTimer) clearInterval(pollTimer);
      setRestriction({
        role,
        applicationId,
        verificationType: "business",
      });
      pollTimer = setInterval(() => {
        void getRestaurantBusinessStatus()
          .then((latest) => {
            if (!active || latest.status !== "approved") return;
            clearInterval(pollTimer);
            grantAccess();
          })
          .catch((cause: unknown) => {
            console.warn(
              "Could not refresh merchant business verification status.",
              cause,
            );
          });
      }, 15_000);
    };
    const authorize = async () => {
      setAuthorized(false);
      setRestriction(null);
      setChecking(true);
      setError("");
      try {
        const [token, applicationId, role] = await Promise.all([
          getPartnerAccessToken(),
          getPartnerApplicationId(),
          getPartnerRole(),
        ]);
        if (!active) return;
        if (!token || !applicationId || !role) {
          router.replace("/driver");
          return;
        }
        if (!allowedRoles.includes(role)) {
          router.replace(
            role === "restaurant"
              ? "/restaurant"
              : role === "moped_courier"
                ? "/moped"
                : role === "retail_shop" || role === "grocery_store"
                  ? "/dashboard"
                  : "/driver/dashboard",
          );
          return;
        }
        const isMerchantRole = [
          "restaurant",
          "retail_shop",
          "grocery_store",
        ].includes(role);
        if (isMerchantRole) {
          if (!requireBusinessApproval) {
            grantAccess();
            return;
          }
          const businessStatus = await getRestaurantBusinessStatus();
          if (!active) return;
          if (businessStatus.status !== "approved") {
            watchBusinessApproval(role, applicationId);
            return;
          }
          grantAccess();
          return;
        }
        const status = await fetchVerificationStatus();
        if (!active) return;
        if (status.status !== "approved") {
          await persistPartnerVerificationStatus(status.status);
          setRestriction({
            role,
            applicationId: status.applicationId,
            verificationType: "identity",
          });
          pollTimer = setInterval(() => {
            void fetchVerificationStatus()
              .then(async (latest) => {
                if (!active || latest.status !== "approved") return;
                await persistPartnerVerificationStatus(latest.status);
                if (
                  ["restaurant", "retail_shop", "grocery_store"].includes(role) &&
                  requireBusinessApproval
                ) {
                  const businessStatus = await getRestaurantBusinessStatus();
                  if (!active) return;
                  if (businessStatus.status !== "approved") {
                    watchBusinessApproval(role, applicationId);
                    return;
                  }
                }
                clearInterval(pollTimer);
                grantAccess();
              })
              .catch((cause: unknown) => {
                console.warn(
                  "Could not refresh the pending partner verification status.",
                  cause,
                );
              });
          }, 15_000);
          return;
        }
        await persistPartnerVerificationStatus(status.status);
        grantAccess();
      } catch (cause) {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : "Could not verify partner access.");
      } finally {
        if (active) setChecking(false);
      }
    };
    void authorize();
    return () => {
      active = false;
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [
    allowedRoles,
    attempt,
    connectionState,
    requireBusinessApproval,
    router,
  ]);

  if (connectionState === "offline") {
    return <PartnerVerificationBlock offline />;
  }
  if (authorized) return <>{children}</>;

  if (restriction) {
    return (
      <PartnerVerificationBlock
        applicationId={restriction.applicationId}
        role={restriction.role}
        verificationType={restriction.verificationType}
      />
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      {checking ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={themeColors.blue} />
          <Text style={styles.message}>Checking partner verification…</Text>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.title}>Access check unavailable</Text>
          <Text accessibilityRole="alert" style={styles.message}>{error}</Text>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => {
              setError("");
              setChecking(true);
              setAttempt((current) => current + 1);
            }}
            style={styles.button}
          >
            <Text style={styles.buttonText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const createStyles = (themeColors: ThemePalette) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: themeColors.background },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 14 },
  title: { color: themeColors.text, fontSize: 19, fontWeight: "700", textAlign: "center" },
  message: { color: themeColors.muted, fontSize: 13, lineHeight: 19, textAlign: "center" },
  button: {
    minHeight: 46,
    paddingHorizontal: 24,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
    backgroundColor: themeColors.blue,
  },
  buttonText: { color: Theme.brand.white, fontSize: 14, fontWeight: "700" },
});
