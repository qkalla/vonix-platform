import { useRouter } from "expo-router";
import { usePreventRemove } from "expo-router/build/react-navigation/core/usePreventRemove";
import {
  AppText as Text,
  BottomSheet,
  Dialog,
  PrimaryButton,
} from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Animated, FlatList, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { File, Paths } from "expo-file-system";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useTokens } from "@/components/ui/useTokens";
import { useAppTheme } from "@/services/theme";
import { ScreenHeader } from "@/components/ScreenHeader";
import { CancelRegistrationDialog } from "@/components/CancelRegistrationDialog";
import { APP_LANGUAGES, useLanguage, type AppLanguage } from "@/services/language";
import {
  getBusinessMessage,
  type BusinessMessageKey,
} from "@/services/businessLocalization";
import {
  beginPartnerRegistration,
  clearPartnerSession,
  signInPartner,
  PartnerOnboardingApiError,
  verifyPartnerEmail,
  resendPartnerRegistrationEmail,
  type PartnerSession,
  type OtpChallenge,
  type PartnerRole,
} from "@/services/partnerOnboarding";
import { selectionHaptic } from "@/services/haptics";
import {
  checkPhoneExists,
  confirmPartnerPhoneCredential,
  getPartnerSmsDeliveryEnabled,
  resetPartnerPasswordPhone,
  sendEmailOTP,
  sendPartnerPhoneOtpFirebase,
  skipPartnerPhoneVerification,
  verifyEmailOTP,
  verifyPartnerPhoneOtpFirebase,
} from "@/services/otpService";
import { NativeDatePickerField } from "@/components/NativeDatePickerField";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";
import {
  formatNativeDate,
  latestAdultBirthDate,
} from "@/services/nativeDatePicker";
import { isValidE164Phone, requireE164Phone } from "@/services/phoneNumber";
import { useConnectivity } from "@/services/connectivity";
import {
  fetchPartnerBenchmarks,
  type PartnerBenchmarks,
} from "@/services/partnerBenchmarks";
import { formatAmd } from "@/services/orderTotals";

type AuthStep =
  | "intro"
  | "roles"
  | "access"
  | "login"
  | "register"
  | "email"
  | "phone"
  | "signInPhone"
  | "signInPhoneOtp"
  | "signInEmail"
  | "signInEmailOtp"
  | "forgot"
  | "forgotCode"
  | "newPassword"
  | "forgotDone";
const INTRO_FILE = new File(Paths.document, "vonix-business-intro-complete.txt");

const roleMessageKey: Partial<Record<PartnerRole, BusinessMessageKey>> = {
  ride_driver: "ride",
  cargo_driver: "cargo",
  moped_courier: "moped",
  restaurant: "restaurant",
  retail_shop: "retail",
  grocery_store: "grocery",
};

const roleDescriptionKey: Partial<Record<PartnerRole, BusinessMessageKey>> = {
  ride_driver: "rideDesc",
  cargo_driver: "cargoDesc",
  moped_courier: "mopedDesc",
  restaurant: "restaurantDesc",
  retail_shop: "retailDesc",
  grocery_store: "groceryDesc",
};

const roleHighlightKey: Partial<Record<PartnerRole, BusinessMessageKey>> = {
  ride_driver: "rideHighlight",
  cargo_driver: "cargoHighlight",
  moped_courier: "mopedHighlight",
  restaurant: "restaurantHighlight",
  retail_shop: "retailHighlight",
  grocery_store: "groceryHighlight",
};

const roleIcon: Record<PartnerRole, keyof typeof Ionicons.glyphMap> = {
  ride_driver: "car-outline",
  cargo_driver: "cube-outline",
  moped_courier: "bicycle-outline",
  restaurant: "restaurant-outline",
  retail_shop: "bag-handle-outline",
  grocery_store: "storefront-outline",
  fleet: "business-outline",
};

const introSlides = [
  { title: "welcomeTitle", body: "welcomeBody", icon: "briefcase-outline" },
  { title: "ordersTitle", body: "ordersBody", icon: "receipt-outline" },
  { title: "partnersTitle", body: "partnersBody", icon: "people-outline" },
] as const;

function languageFlag(language: AppLanguage): string {
  switch (language) {
    case "hy":
      return "🇦🇲";
    case "en":
      return "🇬🇧";
    case "ru":
      return "🇷🇺";
    case "fr":
      return "🇫🇷";
  }
}

const roleCards: PartnerRole[] = [
  "ride_driver",
  "retail_shop",
  "grocery_store",
  "cargo_driver",
  "moped_courier",
  "restaurant",
];


const partnerAccessArtwork: Partial<
  Record<PartnerRole, { label: string; image: number }>
> = {
  ride_driver: {
    label: "Ride driver",
    image: require("@/assets/3d/ride_electric.png"),
  },
  cargo_driver: {
    label: "Cargo courier",
    image: require("@/assets/3d/cargocarton-cutout.png"),
  },
  moped_courier: {
    label: "Moped courier",
    image: require("@/assets/3d/Unknown-2-cutout.png"),
  },
  restaurant: {
    label: "Restaurant",
    image: require("@/assets/3d/Unknown-5-cutout.png"),
  },
  retail_shop: {
    label: "Shop, pharmacy and beauty",
    image: require("@/assets/3d/vnxfood-cutout.png"),
  },
  grocery_store: {
    label: "Grocery and supermarket",
    image: require("@/assets/3d/vnxfood-cutout.png"),
  },
};

function PartnerArtwork({
  role,
  compact = false,
}: {
  role: PartnerRole | null;
  compact?: boolean;
}) {
  const { styles } = usePartnerOnboardingTheme();
  if (!role) return null;

  const artwork = partnerAccessArtwork[role];
  if (!artwork) return null;

  return (
    <View style={[styles.accessArtwork, compact && styles.loginArtwork]}>
      <Image
        accessible
        accessibilityLabel={`${artwork.label} service illustration`}
        source={artwork.image}
        resizeMode="contain"
        style={[
          styles.accessArtworkImage,
          role === "ride_driver" && styles.rideAccessImage,
          role === "cargo_driver" && styles.cargoAccessImage,
          role === "moped_courier" && styles.mopedAccessImage,
          role === "restaurant" && styles.restaurantAccessImage,
          role === "retail_shop" && styles.retailAccessImage,
          role === "grocery_store" && styles.groceryAccessImage,
          compact && styles.loginArtworkImage,
        ]}
      />
    </View>
  );
}

function isAdultBirthDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return false;
  }
  return value <= formatNativeDate(latestAdultBirthDate());
};

function isNetworkFailure(cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message : String(cause);
  return /fetch failed|network request failed|could not connect|connection refused|NSURLErrorDomain/i.test(
    message,
  );
}

export function PartnerOnboarding() {
  const { tokens, styles } = usePartnerOnboardingTheme();
  const { darkMode } = useAppTheme();
  const router = useRouter();
  const { state: connectionState } = useConnectivity();
  const serverUnavailable = connectionState === "offline";
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { language, setLanguage, t } = useLanguage();
  const [role, setRole] = useState<PartnerRole | null>(null);
  const [activeRoleIndex, setActiveRoleIndex] = useState(0);
  const [benchmarks, setBenchmarks] = useState<PartnerBenchmarks | null>(null);
  const [step, setStep] = useState<AuthStep>(() => {
    try {
      return INTRO_FILE.exists && INTRO_FILE.textSync() === "done"
        ? "roles"
        : "intro";
    } catch (cause) {
      console.error("Could not load Vonix Business intro preference.", cause);
      return "intro";
    }
  });
  const [introPage, setIntroPage] = useState(0);
  const [languageError, setLanguageError] = useState("");
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false);
  const [passwordResetDoneDialog, setPasswordResetDoneDialog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [registrationAttempted, setRegistrationAttempted] = useState(false);
  const [partnerAgreementAccepted, setPartnerAgreementAccepted] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loginTab, setLoginTab] = useState<"phone" | "email">("phone");
  const [regStep, setRegStep] = useState<1 | 2 | 3>(1);
  const [showMiddleName, setShowMiddleName] = useState(false);
  const [registrationPasswordVisible, setRegistrationPasswordVisible] =
    useState(false);
  const [firstName, setFirstName] = useState("");
  const [middleName, setMiddleName] = useState("");
  const [lastName, setLastName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [phone, setPhone] = useState("+374");
  const [otpLoginPhone, setOtpLoginPhone] = useState("+374");
  const [otpLoginEmail, setOtpLoginEmail] = useState("");
  const [email, setEmail] = useState("");
  const [registrationId, setRegistrationId] = useState("");
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [firebaseVerificationId, setFirebaseVerificationId] = useState<
    string | null
  >(null);
  const [code, setCode] = useState("");
  const [resendRemaining, setResendRemaining] = useState(0);
  const [resendProgress] = useState(() => new Animated.Value(1));
  const [resetIdentifier, setResetIdentifier] = useState("");
  const [resetVerificationId, setResetVerificationId] = useState<
    string | null
  >(null);
  const [resetFirebaseToken, setResetFirebaseToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [smsDeliveryEnabled, setSmsDeliveryEnabled] = useState<boolean | null>(null);
  const introPager = React.useRef<ScrollView>(null);

  useEffect(() => {
    let active = true;
    void getPartnerSmsDeliveryEnabled()
      .then((enabled) => {
        if (active) setSmsDeliveryEnabled(enabled);
      })
      .catch(() => {
        if (active) setSmsDeliveryEnabled(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void fetchPartnerBenchmarks().then((value) => {
      if (active) setBenchmarks(value);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (
      (step !== "phone" &&
        step !== "signInPhoneOtp" &&
        step !== "signInEmailOtp") ||
      (!challenge && !firebaseVerificationId)
    ) {
      return;
    }
    resendProgress.setValue(1);
    const animation = Animated.timing(resendProgress, {
      toValue: 0,
      duration: 60_000,
      useNativeDriver: true,
    });
    animation.start();
    const interval = setInterval(() => {
      setResendRemaining((remaining) => Math.max(0, remaining - 1));
    }, 1_000);
    return () => {
      clearInterval(interval);
      animation.stop();
    };
  }, [challenge, firebaseVerificationId, resendProgress, step]);

  const text = (key: BusinessMessageKey) => getBusinessMessage(language, key);
  const textWith = (
    key: BusinessMessageKey,
    replacements: Record<string, string>,
  ) =>
    Object.entries(replacements).reduce(
      (value, [name, replacement]) =>
        value.replaceAll(`{${name}}`, replacement),
      text(key),
    );
  const roleName = (selectedRole: PartnerRole) => {
    const key = roleMessageKey[selectedRole];
    return key ? text(key) : "Fleet partner";
  };
  const minimumRegistrationPasswordLength = __DEV__ ? 8 : 12;
  const registrationPasswordValid =
    password.length >= minimumRegistrationPasswordLength &&
    (__DEV__ ||
      (/[a-z]/.test(password) &&
        /[A-Z]/.test(password) &&
        /\d/.test(password)));
  const registrationFieldError = (invalid: boolean) =>
    registrationAttempted && invalid;

  const persistIntroCompletion = () => {
    try {
      if (!INTRO_FILE.exists) INTRO_FILE.create();
      INTRO_FILE.write("done");
    } catch (cause) {
      console.error("Could not save Vonix Business intro preference.", cause);
    }
  };

  const finishIntro = () => {
    persistIntroCompletion();
    setStep("roles");
  };

  const toVerification = (applicationId: string) => {
    if (!role) return;
    router.replace({
      pathname: "/verification",
      params: { applicationId, role },
    });
  };

  const continueToPartnerApp = (session: PartnerSession) => {
    if (!role) return;
    if (
      role === "restaurant" ||
      role === "retail_shop" ||
      role === "grocery_store"
    ) {
      router.replace("/restaurant/business-onboarding");
      return;
    }
    if (session.verificationStatus === "approved") {
      router.replace(role === "moped_courier" ? "/moped" : "/driver/dashboard");
    } else {
      toVerification(session.applicationId);
    }
  };

  const login = async () => {
    if (!role || !identifier.trim() || password.length < 1) {
      setError(text("loginRequired"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const session = await signInPartner({
        role,
        identifier: identifier.trim(),
        password,
      });
      persistIntroCompletion();
      setPassword("");
      continueToPartnerApp(session);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  };

  const sendPartnerPhoneOtp = async (phoneNumber: string) => {
    const verificationId = await sendPartnerPhoneOtpFirebase(phoneNumber);
    setFirebaseVerificationId(verificationId);
    setCode("");
  };

  const startOtpSignIn = async () => {
    if (!role || !isValidE164Phone(otpLoginPhone)) {
      setError(text("invalidContact"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (!(await checkPhoneExists(otpLoginPhone, "Vonix Business"))) {
        setError(text("phoneNotRegistered"));
        return;
      }
      const verificationId = await sendPartnerPhoneOtpFirebase(otpLoginPhone);
      setFirebaseVerificationId(verificationId);
      setChallenge(null);
      setResendRemaining(60);
      setCode("");
      setStep("signInPhoneOtp");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : text("networkUnavailable"));
    } finally {
      setBusy(false);
    }
  };

  const verifyOtpSignIn = async (submittedCode = code) => {
    if (!role || !/^\d{6}$/.test(submittedCode) || !firebaseVerificationId) {
      setError(text("phoneOtpRequired"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const session = await verifyPartnerPhoneOtpFirebase({
        phoneNumber: otpLoginPhone,
        verificationId: firebaseVerificationId ?? "",
        code: submittedCode,
        context: { flow: "sign-in", role },
      });
      persistIntroCompletion();
      setPassword("");
      continueToPartnerApp(session);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : text("phoneOtpRequired"));
    } finally {
      setBusy(false);
    }
  };

  const startEmailOtpSignIn = async () => {
    if (!role || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(otpLoginEmail.trim())) {
      setError(text("invalidContact"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const nextChallenge = await sendEmailOTP(
        otpLoginEmail,
        role,
        "Vonix Business",
      );
      setChallenge(nextChallenge);
      setResendRemaining(60);
      setCode(__DEV__ ? nextChallenge.developmentCode ?? "" : "");
      setStep("signInEmailOtp");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : text("networkUnavailable"));
    } finally {
      setBusy(false);
    }
  };

  const verifyEmailOtpSignIn = async (submittedCode = code) => {
    if (!role || !challenge || !/^\d{6}$/.test(submittedCode)) {
      setError(text("emailOtpRequired"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const session = await verifyEmailOTP(
        otpLoginEmail,
        submittedCode,
        challenge.challengeId,
        role,
        "Vonix Business",
      );
      persistIntroCompletion();
      setPassword("");
      continueToPartnerApp(session);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : text("emailOtpRequired"));
    } finally {
      setBusy(false);
    }
  };

  const resendEmailOtpSignIn = async () => {
    if (!role || resendRemaining > 0) return;
    setBusy(true);
    setError("");
    try {
      const nextChallenge = await sendEmailOTP(
        otpLoginEmail,
        role,
        "Vonix Business",
      );
      setChallenge(nextChallenge);
      setResendRemaining(60);
      setCode(__DEV__ ? nextChallenge.developmentCode ?? "" : "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : text("networkUnavailable"));
    } finally {
      setBusy(false);
    }
  };

  const startRegistration = async () => {
    if (!role) return;
    setRegistrationAttempted(true);
    if (
      firstName.trim().length < 2 ||
      lastName.trim().length < 2 ||
      !isAdultBirthDate(birthDate) ||
      !isValidE164Phone(phone) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      !registrationPasswordValid ||
      !partnerAgreementAccepted
    ) {
      setError(text("registrationInvalid"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await beginPartnerRegistration({
        role,
        firstName: firstName.trim(),
        ...(middleName.trim() ? { middleName: middleName.trim() } : {}),
        lastName: lastName.trim(),
        birthDate,
        phoneNumber: requireE164Phone(phone),
        email: email.trim().toLowerCase(),
        password,
        agreementAccepted: true,
      });
      setRegistrationId(result.registrationId);
      setCode("");
      if (result.phoneChallenge) {
        setChallenge(result.phoneChallenge);
        setResendRemaining(60);
        setCode("");
        // Advance to the phone step before Firebase — a send failure must
        // surface on the phone screen (which has Resend), not bounce the
        // user back to a registration form whose OTP is already consumed.
        setStep("phone");
        try {
          await sendPartnerPhoneOtp(phone);
        } catch (cause) {
          console.warn("Partner phone OTP could not be sent.", cause);
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not send the SMS code. Use Resend to try again.",
          );
        }
      } else if (result.emailChallenge) {
        setChallenge(result.emailChallenge);
        setCode(
          __DEV__
            ? result.emailChallenge.developmentCode ?? ""
            : "",
        );
        setStep("email");
      } else {
        throw new Error("Registration did not include a verification challenge.");
      }
    } catch (cause) {
      console.warn("Partner registration could not be started.", cause);
      setError(
        isNetworkFailure(cause)
          ? text("networkUnavailable")
          : cause instanceof Error
            ? cause.message
            : "Registration could not start.",
      );
    } finally {
      setBusy(false);
    }
  };

  const verifyEmail = async (submittedCode = code) => {
    if (!challenge || !/^\d{6}$/.test(submittedCode)) {
      setError(text("emailOtpRequired"));
      return;
    }
    setBusy(true);
    setError("");
    let phoneChallenge;
    try {
      phoneChallenge = await verifyPartnerEmail({
        registrationId,
        challengeId: challenge.challengeId,
        code: submittedCode,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Email check failed.");
      setBusy(false);
      return;
    }
    // Email OTP is consumed — advance to the phone step BEFORE touching
    // Firebase so an auth/internal-error can never trap the user on a
    // dead "Check your email" screen.
    setChallenge(phoneChallenge);
    setResendRemaining(60);
    setCode("");
    setStep("phone");
    try {
      await sendPartnerPhoneOtp(phone);
    } catch (cause) {
      console.warn("Partner phone OTP could not be sent after email verify.", cause);
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not send the SMS code. Use Resend to try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const resendRegistrationEmailOtp = async () => {
    if (resendRemaining > 0 || !registrationId) return;
    setBusy(true);
    setError("");
    try {
      const nextChallenge = await resendPartnerRegistrationEmail({
        registrationId,
      });
      setChallenge(nextChallenge);
      setResendRemaining(60);
      setCode(__DEV__ ? nextChallenge.developmentCode ?? "" : "");
    } catch (cause) {
      setError(
        isNetworkFailure(cause)
          ? text("networkUnavailable")
          : cause instanceof Error
            ? cause.message
            : "A new verification code could not be sent.",
      );
    } finally {
      setBusy(false);
    }
  };

  const resendPhoneOtp = async () => {
    if (resendRemaining > 0 || !role) return;
    setBusy(true);
    setError("");
    try {
      const target = step === "signInPhoneOtp" ? otpLoginPhone : phone;
      const verificationId = await sendPartnerPhoneOtpFirebase(target);
      setFirebaseVerificationId(verificationId);
      setResendRemaining(60);
      setCode("");
    } catch (cause) {
      console.warn("Partner phone OTP could not be resent.", cause);
      setError(
        cause instanceof Error
          ? cause.message
          : "A new verification code could not be sent.",
      );
    } finally {
      setBusy(false);
    }
  };

  const verifyPhone = async (submittedCode = code) => {
    if (!role || !/^\d{6}$/.test(submittedCode) || !firebaseVerificationId) {
      setError(text("phoneOtpRequired"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const session = await verifyPartnerPhoneOtpFirebase({
        phoneNumber: phone,
        verificationId: firebaseVerificationId ?? "",
        code: submittedCode,
        context: {
          flow: "registration",
          role,
          registrationId,
        },
      });
      persistIntroCompletion();
      setPassword("");
      toVerification(session.applicationId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Phone check failed.");
    } finally {
      setBusy(false);
    }
  };

  const skipPhoneVerificationNow = async () => {
    if (!role || !registrationId) return;
    setBusy(true);
    setError("");
    try {
      const session = await skipPartnerPhoneVerification({
        registrationId,
        role,
        phoneNumber: requireE164Phone(phone),
      });
      persistIntroCompletion();
      setPassword("");
      toVerification(session.applicationId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Phone check failed.");
    } finally {
      setBusy(false);
    }
  };

  const requestPasswordReset = async () => {
    if (!role) {
      setError(text("invalidContact"));
      return;
    }
    const normalized = resetIdentifier.trim().replace(/[\s()-]/g, "");
    if (!/^\+?\d{8,15}$/.test(normalized)) {
      setError(text("invalidContact"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const e164 = requireE164Phone(normalized);
      const verificationId = await sendPartnerPhoneOtpFirebase(e164);
      setResetIdentifier(e164);
      setResetVerificationId(verificationId);
      setResetFirebaseToken("");
      setCode("");
      setStep("forgotCode");
    } catch (cause) {
      console.error("Could not request partner password reset.", cause);
      setError(cause instanceof Error ? cause.message : text("invalidContact"));
    } finally {
      setBusy(false);
    }
  };

  const verifyPasswordResetCode = async () => {
    if (!resetVerificationId || !/^\d{6}$/.test(code)) {
      setError(text("otpRequired"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const idToken = await confirmPartnerPhoneCredential(
        resetVerificationId,
        code,
      );
      setResetFirebaseToken(idToken);
      setCode("");
      setStep("newPassword");
    } catch (cause) {
      console.error("Partner password-reset code verification failed.", cause);
      setError(cause instanceof Error ? cause.message : text("otpRequired"));
    } finally {
      setBusy(false);
    }
  };

  const saveNewPassword = async () => {
    if (
      newPassword.length < 12 ||
      !/[a-z]/.test(newPassword) ||
      !/[A-Z]/.test(newPassword) ||
      !/\d/.test(newPassword)
    ) {
      setError(text("passwordRequirements"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(text("passwordMismatch"));
      return;
    }
    if (!resetFirebaseToken) {
      setError(text("otpExpired"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await resetPartnerPasswordPhone({
        phoneNumber: resetIdentifier,
        firebaseIdToken: resetFirebaseToken,
        newPassword,
      });
      setPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setResetFirebaseToken("");
      setStep("forgotDone");
    } catch (cause) {
      console.error("Partner password reset failed.", cause);
      setError(cause instanceof Error ? cause.message : text("invalidContact"));
    } finally {
      setBusy(false);
    }
  };

  const finishPasswordReset = () => {
    setPasswordResetDoneDialog(true);
  };

  const chooseLanguage = async (nextLanguage: (typeof APP_LANGUAGES)[number]["code"]) => {
    setLanguageError("");
    try {
      await setLanguage(nextLanguage);
      setLanguageMenuOpen(false);
    } catch (cause) {
      console.error("Could not change Vonix Business language.", cause);
      setLanguageError(
        cause instanceof Error ? cause.message : "Could not change language.",
      );
    }
  };

  const [cancelDialogVisible, setCancelDialogVisible] = useState(false);

  const hasRegistrationData =
    (step === "register" || step === "email" || step === "phone") &&
    Boolean(
      firstName.trim() ||
        middleName.trim() ||
        lastName.trim() ||
        email.trim() ||
        password ||
        (phone && phone !== "+374") ||
        code ||
        registrationId ||
        challenge ||
        firebaseVerificationId,
    );

  const confirmCancelRegistration = useCallback(() => {
    setCancelDialogVisible(false);
    setFirstName("");
    setMiddleName("");
    setLastName("");
    setBirthDate("");
    setPhone("+374");
    setEmail("");
    setPassword("");
    setRegistrationId("");
    setChallenge(null);
    setFirebaseVerificationId("");
    setCode("");
    setPartnerAgreementAccepted(false);
    setRegistrationAttempted(false);
    setError("");
    setStep("roles");
  }, []);

  const requestExit = useCallback(() => {
    if (hasRegistrationData) {
      selectionHaptic();
      setCancelDialogVisible(true);
      return;
    }
    goBack();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasRegistrationData, step]);

  usePreventRemove(hasRegistrationData, requestExit);

  const goBack = () => {
    setError("");
    if (step === "intro" || step === "roles") return;
    if (step === "access") setStep("roles");
    else if (step === "login" || step === "register") setStep("access");
    else if (step === "email") setStep("register");
    else if (step === "phone") setStep("email");
    else if (step === "signInPhone" || step === "signInPhoneOtp" ||
      step === "signInEmail" || step === "signInEmailOtp") {
      setStep("login");
    }
    else if (step === "forgot") setStep("login");
    else if (step === "forgotCode") setStep("forgot");
    else if (step === "newPassword") setStep("forgotCode");
    else if (step === "forgotDone") setStep("login");
  };

  const title =
    step === "roles"
      ? "Vonix Business"
      : step === "access"
        ? roleName(role ?? "ride_driver")
        : step === "login"
          ? text("signInTitle")
          : step === "register"
            ? text("registerTitle")
            : step === "email" || step === "signInEmailOtp"
              ? text("emailOtpTitle")
              : step === "phone" || step === "signInPhoneOtp"
                ? text("phoneOtpTitle")
                : step === "signInPhone" || step === "signInEmail"
                  ? text("signInTitle")
                : step === "forgot"
                  ? text("forgotTitle")
                  : step === "forgotCode"
                    ? text("resetCodeTitle")
                    : step === "newPassword"
                      ? text("newPasswordTitle")
                      : step === "forgotDone"
                        ? text("resetDoneTitle")
                        : "Vonix Business";

  const languageControl = (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={text("language")}
      accessibilityState={{ expanded: languageMenuOpen }}
      onPress={() => {
        setLanguageError("");
        setLanguageMenuOpen(true);
      }}
      style={styles.languageTrigger}
    >
      <Text style={styles.languageFlag}>{languageFlag(language)}</Text>
      <Text style={styles.languageTriggerText}>{language.toUpperCase()}</Text>
      <Ionicons name="chevron-down" size={14} color={tokens.colors.muted} />
    </TouchableOpacity>
  );

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? insets.top : 0}
        style={styles.flex}
      >
        {step === "intro" || step === "roles" ? (
          <View style={styles.welcomeHeader}>
            <View style={styles.welcomeBrand}>
              <Image
                source={
                  darkMode
                    ? require("@/assets/images/business-logo-dark.png")
                    : require("@/assets/images/business-logo-light.png")
                }
                accessibilityLabel="Vonix Business logo"
                resizeMode="contain"
                style={styles.welcomeLogo}
              />
              <Text style={styles.welcomeBrandTitle}>Vonix Business</Text>
            </View>
            {languageControl}
          </View>
        ) : (
          <ScreenHeader
            title={title}
            buttonMode="back"
            onClose={requestExit}
          />
        )}
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {step === "intro" ? (
            <View style={styles.introFlow}>
              <ScrollView
                ref={introPager}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={(event) =>
                  setIntroPage(
                    Math.min(
                      introSlides.length - 1,
                      Math.max(
                        0,
                        Math.round(event.nativeEvent.contentOffset.x / (width - 40)),
                      ),
                    ),
                  )
                }
              >
                {introSlides.map((slide, index) => (
                  <View key={slide.title} style={[styles.introSlide, { width: width - 40 }]}>
                    <View style={styles.introArtwork}>
                      <View style={styles.introIconHalo}>
                        <Ionicons
                          name={slide.icon}
                          size={52}
                          color={tokens.colors.textMuted}
                        />
                      </View>
                      <View style={styles.introMiniIcons}>
                        <Ionicons name="car-outline" size={22} color={tokens.colors.muted} />
                        <Ionicons name="storefront-outline" size={22} color={tokens.colors.muted} />
                        <Ionicons name="restaurant-outline" size={22} color={tokens.colors.muted} />
                      </View>
                    </View>
                    <Text style={styles.heading}>{text(slide.title)}</Text>
                    <Text style={styles.description}>{text(slide.body)}</Text>
                    <Text style={styles.slideCounter}>
                      {index + 1} / {introSlides.length}
                    </Text>
                  </View>
                ))}
              </ScrollView>
              <View style={styles.introFooter}>
                <View style={styles.introDots}>
                  {introSlides.map((slide, index) => (
                    <View
                      key={slide.title}
                      style={[
                        styles.introDot,
                        index === introPage && styles.introDotActive,
                      ]}
                    />
                  ))}
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => {
                    if (introPage === introSlides.length - 1) {
                      finishIntro();
                    } else {
                      const nextPage = introPage + 1;
                      introPager.current?.scrollTo({
                        x: nextPage * (width - 40),
                        animated: true,
                      });
                      setIntroPage(nextPage);
                    }
                  }}
                  style={styles.primaryButton}
                >
                  <Text style={styles.primaryLabel}>
                    {text(introPage === introSlides.length - 1 ? "start" : "next")}
                  </Text>
                </TouchableOpacity>
                {introPage < introSlides.length - 1 ? (
                  <TextButton label={text("skip")} onPress={finishIntro} />
                ) : null}
              </View>
            </View>
          ) : null}

          {step === "roles" ? (
            <>
              <View style={styles.intro}>
                <Text style={styles.heading}>{text("choose")}</Text>
                <Text style={styles.description}>{text("chooseBody")}</Text>
              </View>
              {(() => {
                const roleCardWidth = Math.min(width - 56, 400);
                const roleCardGap = 14;
                const roleCardInset = Math.max((width - roleCardWidth) / 2, 12);
                const selectRole = (card: PartnerRole) => {
                  selectionHaptic();
                  setRole(card);
                  setPartnerAgreementAccepted(false);
                  setStep("access");
                  setError("");
                };
                return (
                  <>
                    <FlatList
                      data={roleCards}
                      keyExtractor={(card) => card}
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      snapToInterval={roleCardWidth + roleCardGap}
                      snapToAlignment="start"
                      decelerationRate="fast"
                      disableIntervalMomentum
                      contentContainerStyle={{
                        paddingHorizontal: roleCardInset,
                        gap: roleCardGap,
                      }}
                      onMomentumScrollEnd={(event) => {
                        const next = Math.max(
                          0,
                          Math.min(
                            roleCards.length - 1,
                            Math.round(
                              event.nativeEvent.contentOffset.x /
                                (roleCardWidth + roleCardGap),
                            ),
                          ),
                        );
                        if (next !== activeRoleIndex) {
                          setActiveRoleIndex(next);
                          selectionHaptic();
                        }
                      }}
                      renderItem={({ item: card }) => (
                        <View
                          style={[
                            styles.roleShowcaseCard,
                            { width: roleCardWidth },
                          ]}
                        >
                          <PartnerArtwork role={card} />
                          <Text style={styles.roleShowcaseTitle}>
                            {roleName(card)}
                          </Text>
                          <Text style={styles.roleShowcaseDesc}>
                            {text(roleDescriptionKey[card] ?? "partnersBody")}
                          </Text>
                          <View style={styles.roleHighlightChip}>
                            <Ionicons
                              name="flash"
                              size={13}
                              color={tokens.colors.textMuted}
                            />
                            <Text style={styles.roleHighlightText}>
                              {text(roleHighlightKey[card] ?? "ordersBody")}
                            </Text>
                          </View>
                          {(() => {
                            const benchmark = benchmarks?.[card];
                            const amount =
                              benchmark?.avgTripFareAmd ??
                              benchmark?.avgOrderValueAmd;
                            if (typeof amount !== "number" || amount <= 0) {
                              return null;
                            }
                            const key =
                              benchmark?.avgTripFareAmd != null
                                ? "benchmarkTrip"
                                : "benchmarkOrder";
                            return (
                              <Text style={styles.roleBenchmarkText}>
                                {text(key).replace(
                                  "{amount}",
                                  formatAmd(amount),
                                )}
                              </Text>
                            );
                          })()}
                          <TouchableOpacity
                            accessibilityRole="button"
                            onPress={() => selectRole(card)}
                            style={[
                              styles.primaryButton,
                              styles.roleShowcaseCta,
                            ]}
                          >
                            <Text style={styles.primaryLabel}>
                              {text("continue")}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    />
                    <View style={styles.roleDots}>
                      {roleCards.map((card, index) => (
                        <View
                          key={card}
                          style={[
                            styles.roleDot,
                            index === activeRoleIndex && styles.roleDotActive,
                          ]}
                        />
                      ))}
                    </View>
                  </>
                );
              })()}
              {__DEV__ ? (
                <TextButton
                  label="Open local driver test login"
                  onPress={() => router.replace("/driver/dashboard")}
                />
              ) : null}
            </>
          ) : null}

          {step === "access" ? (
            <View style={styles.accessPanel}>
              <PartnerArtwork role={role} />
              <Text style={styles.heading}>
                {textWith("welcome", { service: roleName(role ?? "ride_driver") })}
              </Text>
              <Text style={styles.description}>{text("signInToContinue")}</Text>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setStep("login")}
                style={styles.primaryButton}
              >
                <Text style={styles.primaryLabel}>{text("signIn")}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setStep("register")}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryLabel}>{text("createAccount")}</Text>
              </TouchableOpacity>
              <Text style={styles.privacyNote}>{text("privacy")}</Text>
            </View>
          ) : null}

          {step === "login" ? (
            <View style={styles.form}>
              <View style={styles.segmented}>
                {(["phone", "email"] as const).map((tab) => (
                  <TouchableOpacity
                    key={tab}
                    accessibilityRole="button"
                    onPress={() => {
                      setLoginTab(tab);
                      setError("");
                    }}
                    style={[
                      styles.segment,
                      loginTab === tab && styles.segmentActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.segmentLabel,
                        loginTab === tab && styles.segmentLabelActive,
                      ]}
                    >
                      {text(
                        tab === "phone" ? "loginModePhone" : "loginModeEmail",
                      )}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {loginTab === "phone" ? (
                <>
                  <Text style={styles.description}>{text("otpLoginHelp")}</Text>
                  <Field label={text("phone")}>
                    <PhoneNumberInput
                      autoComplete="tel"
                      onChangeText={setOtpLoginPhone}
                      placeholder="+374 XXXXXXXXX"
                      placeholderTextColor={tokens.colors.muted}
                      style={styles.input}
                      value={otpLoginPhone}
                    />
                  </Field>
                  <SubmitButton
                    busy={busy}
                    disabled={serverUnavailable}
                    error={error}
                    label={text("sendCode")}
                    onPress={() => void startOtpSignIn()}
                  />
                </>
              ) : (
                <>
                  <Text style={styles.description}>
                    {text("accountIdentifierHelp")}
                  </Text>
                  <Field label={text("phoneOrEmail")}>
                    <TextInput
                      autoCapitalize="none"
                      autoComplete="username"
                      autoCorrect={false}
                      keyboardType="email-address"
                      onChangeText={setIdentifier}
                      placeholder={text("phoneOrEmailPlaceholder")}
                      placeholderTextColor={tokens.colors.muted}
                      style={styles.input}
                      value={identifier}
                    />
                  </Field>
                  <Field label={text("password")}>
                    <TextInput
                      autoComplete="current-password"
                      onChangeText={setPassword}
                      placeholder={text("passwordPlaceholder")}
                      placeholderTextColor={tokens.colors.muted}
                      secureTextEntry
                      style={styles.input}
                      value={password}
                    />
                  </Field>
                  <SubmitButton
                    busy={busy}
                    disabled={serverUnavailable}
                    error={error}
                    label={text("signIn")}
                    onPress={() => void login()}
                  />
                  <TextButton
                    label={text("forgotPassword")}
                    onPress={() => {
                      setResetIdentifier(identifier);
                      setCode("");
                      setError("");
                      setStep("forgot");
                    }}
                  />
                </>
              )}

              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => {
                  setError("");
                  setRegStep(1);
                  setStep("register");
                }}
                style={styles.createAccountCard}
              >
                <Text style={styles.createAccountLabel}>
                  {text("createNewAccount")}
                </Text>
              </TouchableOpacity>
              {__DEV__ && role === "ride_driver" ? (
                <TextButton
                  label="Use local driver test login"
                  onPress={() => router.replace("/driver/dashboard")}
                />
              ) : null}
            </View>
          ) : null}

          {step === "register" ? (
            <View style={styles.form}>
              <View style={styles.roleHeader}>
                <PartnerArtwork role={role} compact />
                <View style={styles.roleCardCopy}>
                  <Text style={styles.roleCardTitle}>
                    {roleName(role ?? "ride_driver")}
                  </Text>
                  <Text style={styles.stepHeader}>
                    {textWith("stepOf", {
                      current: String(regStep),
                      total: "3",
                    })}{" "}
                    ·{" "}
                    {text(
                      regStep === 1
                        ? "stepPersonal"
                        : regStep === 2
                          ? "stepContact"
                          : "stepSecurity",
                    )}
                  </Text>
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => {
                    setError("");
                    setStep("roles");
                  }}
                  style={styles.roleCardChange}
                >
                  <Text style={styles.roleCardChangeLabel}>
                    {text("changeType")}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={styles.stepDots}>
                {[1, 2, 3].map((dot) => (
                  <View
                    key={dot}
                    style={[
                      styles.stepDot,
                      regStep >= dot && styles.stepDotActive,
                    ]}
                  />
                ))}
              </View>

              {regStep === 1 ? (
                <>
                  <Field label={text("name")}>
                    <TextInput
                      autoCapitalize="words"
                      autoComplete="given-name"
                      onChangeText={setFirstName}
                      placeholder={text("firstName")}
                      placeholderTextColor={tokens.colors.muted}
                      style={[
                        styles.input,
                        registrationFieldError(firstName.trim().length < 2) &&
                          styles.inputInvalid,
                      ]}
                      value={firstName}
                    />
                  </Field>
                  {showMiddleName ? (
                    <Field label={text("middleName")}>
                      <TextInput
                        autoCapitalize="words"
                        onChangeText={setMiddleName}
                        placeholder={text("middleNamePlaceholder")}
                        placeholderTextColor={tokens.colors.muted}
                        style={styles.input}
                        value={middleName}
                      />
                    </Field>
                  ) : (
                    <TextButton
                      label={text("addMiddleName")}
                      onPress={() => setShowMiddleName(true)}
                    />
                  )}
                  <Field label={text("surname")}>
                    <TextInput
                      autoCapitalize="words"
                      autoComplete="family-name"
                      onChangeText={setLastName}
                      placeholder={text("surnamePlaceholder")}
                      placeholderTextColor={tokens.colors.muted}
                      style={[
                        styles.input,
                        registrationFieldError(lastName.trim().length < 2) &&
                          styles.inputInvalid,
                      ]}
                      value={lastName}
                    />
                  </Field>
                  <Field label={text("birthDate")}>
                    <NativeDatePickerField
                      accessibilityLabel={text("birthDate")}
                      cancelLabel={text("datePickerCancel")}
                      doneLabel={text("datePickerDone")}
                      maximumDate={latestAdultBirthDate()}
                      onChange={setBirthDate}
                      placeholder="YYYY-MM-DD"
                      invalid={registrationFieldError(
                        !isAdultBirthDate(birthDate),
                      )}
                      value={birthDate}
                    />
                  </Field>
                  <SubmitButton
                    busy={busy}
                    disabled={serverUnavailable}
                    error={error}
                    label={text("next")}
                    onPress={() => {
                      setRegistrationAttempted(true);
                      if (
                        firstName.trim().length < 2 ||
                        lastName.trim().length < 2 ||
                        !isAdultBirthDate(birthDate)
                      ) {
                        setError(text("registrationInvalid"));
                        return;
                      }
                      setError("");
                      setRegStep(2);
                    }}
                  />
                </>
              ) : null}

              {regStep === 2 ? (
                <>
                  <Field label={text("phone")}>
                    <PhoneNumberInput
                      autoComplete="tel"
                      onChangeText={setPhone}
                      placeholder="+374 XXXXXXXXX"
                      placeholderTextColor={tokens.colors.muted}
                      style={[
                        styles.input,
                        registrationFieldError(!isValidE164Phone(phone)) &&
                          styles.inputInvalid,
                      ]}
                      value={phone}
                    />
                  </Field>
                  <Field label={text("email")}>
                    <TextInput
                      autoCapitalize="none"
                      autoComplete="email"
                      keyboardType="email-address"
                      onChangeText={setEmail}
                      placeholder="name@example.com"
                      placeholderTextColor={tokens.colors.muted}
                      style={[
                        styles.input,
                        registrationFieldError(
                          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
                            email.trim(),
                          ),
                        ) && styles.inputInvalid,
                      ]}
                      value={email}
                    />
                  </Field>
                  <SubmitButton
                    busy={busy}
                    disabled={serverUnavailable}
                    error={error}
                    label={text("next")}
                    onPress={() => {
                      setRegistrationAttempted(true);
                      if (
                        !isValidE164Phone(phone) ||
                        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
                      ) {
                        setError(text("registrationInvalid"));
                        return;
                      }
                      setError("");
                      setRegStep(3);
                    }}
                  />
                  <TextButton
                    label={t("common.back")}
                    onPress={() => {
                      setError("");
                      setRegStep(1);
                    }}
                  />
                </>
              ) : null}

              {regStep === 3 ? (
                <>
                  <Field label={text("passwordRule")}>
                    <View style={styles.passwordInputContainer}>
                      <TextInput
                        autoCapitalize="none"
                        autoComplete="new-password"
                        autoCorrect={false}
                        onChangeText={setPassword}
                        placeholder={text("newPasswordPlaceholder")}
                        placeholderTextColor={tokens.colors.muted}
                        secureTextEntry={!registrationPasswordVisible}
                        style={[
                          styles.input,
                          styles.passwordInput,
                          registrationFieldError(
                            !registrationPasswordValid,
                          ) && styles.inputInvalid,
                        ]}
                        value={password}
                      />
                      <TouchableOpacity
                        accessibilityLabel={text(
                          registrationPasswordVisible
                            ? "hidePassword"
                            : "showPassword",
                        )}
                        accessibilityRole="button"
                        onPress={() =>
                          setRegistrationPasswordVisible(
                            (visible) => !visible,
                          )
                        }
                        style={styles.passwordVisibilityButton}
                      >
                        <Ionicons
                          name={
                            registrationPasswordVisible
                              ? "eye-off-outline"
                              : "eye-outline"
                          }
                          size={22}
                          color={tokens.colors.muted}
                        />
                      </TouchableOpacity>
                    </View>
                    <Text style={styles.passwordRequirements}>
                      {text("registrationPasswordRequirements")}
                    </Text>
                  </Field>
                  <View style={styles.agreementCard}>
                    <Text style={styles.agreementTitle}>
                      {t(
                        role &&
                          [
                            "restaurant",
                            "retail_shop",
                            "grocery_store",
                          ].includes(role)
                          ? "legal.partner.merchant.title"
                          : "legal.partner.driver.title",
                      )}
                    </Text>
                    <Text style={styles.agreementText}>
                      {t(
                        role &&
                          [
                            "restaurant",
                            "retail_shop",
                            "grocery_store",
                          ].includes(role)
                          ? "legal.partner.merchant.body"
                          : "legal.partner.driver.body",
                      )}
                    </Text>
                    <TouchableOpacity
                      accessibilityRole="checkbox"
                      accessibilityState={{
                        checked: partnerAgreementAccepted,
                      }}
                      onPress={() =>
                        setPartnerAgreementAccepted((accepted) => !accepted)
                      }
                      style={styles.agreementAcceptRow}
                    >
                      <Ionicons
                        name={
                          partnerAgreementAccepted
                            ? "checkbox"
                            : "square-outline"
                        }
                        size={21}
                        color={
                          partnerAgreementAccepted
                            ? tokens.colors.textMuted
                            : tokens.colors.muted
                        }
                      />
                      <Text style={styles.agreementAcceptText}>
                        {t("legal.partner.accept")}
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.privacyNote}>
                    {text("otpRegistrationNote")}
                  </Text>
                  <SubmitButton
                    busy={busy}
                    disabled={serverUnavailable}
                    error={error}
                    label={text("continue")}
                    onPress={() => void startRegistration()}
                  />
                  <TextButton
                    label={t("common.back")}
                    onPress={() => {
                      setError("");
                      setRegStep(2);
                    }}
                  />
                </>
              ) : null}
            </View>
          ) : null}

          {step === "signInPhone" ? (
            <View style={styles.form}>
              <Text style={styles.description}>{text("otpLoginHelp")}</Text>
              <Field label={text("phone")}>
                <PhoneNumberInput
                  autoComplete="tel"
                  onChangeText={setOtpLoginPhone}
                  placeholder="+374 XXXXXXXXX"
                  placeholderTextColor={tokens.colors.muted}
                  style={styles.input}
                  value={otpLoginPhone}
                />
              </Field>
              <SubmitButton
                busy={busy}
                disabled={serverUnavailable}
                error={error}
                label={text("sendCode")}
                onPress={() => void startOtpSignIn()}
              />
            </View>
          ) : null}

          {step === "signInEmail" ? (
            <View style={styles.form}>
              <Text style={styles.description}>{text("emailOtpLoginHelp")}</Text>
              <Field label={text("email")}>
                <TextInput
                  autoCapitalize="none"
                  autoComplete="email"
                  autoCorrect={false}
                  keyboardType="email-address"
                  onChangeText={setOtpLoginEmail}
                  placeholder="name@example.com"
                  placeholderTextColor={tokens.colors.muted}
                  style={styles.input}
                  value={otpLoginEmail}
                />
              </Field>
              <SubmitButton
                busy={busy}
                disabled={serverUnavailable}
                error={error}
                label={text("sendCode")}
                onPress={() => void startEmailOtpSignIn()}
              />
            </View>
          ) : null}

          {step === "email" ||
          step === "phone" ||
          step === "signInPhoneOtp" ||
          step === "signInEmailOtp" ? (
            <View style={styles.form}>
              <View style={styles.otpIcon}>
                <Ionicons
                  name={step === "email" || step === "signInEmailOtp"
                    ? "mail-outline"
                    : "phone-portrait-outline"}
                  size={28}
                  color={tokens.colors.textMuted}
                />
              </View>
              <Text style={styles.heading}>
                {text(step === "email" || step === "signInEmailOtp"
                  ? "emailOtpTitle"
                  : "phoneOtpTitle")}
              </Text>
              <Text style={styles.description}>
                {textWith("otpHelp", {
                  time: challenge
                    ? new Date(challenge.expiresAt).toLocaleTimeString()
                    : "--:--",
                })}
              </Text>
              <TextInput
                accessibilityLabel={text(
                  step === "email" || step === "signInEmailOtp"
                    ? "emailOtpLabel"
                    : "phoneOtpLabel",
                )}
                keyboardType="number-pad"
                maxLength={6}
                onChangeText={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                placeholderTextColor={tokens.colors.muted}
                style={[styles.input, styles.codeInput]}
                value={code}
              />
              {__DEV__ &&
              challenge?.developmentCode ? (
                <Text style={styles.developmentCode}>
                  Development verification code: {challenge.developmentCode}
                </Text>
              ) : null}
              {step === "phone" || step === "signInPhoneOtp" ||
              step === "signInEmailOtp" ? (
                <View
                  accessibilityLabel={textWith("otpResendCountdown", {
                    seconds: String(resendRemaining),
                  })}
                  accessibilityRole="progressbar"
                  style={styles.resendTimer}
                >
                  <View style={styles.resendTrack}>
                    <Animated.View
                      style={[
                        styles.resendProgress,
                        {
                          transform: [
                            { translateX: resendProgress.interpolate({
                              inputRange: [0, 1],
                              outputRange: [-240, 0],
                            }) },
                          ],
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.resendCountdown}>
                    {resendRemaining > 0
                      ? textWith("otpResendCountdown", {
                          seconds: String(resendRemaining),
                        })
                      : text("otpResendReady")}
                  </Text>
                </View>
              ) : null}
              <SubmitButton
                busy={busy}
                disabled={serverUnavailable}
                error={error}
                label={text(
                  step === "email"
                    ? "verifyEmail"
                    : step === "phone"
                      ? "verifyPhone"
                      : "verifyCode",
                )}
                onPress={() => {
                  if (step === "email") void verifyEmail();
                  else if (step === "phone") void verifyPhone();
                  else if (step === "signInEmailOtp") void verifyEmailOtpSignIn();
                  else void verifyOtpSignIn();
                }}
              />
              {__DEV__ && challenge?.developmentCode ? (
                <TextButton
                  label={text("skip")}
                  onPress={() => {
                    if (step === "email") {
                      void verifyEmail(challenge.developmentCode);
                    } else if (step === "phone") {
                      void verifyPhone(challenge.developmentCode);
                    } else if (step === "signInEmailOtp") {
                      void verifyEmailOtpSignIn(challenge.developmentCode);
                    } else {
                      void verifyOtpSignIn(challenge.developmentCode);
                    }
                  }}
                />
              ) : null}
              {(step === "phone" || step === "signInPhoneOtp") &&
              resendRemaining === 0 ? (
                <TextButton
                  label={text("otpResend")}
                  onPress={() => void resendPhoneOtp()}
                />
              ) : null}
              {step === "phone" && smsDeliveryEnabled === false ? (
                <TextButton
                  label={text("skipPhoneVerification")}
                  onPress={() => void skipPhoneVerificationNow()}
                />
              ) : null}
              {step === "signInEmailOtp" && resendRemaining === 0 ? (
                <TextButton
                  label={text("otpResend")}
                  onPress={() => void resendEmailOtpSignIn()}
                />
              ) : null}
              {step === "email" && resendRemaining === 0 ? (
                <TextButton
                  label={text("otpResend")}
                  onPress={() => void resendRegistrationEmailOtp()}
                />
              ) : null}
            </View>
          ) : null}

          {step === "forgot" ? (
            <View style={styles.form}>
              <Text style={styles.description}>{text("forgotHelp")}</Text>
              <Field label={text("phone")}>
                <TextInput
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="phone-pad"
                  onChangeText={setResetIdentifier}
                  placeholder={text("phoneOrEmailPlaceholder")}
                  placeholderTextColor={tokens.colors.muted}
                  style={styles.input}
                  value={resetIdentifier}
                />
              </Field>
              <SubmitButton
                busy={busy}
                disabled={serverUnavailable}
                error={error}
                label={text("sendCode")}
                onPress={() => void requestPasswordReset()}
              />
            </View>
          ) : null}

          {step === "forgotCode" ? (
            <View style={styles.form}>
              <Text style={styles.description}>
                {textWith("resetCodeHelp", {
                  channel: resetIdentifier,
                  time: "10:00",
                })}
              </Text>
              <TextInput
                accessibilityLabel={text("emailOtpLabel")}
                autoComplete="one-time-code"
                keyboardType="number-pad"
                maxLength={6}
                onChangeText={setCode}
                placeholder="000000"
                placeholderTextColor={tokens.colors.muted}
                style={[styles.input, styles.codeInput]}
                value={code}
              />
              <SubmitButton
                busy={busy}
                disabled={serverUnavailable}
                error={error}
                label={text("verifyCode")}
                onPress={() => void verifyPasswordResetCode()}
              />
            </View>
          ) : null}

          {step === "newPassword" ? (
            <View style={styles.form}>
              <Text style={styles.description}>{text("newPasswordHelp")}</Text>
              <Field label={text("passwordRule")}>
                <TextInput
                  autoComplete="new-password"
                  onChangeText={setNewPassword}
                  placeholder={text("newPasswordPlaceholder")}
                  placeholderTextColor={tokens.colors.muted}
                  secureTextEntry
                  style={styles.input}
                  value={newPassword}
                />
              </Field>
              <Field label={text("confirmPassword")}>
                <TextInput
                  autoComplete="new-password"
                  onChangeText={setConfirmPassword}
                  placeholder={text("confirmPasswordPlaceholder")}
                  placeholderTextColor={tokens.colors.muted}
                  secureTextEntry
                  style={styles.input}
                  value={confirmPassword}
                />
              </Field>
              <SubmitButton
                busy={busy}
                disabled={serverUnavailable}
                error={error}
                label={text("resetPassword")}
                onPress={() => void saveNewPassword()}
              />
            </View>
          ) : null}

          {step === "forgotDone" ? (
            <View style={styles.accessPanel}>
              <View style={styles.otpIcon}>
                <Ionicons
                  name="checkmark-circle-outline"
                  size={30}
                  color={tokens.colors.success}
                />
              </View>
              <Text style={styles.heading}>{text("resetDoneTitle")}</Text>
              <Text style={styles.description}>
                {textWith("resetDoneBody", {
                  service: role ? roleName(role) : "",
                })}
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={finishPasswordReset}
                style={styles.primaryButton}
              >
                <Text style={styles.primaryLabel}>{text("done")}</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </ScrollView>
        <BottomSheet
          visible={languageMenuOpen && (step === "intro" || step === "roles")}
          title={text("language")}
          onClose={() => setLanguageMenuOpen(false)}
        >
              {APP_LANGUAGES.map((item) => {
                const selected = item.code === language;
                return (
                  <TouchableOpacity
                    key={item.code}
                    accessibilityRole="button"
                    accessibilityLabel={item.nativeLabel}
                    accessibilityState={{ selected }}
                    onPress={() => void chooseLanguage(item.code)}
                    style={styles.languageOption}
                  >
                    <Text style={styles.languageFlag}>{languageFlag(item.code)}</Text>
                    <Text style={styles.languageOptionName}>{item.nativeLabel}</Text>
                    <Text style={styles.languageOptionEnglish}>{item.label}</Text>
                    {selected ? (
                      <Ionicons
                        name="checkmark-circle"
                        size={20}
                        color={tokens.colors.textMuted}
                      />
                    ) : null}
                  </TouchableOpacity>
                );
              })}
              {languageError ? (
                <Text accessibilityRole="alert" style={styles.languageError}>
                  {languageError}
                </Text>
              ) : null}
        </BottomSheet>
      </KeyboardAvoidingView>
      <Dialog
        visible={passwordResetDoneDialog}
        title={text("resetDoneTitle")}
        description={textWith("resetDoneBody", {
          service: role ? roleName(role) : "",
        })}
        onClose={() => setPasswordResetDoneDialog(false)}
      >
        <PrimaryButton
          label={text("ok")}
          onPress={() => {
            setPasswordResetDoneDialog(false);
            setIdentifier(resetIdentifier);
            setCode("");
            setError("");
            setStep("login");
          }}
        />
      </Dialog>
      <CancelRegistrationDialog
        visible={cancelDialogVisible}
        onKeepEditing={() => setCancelDialogVisible(false)}
        onConfirm={confirmCancelRegistration}
        title={text("cancelRegistrationTitle")}
        message={text("cancelRegistrationBody")}
        keepLabel={text("keepEditing")}
        confirmLabel={text("yesCancel")}
      />
    </SafeAreaView>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const { styles } = usePartnerOnboardingTheme();
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {children}
    </View>
  );
}

function SubmitButton({
  busy,
  disabled = false,
  error,
  label,
  onPress,
}: {
  busy: boolean;
  disabled?: boolean;
  error: string;
  label: string;
  onPress: () => void;
}) {
  const { tokens, styles } = usePartnerOnboardingTheme();
  return (
    <>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <TouchableOpacity
        accessibilityRole="button"
        disabled={busy || disabled}
        onPress={onPress}
        style={[styles.primaryButton, (busy || disabled) && styles.disabled]}
      >
        {busy ? (
          <ActivityIndicator color={tokens.colors.onPrimary} />
        ) : (
          <Text style={styles.primaryLabel}>{label}</Text>
        )}
      </TouchableOpacity>
    </>
  );
}

function TextButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  const { styles } = usePartnerOnboardingTheme();
  return (
    <TouchableOpacity accessibilityRole="button" onPress={onPress} style={styles.textButton}>
      <Text style={styles.textButtonLabel}>{label}</Text>
    </TouchableOpacity>
  );
}

function usePartnerOnboardingTheme() {
  const tokens = useTokens();
  return { tokens, styles: createStyles(tokens) };
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  flex: { flex: 1 },
  languageTrigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    minHeight: tokens.sizes.touchTarget,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.divider,
    backgroundColor: tokens.colors.surface,
  },
  languageTriggerText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "600",
  },
  languageFlag: { fontSize: 19, lineHeight: 24 },
  languageModalRoot: {
    flex: 1,
    justifyContent: "flex-start",
    alignItems: "flex-end",
    paddingTop: 112,
    paddingHorizontal: 18,
  },
  languageModalScrim: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "transparent",
  },
  languageMenu: {
    width: 250,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "rgba(59,130,246,0.28)",
    backgroundColor: tokens.colors.surface,
  },
  languageMenuHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
    paddingVertical: 8,
  },
  languageMenuTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "700",
  },
  languageOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    minHeight: tokens.sizes.touchTarget,
    paddingHorizontal: tokens.spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: tokens.colors.divider,
  },
  welcomeLogo: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: tokens.colors.onPrimary,
  },
  languageOptionName: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "500",
  },
  languageOptionEnglish: {
    color: tokens.colors.textMuted,
    fontSize: 11,
  },
  languageError: {
    marginTop: 4,
    color: tokens.colors.danger,
    fontSize: 10,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: tokens.spacing.screen,
    paddingTop: 4,
    paddingBottom: 8,
  },
  welcomeHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: tokens.spacing.screen,
    paddingTop: 4,
    paddingBottom: 8,
  },
  welcomeBrand: { flexDirection: "row", alignItems: "center", gap: 10 },
  welcomeBrandTitle: {
    color: tokens.colors.text,
    fontSize: 19,
    fontWeight: "700",
  },
  content: { padding: tokens.spacing.screen, paddingBottom: 40, gap: tokens.spacing.md },
  introFlow: { flex: 1, justifyContent: "space-between", gap: 16 },
  introSlide: {
    minHeight: 470,
    alignItems: "flex-start",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  introArtwork: {
    width: "100%",
    height: 235,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 24,
    backgroundColor: "transparent",
  },
  introIconHalo: {
    width: 124,
    height: 124,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 42,
    backgroundColor: tokens.colors.primarySoft,
  },
  introMiniIcons: {
    position: "absolute",
    right: 26,
    bottom: 20,
    flexDirection: "row",
    gap: 16,
    padding: 12,
    borderRadius: 16,
    backgroundColor: tokens.colors.surface,
  },
  slideCounter: {
    marginTop: 10,
    color: tokens.colors.textMuted,
    fontSize: 11,
    fontWeight: "700",
  },
  introFooter: { gap: 10 },
  introDots: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    marginBottom: 2,
  },
  introDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: tokens.colors.divider,
  },
  introDotActive: {
    width: 22,
    backgroundColor: tokens.colors.primary,
  },
  intro: { marginBottom: 5 },
  eyebrow: {
    color: tokens.colors.textMuted,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.3,
  },
  heading: {
    color: tokens.colors.text,
    fontSize: tokens.typography.screenTitle.fontSize,
    lineHeight: tokens.typography.screenTitle.lineHeight,
    fontWeight: tokens.typography.screenTitle.fontWeight,
    marginTop: 8,
  },
  description: {
    color: tokens.colors.textMuted,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 7,
    marginBottom: 11,
  },
  roleCard: {
    minHeight: 88,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.divider,
    backgroundColor: tokens.colors.surface,
  },
  roleIcon: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.primarySoft,
  },
  roleCopy: { flex: 1, gap: tokens.spacing.xs },
  roleTitle: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  roleDescription: {
    maxWidth: 190,
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
  },
  roleShowcaseCard: {
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.divider,
    backgroundColor: tokens.colors.surface,
    padding: tokens.spacing.md,
    paddingBottom: tokens.spacing.lg,
    alignItems: "center",
    gap: tokens.spacing.sm,
  },
  roleShowcaseTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle?.fontSize ?? 20,
    fontWeight: "800",
    textAlign: "center",
  },
  roleShowcaseDesc: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: 20,
    textAlign: "center",
  },
  roleHighlightChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "stretch",
    justifyContent: "center",
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: tokens.colors.primarySoft,
  },
  roleHighlightText: {
    flexShrink: 1,
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.captionSmall?.fontSize ?? 12,
    fontWeight: "600",
    textAlign: "center",
  },
  roleBenchmarkText: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.captionSmall?.fontSize ?? 12,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    textAlign: "center",
  },
  roleShowcaseCta: {
    alignSelf: "stretch",
    marginTop: tokens.spacing.xs,
  },
  roleDots: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 6,
    marginTop: tokens.spacing.md,
    marginBottom: tokens.spacing.sm,
  },
  roleDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: tokens.colors.divider,
  },
  roleDotActive: {
    width: 18,
    backgroundColor: tokens.colors.primary,
  },
  accessPanel: {
    flex: 1,
    justifyContent: "center",
    gap: 12,
    paddingBottom: 34,
  },
  accessArtwork: {
    width: "100%",
    height: 228,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  loginArtwork: {
    height: 108,
    marginBottom: 3,
  },
  accessArtworkImage: {
    width: "96%",
    height: "96%",
  },
  loginArtworkImage: {
    width: "100%",
    height: "100%",
  },
  rideAccessImage: {
    width: "100%",
    height: "100%",
  },
  cargoAccessImage: {
    width: "100%",
    height: "88%",
  },
  mopedAccessImage: {
    width: "91%",
    height: "96%",
  },
  restaurantAccessImage: {
    width: "83%",
    height: "88%",
  },
  groceryAccessImage: {
    width: "100%",
    height: "88%",
  },
  retailAccessImage: {
    width: "100%",
    height: "100%",
  },
  form: { gap: tokens.spacing.sm, paddingBottom: 32 },
  field: { gap: tokens.spacing.xs },
  fieldLabel: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
    letterSpacing: 0.2,
  },
  input: {
    minHeight: 56,
    paddingHorizontal: tokens.spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.divider,
    borderRadius: tokens.radii.button,
    color: tokens.colors.text,
    fontSize: 15,
    backgroundColor: tokens.colors.surface,
  },
  inputInvalid: {
    borderWidth: 1.5,
    borderColor: tokens.colors.danger,
  },
  passwordInputContainer: {
    justifyContent: "center",
  },
  passwordInput: {
    paddingRight: 54,
  },
  passwordVisibilityButton: {
    position: "absolute",
    right: 12,
    minWidth: 38,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  passwordRequirements: {
    color: tokens.colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
  },
  codeInput: {
    minHeight: 60,
    textAlign: "center",
    fontSize: 25,
    fontWeight: "700",
    letterSpacing: 8,
  },
  developmentCode: {
    color: tokens.colors.textMuted,
    fontSize: 12,
    fontWeight: "700",
    textAlign: "center",
  },
  resendTimer: { gap: 6 },
  resendTrack: {
    height: 4,
    overflow: "hidden",
    borderRadius: 2,
    backgroundColor: tokens.colors.surfaceMuted,
  },
  resendProgress: {
    width: "100%",
    height: "100%",
    borderRadius: 2,
    backgroundColor: tokens.colors.primary,
  },
  resendCountdown: {
    color: tokens.colors.textMuted,
    fontSize: 12,
    textAlign: "center",
  },
  otpIcon: {
    width: 58,
    height: 58,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: tokens.colors.primarySoft,
  },
  primaryButton: {
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    marginTop: tokens.spacing.sm,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.primary,
  },
  primaryLabel: { color: tokens.colors.onPrimary, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  secondaryButton: {
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: tokens.colors.divider,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.surface,
  },
  secondaryLabel: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  segmented: {
    flexDirection: "row",
    gap: 8,
    padding: 4,
    borderRadius: tokens.radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.divider,
    backgroundColor: tokens.colors.surface,
    marginBottom: tokens.spacing.sm,
  },
  segment: {
    flex: 1,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button - 4,
  },
  segmentActive: {
    backgroundColor: tokens.colors.primary,
  },
  segmentLabel: {
    color: tokens.colors.textMuted,
    fontSize: 13,
    fontWeight: "600",
  },
  segmentLabelActive: {
    color: tokens.colors.onPrimary,
  },
  createAccountCard: {
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    marginTop: tokens.spacing.sm,
    borderRadius: tokens.radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.divider,
    backgroundColor: tokens.colors.surface,
  },
  createAccountLabel: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "700",
  },
  roleHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.divider,
    backgroundColor: tokens.colors.surface,
    marginBottom: tokens.spacing.sm,
  },
  roleCardCopy: { flex: 1, gap: 2 },
  roleCardTitle: {
    color: tokens.colors.text,
    fontSize: 15,
    fontWeight: "700",
  },
  roleCardChange: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: tokens.colors.primarySoft,
  },
  roleCardChangeLabel: {
    color: tokens.colors.textMuted,
    fontSize: 12,
    fontWeight: "700",
  },
  stepHeader: {
    color: tokens.colors.textMuted,
    fontSize: 12,
    fontWeight: "600",
  },
  stepDots: {
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    marginBottom: tokens.spacing.sm,
  },
  stepDot: {
    width: 22,
    height: 4,
    borderRadius: 2,
    backgroundColor: tokens.colors.divider,
  },
  stepDotActive: {
    backgroundColor: tokens.colors.primary,
  },
  privacyNote: {
    color: tokens.colors.textMuted,
    fontSize: 11,
    lineHeight: 17,
  },
  agreementCard: {
    gap: 8,
    padding: 13,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.divider,
    backgroundColor: tokens.colors.surface,
  },
  agreementTitle: { color: tokens.colors.text, fontSize: 13, fontWeight: "700" },
  agreementText: { color: tokens.colors.textMuted, fontSize: 11, lineHeight: 16 },
  agreementAcceptRow: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm, minHeight: tokens.sizes.touchTarget },
  agreementAcceptText: { flex: 1, color: tokens.colors.text, fontSize: 12, fontWeight: "700" },
  error: { color: tokens.colors.danger, fontSize: 12, lineHeight: 17 },
  disabled: { opacity: 0.65 },
  textButton: { minHeight: 46, alignItems: "center", justifyContent: "center" },
  textButtonLabel: { color: tokens.colors.textMuted, fontSize: 13, fontWeight: "700" },
});
