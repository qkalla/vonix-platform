import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { Link, useRouter } from "expo-router";
import React, { useCallback } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { VonixLogo } from "@/components/VonixLogo";
import { useTokens } from "@/components/ui/useTokens";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { useAppTheme } from "@/services/theme";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";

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
    available: false,
  },
};

export default function WelcomeScreen() {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const router = useRouter();
  const insets = useSafeAreaInsets();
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

  if (IS_BUSINESS_APP) return null;

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenHeader title="" />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.logoContainer}>
            <VonixLogo size={64} />
          </View>
          <Text style={styles.title}>{t("auth.welcomeTitle")}</Text>
          <Text style={styles.subtitle}>{t("auth.welcomeSubtitle")}</Text>

          <View style={styles.methodsContainer}>
            {availableMethods.map((method) => {
              const config = AUTH_METHODS[method];
              return (
                <Pressable
                  key={method}
                  accessibilityRole="button"
                  accessibilityLabel={t(config.labelKey)}
                  onPress={() => handleMethodPress(method)}
                  style={styles.methodButton}
                >
                  <View style={styles.methodIcon}>
                    <Ionicons name={config.icon} size={24} color={tokens.colors.text} />
                  </View>
                  <Text style={styles.methodLabel}>{t(config.labelKey)}</Text>
                </Pressable>
              );
            })}
          </View>

          {hiddenMethods.length > 0 && (
            <View style={styles.comingSoonContainer}>
              <Text style={styles.comingSoonLabel}>
                {t("auth.comingSoon")}
              </Text>
              <View style={styles.hiddenMethods}>
                {hiddenMethods.map((method) => {
                  const config = AUTH_METHODS[method];
                  return (
                    <View
                      key={method}
                      style={[
                        styles.methodButton,
                        styles.methodButtonDisabled,
                      ]}
                    >
                      <View style={styles.methodIcon}>
                        <Ionicons
                          name={config.icon}
                          size={24}
                          color={tokens.colors.textMuted}
                        />
                      </View>
                      <Text style={styles.methodLabelDisabled}>
                        {t(config.labelKey)}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          <View style={styles.dividerRow}>
            <View style={styles.divider} />
            <Text style={styles.dividerText}>{t("auth.or")}</Text>
            <View style={styles.divider} />
          </View>

          <SecondaryButton
            fullWidth
            label={t("auth.continueBrowsing")}
            onPress={() => router.replace("/(tabs)")}
            style={styles.browseButton}
          />

          <Text style={styles.termsText}>
            {t("auth.termsPrefix")}
            <Text style={styles.termsLink}>{t("auth.termsOfService")}</Text>
            {t("auth.termsAnd")}
            <Text style={styles.termsLink}>{t("auth.privacyPolicy")}</Text>
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: tokens.colors.background },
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
      justifyContent: "center",
      gap: 16,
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
      textTransform: "uppercase",
      letterSpacing: 0.5,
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