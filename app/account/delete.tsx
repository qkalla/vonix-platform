import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  AppText,
  DangerButton,
  Dialog,
  OTPInput,
  PrimaryButton,
  SecondaryButton,
  TextButton,
  TextField,
  TopBar,
  useLockedNavigation,
} from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import { api, ApiError } from "@/services/api";
import { performLogout } from "@/services/logout";
import { requestEmailOtp, requestPhoneOtp } from "@/services/emailAuth";
import type { DesignTokens } from "@/constants/tokens";
import { useAppTheme } from "@/services/theme";

type MePayload = {
  user?: { email?: string | null; phone?: string | null; isGuest?: boolean };
};

type DebtInfo = {
  outstandingDebtAmd: number;
  creditLimitAmd: number;
  debtBlocked: boolean;
  pendingPayoutAmd: number;
  debtStatement: {
    kind: string;
    amountAmd: number;
    reference: string | null;
    createdAt: string;
  }[];
};

type Eligibility = DebtInfo & {
  eligible: boolean;
  activeOrdersCount: number;
  openDisputesCount: number;
  blockers: string[];
};

export default function DeleteAccountScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();
  const { replace } = useLockedNavigation();
  const router = useRouter();

  const [me, setMe] = useState<MePayload["user"] | null>(null);
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [permanentOpen, setPermanentOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [otpChannel, setOtpChannel] = useState<"email" | "phone" | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [legalChecks, setLegalChecks] = useState([false, false, false]);
  const [deleteWord, setDeleteWord] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshEligibility = useCallback(() => {
    api
      .get<Eligibility>("/auth/deletion-eligibility", { retryOnUnauthorized: false })
      .then(setEligibility)
      .catch(() => setEligibility(null));
  }, []);

  useEffect(() => {
    api
      .get<MePayload>("/auth/me", { retryOnUnauthorized: false })
      .then((payload) => setMe(payload.user ?? null))
      .catch(() => setMe(null));
    refreshEligibility();
  }, [refreshEligibility]);

  const identifier =
    otpChannel === "email" ? me?.email : otpChannel === "phone" ? me?.phone : null;

  const sendCode = async () => {
    if (!identifier) return;
    setBusy(true);
    setError(null);
    try {
      if (otpChannel === "email") await requestEmailOtp(identifier);
      else await requestPhoneOtp(identifier);
      setCodeSent(true);
    } catch {
      setError(tt("ui.deactivate.failed"));
    } finally {
      setBusy(false);
    }
  };

  const buildReauthBody = () => {
    const body: Record<string, string> = {};
    if (password.trim()) body.password = password;
    if (otpChannel && otpCode.length === 6) {
      body.otpChannel = otpChannel;
      body.otpCode = otpCode;
    }
    return body;
  };

  const mapError = (cause: unknown, fallback: string) => {
    if (cause instanceof ApiError) {
      if (cause.code === "ACTIVE_ORDERS" || cause.code === "ACTIVE_OPERATIONS_BLOCK_DELETION") {
        return tt("ui.delete.activeOps");
      }
      if (cause.code === "UNSETTLED_DEBT_BLOCKS_DELETION") {
        return tt("ui.delete.unsettledDebt");
      }
      if (cause.code === "PENDING_PAYOUT_BLOCKS_DELETION") {
        return tt("ui.delete.pendingPayout");
      }
      if (cause.code === "REAUTH_REQUIRED") {
        return tt("ui.deactivate.reauthRequired");
      }
    }
    return fallback;
  };

  const handleConfirmDelete = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post("/auth/deactivate", buildReauthBody(), { retryOnUnauthorized: false });
      await performLogout({ deactivate: true });
      setConfirmOpen(false);
      router.replace("/account-deactivated" as never);
    } catch (cause) {
      setError(mapError(cause, tt("ui.deactivate.failed")));
      refreshEligibility();
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPermanentDelete = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post("/auth/delete", buildReauthBody(), { retryOnUnauthorized: false });
      await performLogout({ deactivate: true });
      setPermanentOpen(false);
      router.replace("/(tabs)" as never);
    } catch (cause) {
      setError(mapError(cause, tt("ui.permadelete.failed")));
      refreshEligibility();
    } finally {
      setBusy(false);
    }
  };

  const payDebt = async () => {
    if (!eligibility || eligibility.outstandingDebtAmd <= 0) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(
        "/finance/debt/pay",
        { amountAmd: eligibility.outstandingDebtAmd, method: "CARD" },
        { retryOnUnauthorized: false },
      );
      refreshEligibility();
    } catch {
      setError(tt("ui.deactivate.failed"));
    } finally {
      setBusy(false);
    }
  };

  const canSubmit = Boolean(password.trim()) || (otpChannel !== null && otpCode.length === 6);
  const legalReady = legalChecks.every(Boolean) && deleteWord.trim() === "DELETE";
  const debtBlocking = (eligibility?.outstandingDebtAmd ?? 0) > 0;
  const opsBlocking =
    (eligibility?.activeOrdersCount ?? 0) > 0 || (eligibility?.openDisputesCount ?? 0) > 0;
  const payoutBlocking = (eligibility?.pendingPayoutAmd ?? 0) > 0;

  const blockerNotice = debtBlocking ? (
    <View style={styles.blocker}>
      <AppText variant="body" weight="semibold" tone="danger">
        {tt("ui.debt.owed")}: {eligibility?.outstandingDebtAmd} AMD
      </AppText>
      <AppText variant="caption" tone="muted">
        {tt("ui.delete.unsettledDebt")}
      </AppText>
      {eligibility && eligibility.debtStatement.length > 0 ? (
        <View style={styles.statement}>
          <AppText variant="caption" weight="semibold">
            {tt("ui.debt.statement")}
          </AppText>
          {eligibility.debtStatement.slice(0, 10).map((entry, index) => (
            <View key={`${entry.createdAt}-${index}`} style={styles.statementRow}>
              <AppText variant="caption" tone="muted" style={styles.statementKind}>
                {entry.kind.replaceAll("_", " ")}
              </AppText>
              <AppText variant="caption">{entry.amountAmd} AMD</AppText>
            </View>
          ))}
        </View>
      ) : null}
      <PrimaryButton
        label={`${tt("ui.debt.payNow")} (${eligibility?.outstandingDebtAmd ?? 0} AMD)`}
        fullWidth
        loading={busy}
        onPress={() => void payDebt()}
      />
    </View>
  ) : opsBlocking ? (
    <View style={styles.blocker}>
      <AppText variant="body" tone="danger">
        {tt("ui.delete.activeOps")}
      </AppText>
    </View>
  ) : payoutBlocking ? (
    <View style={styles.blocker}>
      <AppText variant="body" tone="danger">
        {tt("ui.delete.pendingPayout")}: {eligibility?.pendingPayoutAmd} AMD
      </AppText>
    </View>
  ) : null;

  const legalContent = (
    <View style={styles.legal}>
      <AppText variant="body" weight="semibold">
        {tt("ui.delete.legalTitle")}
      </AppText>
      {[
        tt("ui.delete.legal1"),
        tt("ui.delete.legal2"),
        tt("ui.delete.legal3"),
      ].map((text, index) => (
        <Pressable
          key={index}
          style={styles.legalRow}
          onPress={() =>
            setLegalChecks((prev) => prev.map((v, i) => (i === index ? !v : v)))
          }
        >
          <View style={[styles.checkbox, legalChecks[index] && styles.checkboxOn]}>
            {legalChecks[index] ? (
              <AppText variant="caption" tone="onPrimary">
                ✓
              </AppText>
            ) : null}
          </View>
          <AppText variant="caption" tone="muted" style={styles.legalText}>
            {text}
          </AppText>
        </Pressable>
      ))}
      <TextField
        label={tt("ui.delete.typeDelete")}
        value={deleteWord}
        onChangeText={setDeleteWord}
        autoCapitalize="characters"
        placeholder={tt("ui.delete.typeDeletePlaceholder")}
      />
    </View>
  );

  const reauthContent = (
    <View style={styles.reauth}>
      <TextField
        label={tt("ui.deactivate.passwordLabel")}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
      />
      <AppText variant="caption" tone="muted">
        {tt("ui.deactivate.orCode")}
      </AppText>
      <View style={styles.channelRow}>
        {me?.email ? (
          <SecondaryButton
            label={tt("ui.deactivate.useEmail")}
            onPress={() => {
              setOtpChannel("email");
              setOtpCode("");
              setCodeSent(false);
            }}
          />
        ) : null}
        {me?.phone ? (
          <SecondaryButton
            label={tt("ui.deactivate.usePhone")}
            onPress={() => {
              setOtpChannel("phone");
              setOtpCode("");
              setCodeSent(false);
            }}
          />
        ) : null}
      </View>
      {otpChannel && identifier ? (
        <View style={styles.otpBlock}>
          {!codeSent ? (
            <PrimaryButton
              label={tt("ui.deactivate.sendCode")}
              fullWidth
              loading={busy}
              onPress={() => void sendCode()}
            />
          ) : (
            <OTPInput value={otpCode} onChangeText={setOtpCode} length={6} />
          )}
        </View>
      ) : null}
      {error ? (
        <AppText variant="caption" tone="danger">
          {error}
        </AppText>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title={tt("ui.deactivate.title")} fallbackRoute="/(tabs)/account" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.copy}>
          <AppText variant="sectionTitle" weight="semibold">
            {tt("ui.deactivate.headline")}
          </AppText>
          <AppText variant="body" tone="muted">
            {tt("ui.deactivate.body")}
          </AppText>
        </View>
        {blockerNotice}
        {eligibility && eligibility.debtBlocked ? (
          <AppText variant="caption" tone="danger">
            {tt("ui.debt.blocked")}
          </AppText>
        ) : null}
        <View style={styles.actions}>
          <DangerButton
            label={tt("ui.deactivate.confirmButton")}
            fullWidth
            disabled={debtBlocking || opsBlocking || payoutBlocking}
            onPress={() => setConfirmOpen(true)}
          />
          <SecondaryButton
            label={tt("ui.help.chatButton")}
            fullWidth
            onPress={() => replace("/support" as never)}
          />
          <TextButton
            label={tt("ui.permadelete.button")}
            fullWidth
            disabled={debtBlocking || opsBlocking || payoutBlocking}
            onPress={() => {
              setError(null);
              setPermanentOpen(true);
            }}
          />
        </View>
      </ScrollView>

      <Dialog
        visible={confirmOpen}
        title={tt("ui.deactivate.dialogTitle")}
        description={tt("ui.deactivate.dialogBody")}
        onClose={() => setConfirmOpen(false)}
        secondaryAction={{
          label: tt("ui.common.cancel"),
          onPress: () => setConfirmOpen(false),
        }}
        primaryAction={{
          label: tt("ui.deactivate.submit"),
          tone: "danger",
          loading: busy,
          disabled: !canSubmit || !legalReady,
          onPress: handleConfirmDelete,
        }}
      >
        {legalContent}
        {reauthContent}
      </Dialog>

      <Dialog
        visible={permanentOpen}
        title={tt("ui.permadelete.dialogTitle")}
        description={tt("ui.permadelete.dialogBody")}
        onClose={() => setPermanentOpen(false)}
        secondaryAction={{
          label: tt("ui.common.cancel"),
          onPress: () => setPermanentOpen(false),
        }}
        primaryAction={{
          label: tt("ui.permadelete.submit"),
          tone: "danger",
          loading: busy,
          disabled: !canSubmit || !legalReady,
          onPress: handleConfirmPermanentDelete,
        }}
      >
        {legalContent}
        {reauthContent}
      </Dialog>
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: tokens.colors.background,
    },
    content: {
      paddingHorizontal: tokens.spacing.screen,
      paddingTop: tokens.spacing.lg,
      paddingBottom: tokens.spacing.xxl,
      gap: tokens.spacing.xl,
    },
    copy: {
      gap: tokens.spacing.sm,
    },
    actions: {
      gap: tokens.spacing.sm,
    },
    blocker: {
      gap: tokens.spacing.sm,
      padding: tokens.spacing.md,
      borderRadius: tokens.radii.card,
      backgroundColor: tokens.colors.surface,
    },
    statement: {
      gap: tokens.spacing.xs,
    },
    statementRow: {
      flexDirection: "row",
      justifyContent: "space-between",
    },
    statementKind: {
      flex: 1,
      marginRight: tokens.spacing.sm,
    },
    legal: {
      gap: tokens.spacing.sm,
      marginTop: tokens.spacing.sm,
    },
    legalRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: tokens.spacing.sm,
    },
    checkbox: {
      width: 20,
      height: 20,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 1,
    },
    checkboxOn: {
      backgroundColor: tokens.colors.primary,
      borderColor: tokens.colors.primary,
    },
    legalText: {
      flex: 1,
    },
    reauth: {
      gap: tokens.spacing.sm,
      marginTop: tokens.spacing.sm,
    },
    channelRow: {
      flexDirection: "row",
      gap: tokens.spacing.sm,
    },
    otpBlock: {
      gap: tokens.spacing.sm,
    },
  });
