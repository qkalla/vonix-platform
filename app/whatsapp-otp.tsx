import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Theme } from "@/constants/Theme";
import { ModalAtmosphere } from "@/components/ModalAtmosphere";
import { TurnstileChallenge } from "@/components/TurnstileChallenge";
import { ScreenHeader } from "@/components/ScreenHeader";
import { APP_VARIANT } from "@/services/appVariant";
import { requireE164Phone } from "@/services/phoneNumber";
import {
  sendWhatsAppOtp,
  verifyWhatsAppOtp,
  type WhatsAppOtpAppSource,
} from "@/services/whatsappOtp";

const COUNTRIES = [
  { name: "Armenia", flag: "🇦🇲", dialCode: "+374" },
  { name: "United States", flag: "🇺🇸", dialCode: "+1" },
  { name: "Russia", flag: "🇷🇺", dialCode: "+7" },
  { name: "Georgia", flag: "🇬🇪", dialCode: "+995" },
  { name: "United Arab Emirates", flag: "🇦🇪", dialCode: "+971" },
  { name: "United Kingdom", flag: "🇬🇧", dialCode: "+44" },
  { name: "France", flag: "🇫🇷", dialCode: "+33" },
] as const;

const appSource: WhatsAppOtpAppSource =
  APP_VARIANT === "business" ? "business" : "vonix";
const CODE_LENGTH = 6;

export default function WhatsAppOtpScreen() {
  const router = useRouter();
  const [country, setCountry] = useState<(typeof COUNTRIES)[number]>(COUNTRIES[0]);
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const turnstileTokenRef = useRef<string | null>(null);
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [loading, setLoading] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [toast, setToast] = useState("");
  const otpInputs = useRef<(TextInput | null)[]>([]);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const showToast = (message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3800);
  };

  const fullPhone = () => {
    const nationalNumber = phone.replace(/\D/gu, "").replace(/^0+/u, "");
    return requireE164Phone(`${country.dialCode}${nationalNumber}`);
  };

  const requestOtp = async (resend = false) => {
    if (loading || (resend && countdown > 0)) return;
    setLoading(true);
    try {
      await sendWhatsAppOtp(fullPhone(), appSource, turnstileTokenRef.current ?? undefined);
      setStep("code");
      setCode("");
      setCountdown(60);
      showToast("Your WhatsApp verification code is on its way.");
      setTimeout(() => otpInputs.current[0]?.focus(), 150);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Could not send the WhatsApp code.",
      );
    } finally {
      setLoading(false);
    }
  };

  const submitCode = async (value: string) => {
    if (loading || value.length !== CODE_LENGTH) return;
    Keyboard.dismiss();
    setLoading(true);
    try {
      const session = await verifyWhatsAppOtp(fullPhone(), value);
      router.replace(
        session.appSource === "business" ? "/driver" : "/(tabs)",
      );
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : "Could not verify the WhatsApp code.",
      );
      setCode("");
      otpInputs.current[0]?.focus();
    } finally {
      setLoading(false);
    }
  };

  const updateCode = (index: number, entered: string) => {
    const digits = entered.replace(/\D/gu, "");
    const next = code.split("");
    if (digits.length > 1) {
      digits
        .slice(0, CODE_LENGTH - index)
        .split("")
        .forEach((digit, offset) => {
          next[index + offset] = digit;
        });
    } else {
      next[index] = digits;
    }
    const updated = next.join("").slice(0, CODE_LENGTH);
    setCode(updated);

    if (digits.length > 1 && updated.length === CODE_LENGTH) {
      void submitCode(updated);
    } else if (digits && index < CODE_LENGTH - 1) {
      otpInputs.current[index + 1]?.focus();
    } else if (digits && updated.length === CODE_LENGTH) {
      void submitCode(updated);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenHeader title="WhatsApp verification" />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.brandMark}>
            <Ionicons name="logo-whatsapp" size={30} color="#FFFFFF" />
          </View>
          <Text style={styles.title}>
            {step === "phone" ? "Verify your phone" : "Enter your code"}
          </Text>
          <Text style={styles.subtitle}>
            {step === "phone"
              ? "We’ll send a one-time sign-in code to your WhatsApp."
              : `Enter the six-digit code sent to ${country.dialCode}${phone.replace(/\D/gu, "")}.`}
          </Text>

          {step === "phone" ? (
            <View style={styles.card}>
              <Text style={styles.fieldLabel}>PHONE NUMBER</Text>
              <View style={styles.phoneRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Country code ${country.name}, ${country.dialCode}`}
                  onPress={() => setCountryPickerOpen(true)}
                  style={styles.countryButton}
                >
                  <Text style={styles.flag}>{country.flag}</Text>
                  <Text style={styles.dialCode}>{country.dialCode}</Text>
                  <Ionicons
                    name="chevron-down"
                    size={16}
                    color={Theme.colors.muted}
                  />
                </Pressable>
                <TextInput
                  accessibilityLabel="Phone number"
                  autoComplete="tel-national"
                  keyboardType="phone-pad"
                  maxLength={18}
                  onChangeText={(value) => setPhone(value.replace(/[^\d\s()-]/gu, ""))}
                  placeholder="Phone number"
                  placeholderTextColor={Theme.colors.muted}
                  returnKeyType="done"
                  style={styles.phoneInput}
                  value={phone}
                />
              </View>
              <Pressable
                accessibilityRole="button"
                disabled={loading}
                onPress={() => void requestOtp()}
                style={({ pressed }) => [
                  styles.primaryButton,
                  (pressed || loading) && styles.buttonPressed,
                ]}
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="logo-whatsapp" size={19} color="#FFFFFF" />
                    <Text style={styles.primaryButtonText}>
                      Send OTP via WhatsApp
                    </Text>
                  </>
                )}
              </Pressable>
            </View>
          ) : (
            <View style={styles.card}>
              <Text style={styles.fieldLabel}>6-DIGIT CODE</Text>
              <View style={styles.otpRow}>
                {Array.from({ length: CODE_LENGTH }, (_, index) => (
                  <TextInput
                    key={index}
                    ref={(input) => {
                      otpInputs.current[index] = input;
                    }}
                    accessibilityLabel={`Verification digit ${index + 1}`}
                    autoComplete={index === 0 ? "one-time-code" : "off"}
                    keyboardType="number-pad"
                    maxLength={index === 0 ? CODE_LENGTH : 1}
                    onChangeText={(value) => updateCode(index, value)}
                    onKeyPress={({ nativeEvent }) => {
                      if (
                        nativeEvent.key === "Backspace" &&
                        !code[index] &&
                        index > 0
                      ) {
                        otpInputs.current[index - 1]?.focus();
                      }
                    }}
                    selectTextOnFocus
                    style={styles.otpInput}
                    value={code[index] ?? ""}
                  />
                ))}
              </View>
              <Pressable
                accessibilityRole="button"
                disabled={loading}
                onPress={() => void submitCode(code)}
                style={({ pressed }) => [
                  styles.primaryButton,
                  (pressed || loading) && styles.buttonPressed,
                ]}
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryButtonText}>Verify and continue</Text>
                )}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={loading || countdown > 0}
                onPress={() => void requestOtp(true)}
                style={styles.resendButton}
              >
                <Text
                  style={[
                    styles.resendText,
                    (loading || countdown > 0) && styles.disabledText,
                  ]}
                >
                  {countdown > 0
                    ? `Resend code in 00:${String(countdown).padStart(2, "0")}`
                    : "Resend OTP via WhatsApp"}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setStep("phone");
                  setCode("");
                  setCountdown(0);
                }}
                style={styles.changeNumberButton}
              >
                <Text style={styles.changeNumberText}>Change phone number</Text>
              </Pressable>
            </View>
          )}
          <Text style={styles.footnote}>
            Never share your one-time code with anyone.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>

      {toast ? (
        <View
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
          style={styles.toast}
        >
          <Ionicons
            name={toast.includes("on its way") ? "checkmark-circle" : "alert-circle"}
            size={18}
            color="#FFFFFF"
          />
          <Text style={styles.toastText}>{toast}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss notification"
            hitSlop={8}
            onPress={() => setToast("")}
          >
            <Ionicons name="close" size={18} color="#FFFFFF" />
          </Pressable>
        </View>
      ) : null}

      <Modal
        animationType="slide"
        onRequestClose={() => setCountryPickerOpen(false)}
        transparent
        visible={countryPickerOpen}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close country picker"
          onPress={() => setCountryPickerOpen(false)}
          style={styles.modalBackdrop}
        >
          <ModalAtmosphere />
          <Pressable onPress={(event) => event.stopPropagation()} style={styles.countrySheet}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Select country code</Text>
            {COUNTRIES.map((option) => (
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
                    color={Theme.colors.blue}
                  />
                ) : null}
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>
          <TurnstileChallenge onToken={(t) => { turnstileTokenRef.current = t; }} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: Theme.colors.background },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingTop: 32,
    paddingBottom: 36,
    alignItems: "stretch",
  },
  brandMark: {
    width: 58,
    height: 58,
    borderRadius: 19,
    backgroundColor: "#25D366",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 22,
  },
  title: { color: Theme.colors.text, fontSize: 28, fontWeight: "800" },
  subtitle: {
    color: Theme.colors.muted,
    fontSize: 15,
    lineHeight: 22,
    marginTop: 8,
    marginBottom: 26,
  },
  card: {
    padding: 18,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.surfaces.glass,
    ...Theme.card,
  },
  fieldLabel: {
    color: Theme.colors.muted,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1,
    marginBottom: 10,
  },
  phoneRow: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: Theme.colors.border,
    borderRadius: 14,
    backgroundColor: Theme.colors.background,
    paddingHorizontal: 12,
    marginBottom: 18,
  },
  countryButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingRight: 12,
    borderRightWidth: 1,
    borderRightColor: Theme.colors.border,
  },
  flag: { fontSize: 20 },
  dialCode: { color: Theme.colors.text, fontSize: 15, fontWeight: "700" },
  phoneInput: {
    flex: 1,
    paddingVertical: 12,
    paddingLeft: 12,
    color: Theme.colors.text,
    fontSize: 16,
  },
  primaryButton: {
    minHeight: 54,
    paddingHorizontal: 16,
    borderRadius: 15,
    backgroundColor: Theme.colors.blue,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 9,
  },
  buttonPressed: { opacity: 0.8 },
  primaryButtonText: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
  otpRow: { flexDirection: "row", justifyContent: "space-between", gap: 7 },
  otpInput: {
    flex: 1,
    minWidth: 0,
    height: 54,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.background,
    color: Theme.colors.text,
    fontSize: 22,
    fontWeight: "800",
    textAlign: "center",
  },
  resendButton: { alignItems: "center", paddingVertical: 17 },
  resendText: { color: Theme.colors.blue, fontSize: 14, fontWeight: "700" },
  disabledText: { color: Theme.colors.muted },
  changeNumberButton: { alignItems: "center", paddingVertical: 3 },
  changeNumberText: { color: Theme.colors.muted, fontSize: 14, fontWeight: "600" },
  footnote: {
    color: Theme.colors.muted,
    fontSize: 13,
    textAlign: "center",
    marginTop: 22,
  },
  toast: {
    position: "absolute",
    left: 18,
    right: 18,
    bottom: 24,
    paddingVertical: 13,
    paddingHorizontal: 15,
    borderRadius: 14,
    backgroundColor: "#0F172A",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    elevation: 8,
  },
  toastText: { flex: 1, color: "#FFFFFF", fontSize: 14, fontWeight: "600" },
  modalBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "transparent",
  },
  countrySheet: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 28,
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    backgroundColor: Theme.surfaces.glass,
    borderTopWidth: 1,
    borderColor: "rgba(59,130,246,0.28)",
  },
  sheetHandle: {
    alignSelf: "center",
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: Theme.colors.muted,
    opacity: 0.35,
    marginBottom: 18,
  },
  sheetTitle: {
    color: Theme.colors.text,
    fontSize: 18,
    fontWeight: "800",
    marginBottom: 12,
  },
  countryOption: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Theme.colors.border,
  },
  countryName: { flex: 1, color: Theme.colors.text, fontSize: 15 },
  countryDial: { color: Theme.colors.muted, fontSize: 14, fontWeight: "700" },
});
