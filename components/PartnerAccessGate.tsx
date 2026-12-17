import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { AppText } from "@/components/ui/primitives";
import { PrimaryButton } from "@/components/ui/buttons";
import { ErrorState } from "@/components/ui/navigationChrome";
import { useTokens } from "@/components/ui/useTokens";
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
import { useLanguage } from "@/services/language";
import type { DesignTokens } from "@/constants/tokens";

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
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const { t } = useLanguage();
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
            role === "fleet"
              ? "/fleet"
              : role === "restaurant"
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
        if (role === "fleet") {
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
        setError(
          cause instanceof Error
            ? cause.message
            : t("landing.verificationError"),
        );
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
    t,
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
          <ActivityIndicator size="large" color={tokens.colors.textMuted} />
          <AppText variant="bodyCompact" tone="muted">
            {t("landing.checkingVerification")}
          </AppText>
        </View>
      ) : error ? (
        <ErrorState
          title={t("landing.accessCheckUnavailable")}
          description={error}
          onRetry={() => {
            setError("");
            setChecking(true);
            setAttempt((current) => current + 1);
          }}
          retryLabel={t("landing.tryAgain")}
        />
      ) : null}
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: tokens.colors.background },
    center: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: tokens.spacing.lg,
      gap: tokens.spacing.md,
    },
  });
