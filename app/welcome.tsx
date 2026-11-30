import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { Animated, Easing, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { VonixLogo } from "@/components/VonixLogo";
import { useTokens } from "@/components/ui/useTokens";
import { useUiText } from "@/components/ui/i18n";
import { selectionHaptic } from "@/services/haptics";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { TapScale } from "@/components/ui/VonixMotion";

type AuthMethodKey = "phone" | "google" | "apple" | "email";

interface AuthMethodConfig {
  labelKey: string;
  icon: keyof typeof Ionicons.glyphMap;
  available: boolean;
  iosOnly?: boolean;
}

const AUTH_METHODS: Record<AuthMethodKey, AuthMethodConfig> = {
  phone: {
    labelKey: "auth.methodPhone",
    icon: "call-outline",
    available: true,
  },
  google: {
    labelKey: "auth.methodGoogle",
    icon: "logo-google",
    available: false,
  },
  apple: {
    labelKey: "auth.methodApple",
    icon: "logo-apple",
    available: false,
    iosOnly: true,
  },
  email: {
    labelKey: "auth.methodEmail",
    icon: "mail-outline",
    available: true,
  },
};

export default function WelcomeScreen() {
  const { tt: t } = useUiText();
  const tokens = useTokens();
  const router = useRouter();
  const styles = createStyles(tokens);

  const handleMethodPress = useCallback(
    (method: AuthMethodKey) => {
      selectionHaptic();
      switch (method) {
        case "phone":
          router.push("/whatsapp-otp");
          break;
        case "email":
          router.push("/auth/email");
          break;
        case "google":
        case "apple":
          break;
      }
    },
    [router]
  );

  const availableMethods = Object.entries(AUTH_METHODS)
    .filter(([, config]) => {
      if (config.iosOnly && Platform.OS !== "ios") return false;
      return config.available;
    })
    .map(([key]) => key as AuthMethodKey);

  const hiddenMethods = Object.entries(AUTH_METHODS)
    .filter(([, config]) => {
      if (config.iosOnly && Platform.OS !== "ios") return false;
      return !config.available;
    })
    .map(([key]) => key as AuthMethodKey);

  const [logoAnim] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(logoAnim, {
      toValue: 1,
      duration: 520,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [logoAnim]);

  if (IS_BUSINESS_APP) return null;

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <View style={styles.atmosphere} pointerEvents="none">
        <View style={[styles.atmosphereOrb, { backgroundColor: tokens.colors.surfaceMuted }]} />
        <View style={[styles.atmosphereOrbSmall, { backgroundColor: tokens.colors.surfaceMuted }]} />
      </View>
      <View style={styles.topBar}>
        <TapScale
          accessibilityLabel="Go back"
          onPress={() => {
            if (router.canGoBack()) router.back();
            else router.replace("/(tabs)");
          }}
          style={styles.backButton}
        >
          <Ionicons name="arrow-back" size={22} color={tokens.colors.text} />
        </TapScale>
      </View>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Animated.View
            style={[
              styles.logoContainer,
              {
                opacity: logoAnim,
                transform: [
                  {
                    translateY: logoAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [14, 0],
                    }),
                  },
                ],
              },
            ]}
          >
            <VonixLogo size={72} />
          </Animated.View>
          <Text style={styles.title}>{t("auth.welcomeTitle")}</Text>
          <Text style={styles.subtitle}>{t("auth.welcomeSubtitle")}</Text>

          <View style={styles.methodsContainer}>
            {availableMethods.map((method) => {
              const config = AUTH_METHODS[method];
              const label =
                method === "phone" ? "Continue with WhatsApp" : "Continue with Email";
              return (
                <TapScale
                  key={method}
                  accessibilityLabel={t(config.labelKey)}
                  onPress={() => handleMethodPress(method)}
                  contentStyle={styles.methodButton}
                >
                  <View style={[styles.methodIcon, { backgroundColor: tokens.colors.surfaceMuted }]}>
                    <Ionicons name={config.icon} size={20} color={tokens.colors.text} />
                  </View>
                  <Text style={styles.methodLabel}>{label}</Text>
                  <Ionicons name="arrow-forward" size={18} color={tokens.colors.textMuted} />
                </TapScale>
              );
            })}
            {hiddenMethods.filter((method) => method !== "email").map((method) => {
              const config = AUTH_METHODS[method];
              return (
                <View key={method} style={[styles.methodButton, styles.methodDisabled]}>
                  <View style={[styles.methodIcon, { backgroundColor: tokens.colors.surfaceMuted }]}>
                    <Ionicons name={config.icon} size={20} color={tokens.colors.textMuted} />
                  </View>
                  <Text style={[styles.methodLabel, { color: tokens.colors.textMuted }]}>
                    {t(config.labelKey)}
                  </Text>
                  <Text style={styles.comingSoon}>Coming soon</Text>
                </View>
              );
            })}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: tokens.colors.background },
    atmosphere: { ...StyleSheet.absoluteFill, overflow: "hidden" },
    atmosphereOrb: {
      position: "absolute",
      top: -120,
      left: -60,
      width: 340,
      height: 340,
      borderRadius: 170,
      opacity: 0.9,
    },
    atmosphereOrbSmall: {
      position: "absolute",
      top: 90,
      right: -80,
      width: 220,
      height: 220,
      borderRadius: 110,
      opacity: 0.7,
    },
    topBar: { paddingHorizontal: 16, paddingTop: 4 },
    backButton: {
      width: 44,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
    },
    methodDisabled: { opacity: 0.6 },
    comingSoon: {
      color: tokens.colors.textMuted,
      fontSize: 12,
      fontWeight: "500",
    },
    flex: { flex: 1 },
    content: {
      flexGrow: 1,
      paddingHorizontal: 24,
      paddingTop: 16,
      paddingBottom: 40,
      alignItems: "center",
    },
    logoContainer: {
      marginTop: 40,
      marginBottom: 24,
    },
    title: {
      color: tokens.colors.text,
      fontSize: 28,
      fontWeight: "600",
      letterSpacing: -0.5,
      textAlign: "center",
    },
    subtitle: {
      color: tokens.colors.textMuted,
      fontSize: 16,
      lineHeight: 23,
      marginTop: 8,
      marginBottom: 32,
      textAlign: "center",
    },
    methodsContainer: {
      width: "100%",
      gap: 12,
      marginBottom: 24,
    },
    methodButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 14,
      minHeight: 56,
      paddingHorizontal: 20,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
    },
    methodIcon: {
      width: 44,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 10,
      backgroundColor: tokens.colors.primarySoft,
    },
    methodLabel: {
      flex: 1,
      color: tokens.colors.text,
      fontSize: 16,
      fontWeight: "500",
    },
    comingSoonContainer: {
      width: "100%",
      marginBottom: 24,
    },
    comingSoonLabel: {
      color: tokens.colors.textMuted,
      fontSize: 13,
      fontWeight: "500",
      marginBottom: 12,
      textAlign: "center",
    },
    hiddenMethods: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "center",
      gap: 8,
    },
    methodButtonDisabled: {
      opacity: 0.5,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    methodLabelDisabled: {
      color: tokens.colors.textMuted,
      fontSize: 16,
      fontWeight: "500",
    },
    dividerRow: {
      flexDirection: "row",
      alignItems: "center",
      width: "100%",
      gap: 12,
      marginVertical: 16,
    },
    divider: {
      flex: 1,
      height: 1,
      backgroundColor: tokens.colors.divider,
    },
    dividerText: {
      color: tokens.colors.textSubtle,
      fontSize: 13,
      fontWeight: "500",
      flexShrink: 0,
    },
    browseButton: {
      width: "100%",
      maxWidth: 360,
      marginTop: 8,
    },
    termsText: {
      color: tokens.colors.textMuted,
      fontSize: 13,
      lineHeight: 18,
      marginTop: 24,
      textAlign: "center",
    },
    termsLink: {
      color: tokens.colors.primary,
      fontWeight: "600",
    },
  });