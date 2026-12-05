import { StatusBar } from "expo-status-bar";
import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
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

export default function DeleteAccountScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();
  const { replace } = useLockedNavigation();
  const router = useRouter();

  const [me, setMe] = useState<MePayload["user"] | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [permanentOpen, setPermanentOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [otpChannel, setOtpChannel] = useState<"email" | "phone" | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<MePayload>("/auth/me", { retryOnUnauthorized: false })
      .then((payload) => setMe(payload.user ?? null))
      .catch(() => setMe(null));
  }, []);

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

  const handleConfirmDelete = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post("/auth/deactivate", buildReauthBody(), { retryOnUnauthorized: false });
      await performLogout({ deactivate: true });
      setConfirmOpen(false);
      router.replace("/account-deactivated" as never);
    } catch (cause) {
      if (cause instanceof ApiError) {
        if (cause.code === "ACTIVE_ORDERS") {
          setError(tt("ui.deactivate.activeOrders"));
        } else if (cause.code === "REAUTH_REQUIRED") {
          setError(tt("ui.deactivate.reauthRequired"));
        } else {
          setError(tt("ui.deactivate.failed"));
        }
      } else {
        setError(tt("ui.deactivate.failed"));
      }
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
      if (cause instanceof ApiError) {
        if (cause.code === "ACTIVE_ORDERS") {
          setError(tt("ui.deactivate.activeOrders"));
        } else if (cause.code === "REAUTH_REQUIRED") {
          setError(tt("ui.deactivate.reauthRequired"));
        } else {
          setError(tt("ui.permadelete.failed"));
        }
      } else {
        setError(tt("ui.permadelete.failed"));
      }
    } finally {
      setBusy(false);
    }
  };

  const canSubmit = Boolean(password.trim()) || (otpChannel !== null && otpCode.length === 6);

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
            <>
              <OTPInput value={otpCode} onChangeText={setOtpCode} length={6} />
            </>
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
        <View style={styles.actions}>
          <DangerButton
            label={tt("ui.deactivate.confirmButton")}
            fullWidth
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
          disabled: !canSubmit,
          onPress: handleConfirmDelete,
        }}
      >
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
          disabled: !canSubmit,
          onPress: handleConfirmPermanentDelete,
        }}
      >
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
