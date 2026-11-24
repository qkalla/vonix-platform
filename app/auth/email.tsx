import { useRouter } from "expo-router";
import {
  AppText as Text,
  PrimaryButton,
  SecondaryButton,
  TextField,
  Toast,
} from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useAppTheme } from "@/services/theme";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";

type EmailAuthStep =
  | "signIn"
  | "register"
  | "forgotPassword"
  | "verifyCode"
  | "resetPassword";

const CODE_LENGTH = 6;

export default function EmailAuthScreen() {
  const router = useRouter();
  const { darkMode } = useAppTheme();
  const { t } = useLanguage();
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
  const [step, setStep] = useState<EmailAuthStep>("signIn");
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

  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [confirmPasswordError, setConfirmPasswordError] = useState("");
  const [codeError, setCodeError] = useState("");
  const [nameError, setNameError] = useState("");

  const verifyTargetRef = useRef<{ email: string; action: "signIn" | "register" | "reset" } | null>(null);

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
    const minLength = 8;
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

  const handleSignIn = async () => {
    if (!validateEmail(email) || !password) return;
    setLoading(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      showToast(t("auth.emailNotSupported"), "danger");
    } catch {
      showToast(t("auth.signInFailed"), "danger");
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    if (!validateName(name) || !validateEmail(email) || !validatePassword(password) || !validateConfirmPassword(confirmPassword)) return;
    setLoading(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      verifyTargetRef.current = { email, action: "register" };
      setStep("verifyCode");
      setCode("");
      setCountdown(60);
      showToast(t("auth.verificationCodeSent"));
    } catch {
      showToast(t("auth.registerFailed"), "danger");
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!validateEmail(email)) return;
    setLoading(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      verifyTargetRef.current = { email, action: "reset" };
      setStep("verifyCode");
      setCode("");
      setCountdown(60);
      showToast(t("auth.resetCodeSent"));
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
      await new Promise((resolve) => setTimeout(resolve, 1000));
      if (verifyTargetRef.current.action === "reset") {
        setStep("resetPassword");
        setPassword("");
        setConfirmPassword("");
      } else {
        router.replace("/(tabs)");
      }
    } catch {
      showToast(t("auth.codeInvalid"), "danger");
      setCode("");
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!validatePassword(password) || !validateConfirmPassword(confirmPassword)) return;
    setLoading(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      router.replace("/(tabs)");
    } catch {
      showToast(t("auth.resetFailed"), "danger");
    } finally {
      setLoading(false);
    }
  };

  const resendCode = async () => {
    if (countdown > 0 || !verifyTargetRef.current) return;
    setLoading(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 1000));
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
      <ScreenHeader title={getStepTitle()} onClose={goBack} />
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
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  selectionHaptic();
                  setStep("register");
                }}
                style={styles.switchButton}
              >
                <Text style={styles.switchText}>
                  {t("auth.noAccount")} <Text style={styles.switchLink}>{t("auth.createAccount")}</Text>
                </Text>
              </Pressable>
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
              <TextField
                label={t("auth.verificationCode")}
                value={code}
                onChangeText={(value) => {
                  const clean = value.replace(/\D/gu, "").slice(0, CODE_LENGTH);
                  setCode(clean);
                  validateCode(clean);
                }}
                error={codeError}
                keyboardType="number-pad"
                maxLength={CODE_LENGTH}
                placeholder="000000"
                style={styles.codeInput}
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
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemePalette) => StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 32,
    alignItems: "stretch",
  },
  subtitle: {
    color: colors.textMuted,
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
  forgotText: { color: colors.primary, fontSize: 14, fontWeight: "500" },
  switchButton: { alignItems: "center", paddingTop: 8 },
  switchText: { color: colors.textMuted, fontSize: 14 },
  switchLink: { color: colors.primary, fontWeight: "600" },
  termsButton: { alignItems: "center", paddingTop: 4 },
  termsText: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  termsLink: { color: colors.primary, fontWeight: "600" },
  resendTimer: {
    color: colors.textMuted,
    fontSize: 14,
    textAlign: "center",
    marginTop: 8,
  },
  resendButton: { alignItems: "center", paddingTop: 8 },
  resendText: { color: colors.primary, fontSize: 14, fontWeight: "600" },
  toastContainer: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 24,
  },
});