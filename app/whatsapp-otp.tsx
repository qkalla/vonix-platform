import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { ScreenHeader } from "@/components/ScreenHeader";
import { APP_VARIANT } from "@/services/appVariant";
import { ApiError } from "@/services/api";
import { requireE164Phone } from "@/services/phoneNumber";
import {
  confirmFirebasePhoneOtp,
  isFirebasePhoneUnavailable,
  sendFirebasePhoneOtp,
} from "@/services/firebasePhoneAuth";
import { checkPhoneExists } from "@/services/otpService";
import { sendWhatsAppOtp, verifyWhatsAppOtp } from "@/services/whatsappOtp";
import { useAppTheme } from "@/services/theme";
import { useUiText } from "@/components/ui/i18n";
import { selectionHaptic } from "@/services/haptics";
import { AppText as Text, BottomSheet, OTPInput, PrimaryButton, SecondaryButton, Toast } from "@/components/ui";

const COUNTRIES = [
  { name: "Armenia", dialCode: "+374", flag: "🇦🇲" },
  { name: "United States", dialCode: "+1", flag: "🇺🇸" },
  { name: "Russia", dialCode: "+7", flag: "🇷🇺" },
  { name: "Georgia", dialCode: "+995", flag: "🇬🇪" },
  { name: "United Arab Emirates", dialCode: "+971", flag: "🇦🇪" },
  { name: "United Kingdom", dialCode: "+44", flag: "🇬🇧" },
  { name: "France", dialCode: "+33", flag: "🇫🇷" },
] as const;

const appSource = APP_VARIANT === "business" ? "business" : "vonix";
const CODE_LENGTH = 6;

export default function PhoneAuthScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ phone?: string; registrationToken?: string }>();
  const { darkMode } = useAppTheme();
  const { tt: t } = useUiText();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [country, setCountry] = useState<(typeof COUNTRIES)[number]>(COUNTRIES[0]);
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const [countryQuery, setCountryQuery] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const actionInFlightRef = useRef(false);
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [accountNotFound, setAccountNotFound] = useState(false);
  const [firebaseVerificationId, setFirebaseVerificationId] = useState<string | null>(null);
  const [otpChannel, setOtpChannel] = useState<"firebase" | "whatsapp">("firebase");
  const [loading, setLoading] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [toast, setToast] = useState<{ message: string; tone: "success" | "danger" } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const filteredCountries = useMemo(() => {
    const query = countryQuery.trim().toLocaleLowerCase();
    if (!query) return COUNTRIES;
    return COUNTRIES.filter(
      (option) =>
        option.name.toLocaleLowerCase().includes(query) ||
        option.dialCode.includes(query),
    );
  }, [countryQuery]);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  // Registration handoff: /auth/email forwards the E.164 number captured
  // during sign-up so the user only has to confirm it, not retype it.
  useEffect(() => {
    const raw = typeof params.phone === "string" ? params.phone : "";
    const digits = raw.replace(/\D/gu, "");
    if (!digits) return;
    const match = [...COUNTRIES]
      .sort((a, b) => b.dialCode.length - a.dialCode.length)
      .find((option) => digits.startsWith(option.dialCode.slice(1)));
    if (match) {
      setCountry(match);
      setPhone(digits.slice(match.dialCode.length - 1));
    } else {
      setPhone(digits);
    }
  }, [params.phone]);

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

  const fullPhone = () => {
    const nationalNumber = phone.replace(/\D/gu, "").replace(/^0+/u, "");
    return requireE164Phone(`${country.dialCode}${nationalNumber}`);
  };

  const registrationToken =
    typeof params.registrationToken === "string" &&
    params.registrationToken.length >= 16
      ? params.registrationToken
      : undefined;
  const isRegistration = registrationToken !== undefined;

  const requestOtp = async (resend = false) => {
    if (actionInFlightRef.current || (resend && countdown > 0)) return;
    actionInFlightRef.current = true;
    setLoading(true);
    try {
      const e164 = fullPhone();
      // Don't burn Firebase SMS quota on numbers with no account —
      // route straight to registration instead. During a pending
      // registration the number legitimately does not exist yet.
      if (!isRegistration) {
        const exists = await checkPhoneExists(e164, "Vonix");
        if (!exists) {
          setAccountNotFound(true);
          showToast(t("auth.accountNotFound"), "danger");
          return;
        }
      }
      if (otpChannel === "whatsapp") {
        await sendWhatsAppOtp(e164, appSource);
      } else {
        try {
          const verificationId = await sendFirebasePhoneOtp(e164);
          setFirebaseVerificationId(verificationId);
          setOtpChannel("firebase");
        } catch (cause) {
          if (!isFirebasePhoneUnavailable(cause)) throw cause;
          // $0 Spark fallback — backend-issued code delivered over WhatsApp.
          await sendWhatsAppOtp(e164, appSource);
          setFirebaseVerificationId(null);
          setOtpChannel("whatsapp");
        }
      }
      setAccountNotFound(false);
      setStep("code");
      setCode("");
      setCountdown(60);
      showToast(t("auth.codeSent"));
      selectionHaptic();
    } catch {
      console.warn("Could not request phone verification.");
      showToast(t("auth.codeSendFailed"), "danger");
    } finally {
      actionInFlightRef.current = false;
      setLoading(false);
    }
  };

  const submitCode = async (value: string) => {
    if (actionInFlightRef.current || value.length !== CODE_LENGTH) return;
    if (otpChannel === "firebase" && !firebaseVerificationId) return;
    actionInFlightRef.current = true;
    Keyboard.dismiss();
    setLoading(true);
    try {
      const e164 = fullPhone();
      const session =
        otpChannel === "whatsapp"
          ? await verifyWhatsAppOtp(e164, value, appSource, registrationToken)
          : await confirmFirebasePhoneOtp(
              firebaseVerificationId as string,
              value,
              appSource,
              isRegistration ? "signup" : "signin",
              undefined,
              registrationToken,
            );
      router.replace(
        session.appSource === "business" ? "/driver" : "/(tabs)",
      );
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "ACCOUNT_NOT_FOUND") {
        setAccountNotFound(true);
        showToast(t("auth.accountNotFound"), "danger");
      } else {
        console.warn("Could not verify phone verification code.");
        showToast(t("auth.codeInvalid"), "danger");
      }
      setCode("");
    } finally {
      actionInFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleCodeComplete = (value: string) => {
    if (value.length === CODE_LENGTH) {
      void submitCode(value);
    }
  };

  const handleChangeNumber = () => {
    selectionHaptic();
    setStep("phone");
    setCode("");
    setCountdown(0);
    setOtpChannel("firebase");
    setFirebaseVerificationId(null);
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenHeader title={t("auth.phoneTitle")} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.title}>
            {step === "phone" ? t("auth.enterPhoneNumber") : t("auth.enterCode")}
          </Text>
          <Text style={styles.subtitle}>
            {step === "phone"
              ? t("auth.phoneHelp")
              : t("auth.codeHelp").replace("{phone}", `${country.dialCode}${phone.replace(/\D/gu, "")}`)}
          </Text>

          {step === "phone" ? (
            <View style={styles.card}>
              <Text style={styles.fieldLabel}>{t("auth.phoneNumber")}</Text>
              <View style={styles.phoneRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${t("auth.countryCode")} ${country.name}, ${country.dialCode}`}
                  onPress={() => {
                    setCountryQuery("");
                    setCountryPickerOpen(true);
                  }}
                  style={styles.countryButton}
                >
                  <Text style={styles.flag}>{country.flag}</Text>
                  <Text style={styles.dialCode}>{country.dialCode}</Text>
                  <Ionicons
                    name="chevron-down"
                    size={16}
                    color={tokens.colors.textMuted}
                  />
                </Pressable>
                <TextInput
                  accessibilityLabel={t("auth.phoneNumber")}
                  autoComplete="tel-national"
                  keyboardType="phone-pad"
                  maxLength={18}
                  onChangeText={(value) => setPhone(value.replace(/[^\d\s()-]/gu, ""))}
                  placeholder={t("auth.phonePlaceholder")}
                  placeholderTextColor={tokens.colors.textMuted}
                  returnKeyType="done"
                  style={styles.phoneInput}
                  value={phone}
                />
              </View>
              <PrimaryButton
                fullWidth
                loading={loading}
                label={t("auth.sendCode")}
                onPress={() => void requestOtp()}
                icon={<Ionicons name="paper-plane-outline" size={18} color={tokens.colors.onPrimary} />}
              />
              {accountNotFound ? (
                <SecondaryButton
                  fullWidth
                  disabled={loading}
                  label={t("auth.createAccount")}
                  onPress={() => router.push("/auth/email")}
                />
              ) : null}
            </View>
          ) : (
            <View style={styles.card}>
              <Text style={styles.fieldLabel}>{t("auth.verificationCode")}</Text>
              <OTPInput
                value={code}
                onChangeText={setCode}
                onComplete={handleCodeComplete}
                length={CODE_LENGTH}
                autoFocus
                disabled={loading}
              />
              <PrimaryButton
                fullWidth
                loading={loading}
                label={t("auth.verifyAndContinue")}
                onPress={() => void submitCode(code)}
              />
              <SecondaryButton
                fullWidth
                disabled={loading || countdown > 0}
                label={countdown > 0 ? t("auth.resendIn").replace("{seconds}", String(countdown).padStart(2, "0")) : t("auth.resendCode")}
                onPress={() => void requestOtp(true)}
              />
              <Pressable
                accessibilityRole="button"
                onPress={handleChangeNumber}
                style={styles.changeNumberButton}
              >
                <Text style={styles.changeNumberText}>{t("auth.changeNumber")}</Text>
              </Pressable>
            </View>
          )}

          <Text style={styles.footnote}>{t("auth.codeSecurityNote")}</Text>
        </ScrollView>
      </KeyboardAvoidingView>

      {toast ? (
        <View accessibilityLiveRegion="polite" style={styles.toastContainer}>
          <Toast message={toast.message} tone={toast.tone} />
        </View>
      ) : null}

      <BottomSheet
        visible={countryPickerOpen}
        title={t("auth.selectCountry")}
        onClose={() => setCountryPickerOpen(false)}
      >
        <ScrollView>
            <TextInput
              accessibilityLabel={t("auth.searchCountries")}
              onChangeText={setCountryQuery}
              placeholder={t("auth.searchCountriesPlaceholder")}
              placeholderTextColor={tokens.colors.textMuted}
              style={styles.countrySearch}
              value={countryQuery}
            />
            {filteredCountries.map((option) => (
              <Pressable
                key={option.dialCode + option.name}
                accessibilityRole="button"
                onPress={() => {
                  setCountry(option);
                  setCountryPickerOpen(false);
                }}
                style={styles.countryOption}
              >
                <Text style={styles.flag}>{option.flag}</Text>
                <Text style={styles.countryName}>{option.name}</Text>
                <Text style={styles.countryDial}>{option.dialCode}</Text>
                {country.dialCode === option.dialCode ? (
                  <Ionicons
                    name="checkmark"
                    size={18}
                    color={tokens.colors.primary}
                  />
                ) : null}
              </Pressable>
            ))}
            {!filteredCountries.length ? (
              <Text style={styles.countryEmpty}>{t("auth.noCountriesFound")}</Text>
            ) : null}
        </ScrollView>
      </BottomSheet>
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: tokens.colors.background },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 32,
    alignItems: "stretch",
  },
  title: {
    color: tokens.colors.text,
    fontSize: 28,
    fontWeight: "600",
    letterSpacing: -0.5,
    marginBottom: 8,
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
  fieldLabel: {
    color: tokens.colors.textMuted,
    fontSize: 13,
    fontWeight: "500",
  },
  phoneRow: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: 12,
    backgroundColor: tokens.colors.surface,
    paddingHorizontal: 12,
  },
  countryButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingRight: 12,
    borderRightWidth: 1,
    borderRightColor: tokens.colors.border,
    minWidth: 80,
  },
  flag: { fontSize: 22 },
  dialCode: { color: tokens.colors.text, fontSize: 16, fontWeight: "600" },
  phoneInput: {
    flex: 1,
    paddingVertical: 14,
    paddingLeft: 12,
    color: tokens.colors.text,
    fontSize: 16,
  },
  changeNumberButton: { alignItems: "center", paddingVertical: 8 },
  changeNumberText: { color: tokens.colors.primary, fontSize: 14, fontWeight: "600" },
  footnote: {
    color: tokens.colors.textMuted,
    fontSize: 13,
    textAlign: "center",
    marginTop: 24,
  },
  toastContainer: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 24,
  },
  countryOption: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: tokens.colors.divider,
    paddingHorizontal: 4,
  },
  countryName: { flex: 1, color: tokens.colors.text, fontSize: 16 },
  countryDial: { color: tokens.colors.textMuted, fontSize: 14, fontWeight: "600" },
  countrySearch: {
    minHeight: 48,
    marginBottom: 8,
    marginHorizontal: 4,
    paddingHorizontal: 14,
    borderRadius: 12,
    color: tokens.colors.text,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    fontSize: 16,
  },
  countryEmpty: {
    paddingVertical: 16,
    paddingHorizontal: 4,
    color: tokens.colors.textMuted,
    textAlign: "center",
  },
});