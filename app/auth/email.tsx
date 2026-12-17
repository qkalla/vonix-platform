import { useLocalSearchParams, useRouter } from "expo-router";
import { usePreventRemove } from "expo-router/build/react-navigation/core/usePreventRemove";
import {
  AppText as Text,
  Dialog,
  OTPInput,
  PrimaryButton,
  SecondaryButton,
  TextField,
  Toast,
} from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { ScreenHeader } from "@/components/ScreenHeader";
import { CancelRegistrationDialog } from "@/components/CancelRegistrationDialog";
import { useUiText } from "@/components/ui/i18n";
import { selectionHaptic } from "@/services/haptics";
import { ApiError } from "@/services/api";
import { isValidE164Phone, normalizePhoneInput } from "@/services/phoneNumber";
import {
  loginWithPassword,
  registerEmailAccount,
  requestEmailOtp,
  resendRegistrationEmail,
  resetPasswordWithOtp,
  verifyEmailOtp,
  verifyRegistrationEmail,
} from "@/services/emailAuth";

type EmailAuthStep =
  | "signIn"
  | "register"
  | "forgotPassword"
  | "verifyCode"
  | "resetPassword";

const CODE_LENGTH = 6;

export default function EmailAuthScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ step?: string }>();
  const tokens = useTokens();
  const { tt: t } = useUiText();
  const styles = createStyles(tokens);
  const [step, setStep] = useState<EmailAuthStep>(() =>
    params.step === "register" || params.step === "forgotPassword"
      ? params.step
      : "signIn",
  );
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: "success" | "danger" } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [countdown, setCountdown] = useState(0);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [promoCode, setPromoCode] = useState("");

  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [confirmPasswordError, setConfirmPasswordError] = useState("");
  const [codeError, setCodeError] = useState("");
  const [nameError, setNameError] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [promoCodeError, setPromoCodeError] = useState("");

  const [cancelDialogVisible, setCancelDialogVisible] = useState(false);
  const [errorDialog, setErrorDialog] = useState<string | null>(null);

  const verifyTargetRef = useRef<{ email: string; action: "signIn" | "register" | "reset" } | null>(null);
  const pendingRegistrationRef = useRef<{ token: string; challengeId?: string; promoCode?: string } | null>(null);

  const hasRegistrationData =
    step === "register"
      ? Boolean(name.trim() || email.trim() || phone.trim() || password || confirmPassword)
      : step === "verifyCode" && verifyTargetRef.current?.action === "register";

  const confirmCancelRegistration = useCallback(() => {
    setCancelDialogVisible(false);
    setName("");
    setEmail("");
    setPhone("");
    setPassword("");
    setConfirmPassword("");
    setCode("");
    setStep("signIn");
    verifyTargetRef.current = null;
    pendingRegistrationRef.current = null;
    setTimeout(() => {
      if (router.canGoBack()) router.back();
      else router.replace("/(tabs)");
    }, 0);
  }, [router]);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (countdown <= 0) return undefined;
    const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  const showToast = (message: string, tone: "success" | "danger" = "success") => {
    if (tone === "danger") {
      setErrorDialog(message);
      return;
    }
    setToast({ message, tone });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3800);
  };

  const validateEmail = (value: string) => {
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
    setEmailError(valid ? "" : t("auth.emailInvalid"));
    return valid;
  };

  const validatePassword = (value: string) => {
    const minLength = 12;
    const hasUpper = /[A-Z]/.test(value);
    const hasLower = /[a-z]/.test(value);
    const hasNumber = /\d/.test(value);
    const valid = value.length >= minLength && hasUpper && hasLower && hasNumber;
    setPasswordError(valid ? "" : t("auth.passwordRequirements"));
    return valid;
  };

  const validateConfirmPassword = (value: string) => {
    const valid = value === password && value.length > 0;
    setConfirmPasswordError(valid ? "" : t("auth.passwordMismatch"));
    return valid;
  };

  const validateName = (value: string) => {
    const valid = value.trim().length >= 2;
    setNameError(valid ? "" : t("auth.nameRequired"));
    return valid;
  };

  const validatePhone = (value: string) => {
    const valid = isValidE164Phone(normalizePhoneInput(value));
    setPhoneError(valid ? "" : t("auth.phoneInvalid"));
    return valid;
  };

  const validatePromoCode = (value: string) => {
    const trimmed = value.trim().toUpperCase().replaceAll(" ", "");
    const valid = trimmed.length === 0 || /^[A-Z0-9]{4,20}$/.test(trimmed);
    setPromoCodeError(valid ? "" : t("auth.promoCodeInvalid"));
    return valid;
  };

  const validateCode = (value: string) => {
    const valid = /^\d{6}$/.test(value);
    setCodeError(valid ? "" : t("auth.codeInvalid"));
    return valid;
  };

  const goBack = useCallback(() => {
    selectionHaptic();
    switch (step) {
      case "signIn":
      case "register":
      case "forgotPassword":
        router.back();
        break;
      case "verifyCode":
        if (verifyTargetRef.current?.action === "register") setStep("register");
        else if (verifyTargetRef.current?.action === "reset") setStep("forgotPassword");
        else setStep("signIn");
        break;
      case "resetPassword":
        setStep("verifyCode");
        break;
    }
  }, [router, step]);

  const requestExit = useCallback(() => {
    if (hasRegistrationData) {
      selectionHaptic();
      setCancelDialogVisible(true);
      return;
    }
    goBack();
  }, [goBack, hasRegistrationData]);

  usePreventRemove(hasRegistrationData, requestExit);

  const splitName = () => {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    return {
      firstName: parts[0] ?? "",
      lastName: parts.slice(1).join(" ") || parts[0] || "",
    };
  };

  const errorCode = (cause: unknown) =>
    cause instanceof ApiError ? cause.code : undefined;

  const handleSignIn = async () => {
    if (!validateEmail(email) || !password) return;
    setLoading(true);
    try {
      await loginWithPassword(email, password);
      router.replace("/(tabs)");
    } catch (cause) {
      const code = errorCode(cause);
      if (code === "ACCOUNT_DEACTIVATED" || code === "ACCOUNT_SUSPENDED") {
        router.replace("/account-deactivated" as never);
        return;
      }
      showToast(
        code === "ACCOUNT_NOT_VERIFIED" ? t("auth.accountNotVerified") : t("auth.signInFailed"),
        "danger",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    if (
      !validateName(name) ||
      !validateEmail(email) ||
      !validatePhone(phone) ||
      !validatePassword(password) ||
      !validateConfirmPassword(confirmPassword) ||
      !validatePromoCode(promoCode)
    )
      return;
    setLoading(true);
    try {
      const { firstName, lastName } = splitName();
      const pending = await registerEmailAccount({
        email,
        password,
        firstName,
        lastName,
        phone: normalizePhoneInput(phone),
        promoCode: promoCode.trim().toUpperCase() || undefined,
      });
      pendingRegistrationRef.current = {
        token: pending.registrationToken,
        challengeId: pending.challengeId,
        promoCode: promoCode.trim().toUpperCase() || undefined,
      };
      verifyTargetRef.current = { email, action: "register" };
      setStep("verifyCode");
      setCode("");
      setCountdown(60);
      if (!pending.challengeId) {
        showToast(t("auth.verificationCodeSent"));
      }
    } catch (cause) {
      if (errorCode(cause) === "ACCOUNT_DEACTIVATED" || errorCode(cause) === "ACCOUNT_SUSPENDED") {
        router.replace("/account-deactivated" as never);
        return;
      }
      showToast(t("auth.registerFailed"), "danger");
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!validateEmail(email)) return;
    setLoading(true);
    try {
      await requestEmailOtp(email);
      verifyTargetRef.current = { email, action: "reset" };
      setStep("verifyCode");
      setCode("");
      setCountdown(60);
      showToast(t("auth.verificationCodeSent"));
    } catch {
      showToast(t("auth.resetFailed"), "danger");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyCode = async () => {
    if (!validateCode(code) || !verifyTargetRef.current) return;
    setLoading(true);
    try {
      if (verifyTargetRef.current.action === "reset") {
        setStep("resetPassword");
        setPassword("");
        setConfirmPassword("");
      } else if (verifyTargetRef.current.action === "register") {
        const pending = pendingRegistrationRef.current;
        if (!pending?.challengeId) {
          throw new Error("Registration pending token missing.");
        }
        await verifyRegistrationEmail(pending.token, pending.challengeId, code);
        // Email verified — hand off to Firebase phone verification for the
        // number captured at registration (login requires both verified).
        const e164 = normalizePhoneInput(phone);
        if (isValidE164Phone(e164)) {
          showToast(t("auth.verifyPhoneToFinish"));
          router.push({
            pathname: "/whatsapp-otp",
            params: { phone: e164, registrationToken: pending.token },
          });
        } else {
          // No phone on the registration — legacy path signs in directly.
          await loginWithPassword(verifyTargetRef.current.email, password);
          router.replace("/(tabs)");
        }
      } else {
        await verifyEmailOtp(verifyTargetRef.current.email, code);
        await loginWithPassword(verifyTargetRef.current.email, password);
        router.replace("/(tabs)");
      }
    } catch (cause) {
      const backendMessage =
        cause instanceof ApiError && cause.code !== "INVALID_OTP" && cause.message
          ? cause.message
          : "";
      const mapped =
        backendMessage ||
        (errorCode(cause) === "INVALID_OTP" ? t("auth.codeInvalid") : t("auth.signInFailed"));
      showToast(mapped, "danger");
      setCode("");
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!validatePassword(password) || !validateConfirmPassword(confirmPassword) || !verifyTargetRef.current) return;
    setLoading(true);
    try {
      await resetPasswordWithOtp(verifyTargetRef.current.email, code, password);
      showToast(t("auth.passwordResetDone"));
      setStep("signIn");
      setPassword("");
      setConfirmPassword("");
      setCode("");
    } catch (cause) {
      const mapped =
        errorCode(cause) === "INVALID_OTP" ? t("auth.codeInvalid") : t("auth.resetFailed");
      showToast(mapped, "danger");
      if (errorCode(cause) === "INVALID_OTP") setStep("verifyCode");
    } finally {
      setLoading(false);
    }
  };

  const resendCode = async () => {
    if (countdown > 0 || !verifyTargetRef.current) return;
    setLoading(true);
    try {
      if (
        verifyTargetRef.current?.action === "register" &&
        pendingRegistrationRef.current
      ) {
        const resent = await resendRegistrationEmail(
          pendingRegistrationRef.current.token,
        );
        if (resent.challengeId) {
          pendingRegistrationRef.current = {
            token: pendingRegistrationRef.current.token,
            challengeId: resent.challengeId,
          };
        }
      } else {
        await requestEmailOtp(verifyTargetRef.current.email);
      }
      setCountdown(60);
      setCode("");
      showToast(t("auth.verificationCodeSent"));
    } catch {
      showToast(t("auth.resendFailed"), "danger");
    } finally {
      setLoading(false);
    }
  };

  const getStepTitle = () => {
    switch (step) {
      case "signIn": return t("auth.signInTitle");
      case "register": return t("auth.registerTitle");
      case "forgotPassword": return t("auth.forgotPasswordTitle");
      case "verifyCode": return t("auth.verifyCodeTitle");
      case "resetPassword": return t("auth.resetPasswordTitle");
    }
  };

  const getStepSubtitle = () => {
    switch (step) {
      case "signIn": return t("auth.signInSubtitle");
      case "register": return t("auth.registerSubtitle");
      case "forgotPassword": return t("auth.forgotPasswordSubtitle");
      case "verifyCode": return t("auth.verifyCodeSubtitle").replace("{email}", verifyTargetRef.current?.email ?? "");
      case "resetPassword": return t("auth.resetPasswordSubtitle");
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenHeader title={getStepTitle()} onClose={requestExit} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.subtitle}>{getStepSubtitle()}</Text>

          {step === "signIn" && (
            <View style={styles.card}>
              <TextField
                label={t("auth.email")}
                value={email}
                onChangeText={(value) => {
                  setEmail(value);
                  validateEmail(value);
                }}
                error={emailError}
                keyboardType="email-address"
                autoComplete="email"
                autoCapitalize="none"
                placeholder={t("auth.emailPlaceholder")}
              />
              <TextField
                label={t("auth.password")}
                value={password}
                onChangeText={(value) => {
                  setPassword(value);
                  setPasswordError("");
                }}
                error={passwordError}
                secureTextEntry={!showPassword}
                showPasswordToggle
                autoComplete="current-password"
                placeholder={t("auth.passwordPlaceholder")}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  selectionHaptic();
                  setStep("forgotPassword");
                  setEmail("");
                }}
                style={styles.forgotButton}
              >
                <Text style={styles.forgotText}>{t("auth.forgotPassword")}</Text>
              </Pressable>
              <PrimaryButton
                fullWidth
                loading={loading}
                label={t("auth.signIn")}
                onPress={handleSignIn}
              />
              <SecondaryButton
                fullWidth
                label={t("auth.createAccount")}
                onPress={() => {
                  selectionHaptic();
                  setStep("register");
                }}
              />
            </View>
          )}

          {step === "register" && (
            <View style={styles.card}>
              <TextField
                label={t("auth.fullName")}
                value={name}
                onChangeText={(value) => {
                  setName(value);
                  validateName(value);
                }}
                error={nameError}
                autoCapitalize="words"
                autoComplete="name"
                placeholder={t("auth.fullNamePlaceholder")}
              />
              <TextField
                label={t("auth.email")}
                value={email}
                onChangeText={(value) => {
                  setEmail(value);
                  validateEmail(value);
                }}
                error={emailError}
                keyboardType="email-address"
                autoComplete="email"
                autoCapitalize="none"
                placeholder={t("auth.emailPlaceholder")}
              />
              <TextField
                label={t("auth.phoneNumber")}
                value={phone}
                onChangeText={(value) => {
                  setPhone(normalizePhoneInput(value));
                  validatePhone(value);
                }}
                error={phoneError}
                keyboardType="phone-pad"
                autoComplete="tel"
                maxLength={16}
                placeholder={t("auth.phonePlaceholder")}
              />
              <TextField
                label={t("auth.password")}
                value={password}
                onChangeText={(value) => {
                  setPassword(value);
                  validatePassword(value);
                }}
                error={passwordError}
                secureTextEntry={!showPassword}
                showPasswordToggle
                autoComplete="new-password"
                placeholder={t("auth.passwordPlaceholder")}
              />
              <TextField
                label={t("auth.confirmPassword")}
                value={confirmPassword}
                onChangeText={(value) => {
                  setConfirmPassword(value);
                  validateConfirmPassword(value);
                }}
                error={confirmPasswordError}
                secureTextEntry={!showConfirmPassword}
                showPasswordToggle
                autoComplete="new-password"
                placeholder={t("auth.confirmPasswordPlaceholder")}
              />
              <TextField
                label={t("auth.promoCode")}
                value={promoCode}
                onChangeText={(value) => {
                  setPromoCode(value.toUpperCase().replaceAll(" ", ""));
                  validatePromoCode(value);
                }}
                error={promoCodeError}
                autoComplete="off"
                autoCapitalize="characters"
                placeholder={t("auth.promoCodePlaceholder")}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  selectionHaptic();
                  router.push("/account/legal");
                }}
                style={styles.termsButton}
              >
                <Text style={styles.termsText}>
                  {t("auth.termsPrefix")} <Text style={styles.termsLink}>{t("auth.termsOfService")}</Text> {t("auth.termsAnd")} <Text style={styles.termsLink}>{t("auth.privacyPolicy")}</Text>
                </Text>
              </Pressable>
              <PrimaryButton
                fullWidth
                loading={loading}
                label={t("auth.createAccount")}
                onPress={handleRegister}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  selectionHaptic();
                  setStep("signIn");
                }}
                style={styles.switchButton}
              >
                <Text style={styles.switchText}>
                  {t("auth.hasAccount")} <Text style={styles.switchLink}>{t("auth.signIn")}</Text>
                </Text>
              </Pressable>
            </View>
          )}

          {step === "forgotPassword" && (
            <View style={styles.card}>
              <TextField
                label={t("auth.email")}
                value={email}
                onChangeText={(value) => {
                  setEmail(value);
                  validateEmail(value);
                }}
                error={emailError}
                keyboardType="email-address"
                autoComplete="email"
                autoCapitalize="none"
                placeholder={t("auth.emailPlaceholder")}
              />
              <PrimaryButton
                fullWidth
                loading={loading}
                label={t("auth.sendResetCode")}
                onPress={handleForgotPassword}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  selectionHaptic();
                  setStep("signIn");
                }}
                style={styles.switchButton}
              >
                <Text style={styles.switchText}>
                  {t("auth.rememberPassword")} <Text style={styles.switchLink}>{t("auth.signIn")}</Text>
                </Text>
              </Pressable>
            </View>
          )}

          {step === "verifyCode" && (
            <View style={styles.card}>
              <OTPInput
                value={code}
                onChangeText={(value) => {
                  setCode(value);
                  validateCode(value);
                }}
                length={CODE_LENGTH}
                error={codeError || undefined}
                accessibilityLabel={t("auth.verificationCode")}
              />
              <PrimaryButton
                fullWidth
                loading={loading}
                label={verifyTargetRef.current?.action === "reset" ? t("auth.verifyCode") : t("auth.verifyAndContinue")}
                onPress={handleVerifyCode}
              />
              {countdown > 0 ? (
                <Text style={styles.resendTimer}>{t("auth.resendIn").replace("{seconds}", String(countdown).padStart(2, "0"))}</Text>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={resendCode}
                  style={styles.resendButton}
                >
                  <Text style={styles.resendText}>{t("auth.resendCode")}</Text>
                </Pressable>
              )}
            </View>
          )}

          {step === "resetPassword" && (
            <View style={styles.card}>
              <TextField
                label={t("auth.newPassword")}
                value={password}
                onChangeText={(value) => {
                  setPassword(value);
                  validatePassword(value);
                }}
                error={passwordError}
                secureTextEntry={!showPassword}
                showPasswordToggle
                autoComplete="new-password"
                placeholder={t("auth.newPasswordPlaceholder")}
              />
              <TextField
                label={t("auth.confirmPassword")}
                value={confirmPassword}
                onChangeText={(value) => {
                  setConfirmPassword(value);
                  validateConfirmPassword(value);
                }}
                error={confirmPasswordError}
                secureTextEntry={!showConfirmPassword}
                showPasswordToggle
                autoComplete="new-password"
                placeholder={t("auth.confirmPasswordPlaceholder")}
              />
              <PrimaryButton
                fullWidth
                loading={loading}
                label={t("auth.resetPassword")}
                onPress={handleResetPassword}
              />
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {toast ? (
        <View accessibilityLiveRegion="polite" style={styles.toastContainer}>
          <Toast message={toast.message} tone={toast.tone} />
        </View>
      ) : null}

      <CancelRegistrationDialog
        visible={cancelDialogVisible}
        onKeepEditing={() => setCancelDialogVisible(false)}
        onConfirm={confirmCancelRegistration}
        title={t("ui.registration.cancelTitle")}
        message={t("ui.registration.cancelBody")}
        keepLabel={t("ui.registration.keepEditing")}
        confirmLabel={t("ui.registration.yesCancel")}
      />
      <Dialog
        visible={Boolean(errorDialog)}
        title={t("ui.error.title")}
        description={errorDialog ?? ""}
        onClose={() => setErrorDialog(null)}
        primaryAction={{
          label: "OK",
          onPress: () => setErrorDialog(null),
        }}
      />
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: tokens.colors.background },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 32,
    alignItems: "stretch",
  },
  subtitle: {
    color: tokens.colors.textMuted,
    fontSize: 16,
    lineHeight: 23,
    marginBottom: 24,
  },
  card: {
    gap: 16,
  },
  codeInput: {
    textAlign: "center",
    fontSize: 24,
    letterSpacing: 8,
  },
  forgotButton: { alignItems: "flex-end", paddingTop: 4 },
  forgotText: { color: tokens.colors.text, fontSize: 14, fontWeight: "600", textDecorationLine: "underline" },
  switchButton: { alignItems: "center", paddingTop: 8 },
  switchText: { color: tokens.colors.textMuted, fontSize: 14 },
  switchLink: { color: tokens.colors.text, fontWeight: "700", textDecorationLine: "underline" },
  termsButton: { alignItems: "center", paddingTop: 4 },
  termsText: { color: tokens.colors.textMuted, fontSize: 13, lineHeight: 18 },
  termsLink: { color: tokens.colors.text, fontWeight: "600", textDecorationLine: "underline" },
  resendTimer: {
    color: tokens.colors.textMuted,
    fontSize: 14,
    textAlign: "center",
    marginTop: 8,
  },
  resendButton: { alignItems: "center", paddingTop: 8 },
  resendText: { color: tokens.colors.text, fontSize: 14, fontWeight: "600", textDecorationLine: "underline" },
  toastContainer: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 24,
  },
});