import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { Link, Redirect } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { VonixLogo } from "@/components/VonixLogo";
import { MobilityArtwork } from "@/components/MobilityArtwork";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import {
  submitDriverApplication,
  type DriverService,
} from "@/services/driverApi";
import { isValidE164Phone, requireE164Phone } from "@/services/phoneNumber";
import { useAppTheme } from "@/services/theme";

const offers: {
  service: DriverService;
}[] = [
  { service: "taxi" },
  { service: "moped" },
  { service: "cargo" },
];

export default function Landing() {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
  const insets = useSafeAreaInsets();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("+374");
  const [serviceInterest, setServiceInterest] =
    useState<DriverService>("taxi");
  const [busy, setBusy] = useState(false);
  const [applicationId, setApplicationId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (IS_BUSINESS_APP) return <Redirect href="/driver" />;

  const submit = async () => {
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      setError(t("landing.nameError"));
      return;
    }
    if (!isValidE164Phone(phone)) {
      setError(t("landing.phoneError"));
      return;
    }

    setBusy(true);
    setError(null);
    setApplicationId(null);
    try {
      const application = await submitDriverApplication({
        name: cleanName,
        phoneNumber: requireE164Phone(phone),
        serviceInterest,
      });
      setApplicationId(application.applicationId);
    } catch (cause) {
      console.error("Driver application submission failed.", cause);
      setError(t("landing.applicationError"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="auto" />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? insets.top : 0}
        style={styles.flex}
      >
        <ScrollView
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <ScreenHeader
            title="VONIX"
            right={
              <Link href="/(tabs)" asChild>
                <TouchableOpacity style={styles.navAction}>
                  <Text style={styles.navActionText}>{t("landing.openApp")}</Text>
                  <Ionicons name="arrow-forward" size={15} color={colors.text} />
                </TouchableOpacity>
              </Link>
            }
          />
          <View style={styles.hero}>
            <View style={styles.locationPill}>
              <View style={styles.liveDot} />
              <Text style={styles.locationText}>{t("landing.tagline")}</Text>
            </View>
            <Text style={styles.heroTitle}>
              {t("landing.heroTitle")}
              {"\n"}
              <Text style={styles.heroAccent}>{t("landing.heroAccent")}</Text>
            </Text>
            <Text style={styles.heroDescription}>
              {t("landing.heroDescription")}
            </Text>
            <Link href="/(tabs)" asChild>
              <TouchableOpacity style={styles.primaryAction}>
                <Text style={styles.primaryActionText}>{t("landing.explore")}</Text>
                <Ionicons name="arrow-forward" size={18} color={Theme.brand.white} />
              </TouchableOpacity>
            </Link>
            <View style={styles.trustRow}>
              <Ionicons name="location-outline" size={15} color={colors.blue} />
              <Text style={styles.trustText}>
                {t("landing.trust")}
              </Text>
            </View>
          </View>

          <View style={styles.sectionHeading}>
            <Text style={styles.sectionTitle}>{t("landing.servicesTitle")}</Text>
          </View>
          <View style={styles.offerList}>
            {offers.map((offer, index) => (
              <Link
                key={offer.service}
                href={{
                  pathname: "/(tabs)",
                  params: {
                    service: offer.service === "taxi" ? "start" : offer.service,
                  },
                }}
                asChild
              >
                <TouchableOpacity
                  onPress={selectionHaptic}
                  style={styles.offerCard}
                >
                  <View
                    style={[
                      styles.offerIcon,
                      index === 1 && styles.offerIconBlue,
                    ]}
                  >
                    <MobilityArtwork type={offer.service} size={39} />
                  </View>
                  <View style={styles.offerCopy}>
                    <Text style={styles.offerTitle}>
                      {t(`service.${offer.service === "taxi" ? "start" : offer.service}`)}
                    </Text>
                  </View>
                  <Ionicons
                    name="arrow-forward"
                    size={17}
                    color={colors.muted}
                  />
                </TouchableOpacity>
              </Link>
            ))}
          </View>

          <View style={styles.driverSection}>
            <View style={styles.driverIntro}>
              <Text style={styles.sectionTitle}>
                {t("landing.partnerTitle")}
              </Text>
              <Text style={styles.driverDescription}>
                {t("landing.partnerDescription")}
              </Text>
            </View>

            <View style={styles.form}>
              {applicationId ? (
                <View style={styles.successCard} accessibilityRole="alert">
                  <Ionicons
                    name="checkmark-circle"
                    size={24}
                    color={colors.success}
                  />
                  <View style={styles.successCopy}>
                    <Text style={styles.successTitle}>
                      {t("landing.applicationReceived")}
                    </Text>
                    <Text style={styles.successDescription}>
                      {t("landing.reference")} {applicationId}. {t("landing.teamFollowUp")}
                    </Text>
                  </View>
                </View>
              ) : (
                <>
                  <Text style={styles.fieldLabel}>{t("landing.name")}</Text>
                  <TextInput
                    accessibilityLabel={t("landing.fullName")}
                    autoCapitalize="words"
                    autoComplete="name"
                    onChangeText={setName}
                    placeholder={t("landing.fullName")}
                    placeholderTextColor={colors.muted}
                    style={styles.input}
                    value={name}
                  />
                  <Text style={styles.fieldLabel}>{t("landing.phone")}</Text>
                  <PhoneNumberInput
                    accessibilityLabel={t("landing.phone")}
                    autoComplete="tel"
                    onChangeText={setPhone}
                    placeholder="+374 XXXXXXXXX"
                    placeholderTextColor={colors.muted}
                    style={styles.input}
                    value={phone}
                  />
                  <Text style={styles.fieldLabel}>{t("landing.serviceInterest")}</Text>
                  <View style={styles.serviceChoices}>
                    {offers.map((offer) => {
                      const selected = serviceInterest === offer.service;
                      return (
                        <TouchableOpacity
                          key={offer.service}
                          accessibilityRole="radio"
                          accessibilityState={{ selected }}
                          onPress={() => setServiceInterest(offer.service)}
                          style={[
                            styles.serviceChoice,
                            selected && styles.serviceChoiceSelected,
                          ]}
                        >
                          <MobilityArtwork type={offer.service} size={25} />
                          <Text
                            style={[
                              styles.serviceChoiceText,
                              selected && styles.serviceChoiceTextSelected,
                            ]}
                          >
                            {t(`service.${offer.service === "taxi" ? "start" : offer.service}`)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {error ? (
                    <Text accessibilityRole="alert" style={styles.error}>
                      {error}
                    </Text>
                  ) : null}
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => void submit()}
                    style={[styles.submitButton, busy && styles.busyButton]}
                  >
                    {busy ? (
                      <ActivityIndicator color={Theme.brand.white} />
                    ) : (
                      <>
                        <Text style={styles.submitText}>
                          {t("landing.sendApplication")}
                        </Text>
                        <Ionicons
                          name="arrow-forward"
                          size={17}
                          color={Theme.brand.white}
                        />
                      </>
                    )}
                  </TouchableOpacity>
                  <Text style={styles.privacyNote}>
                    {t("landing.privacy")}
                  </Text>
                </>
              )}
            </View>
          </View>

          <View style={styles.footer}>
            <VonixLogo size={24} />
            <Text style={styles.footerCopy}>
              {t("landing.footer")}
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemePalette) => StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: Theme.spacing.screen, paddingBottom: 52 },
  nav: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  navAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xs,
    minHeight: Theme.touchTarget,
    paddingHorizontal: Theme.spacing.md,
    borderRadius: Theme.radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  navActionText: { color: colors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  hero: { paddingTop: 40, paddingBottom: Theme.spacing.xxl },
  locationPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xs,
    minHeight: Theme.touchTarget,
    paddingHorizontal: Theme.spacing.md,
    borderRadius: Theme.radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.success,
    shadowColor: colors.success,
    shadowOpacity: 0.8,
    shadowRadius: 6,
  },
  locationText: {
    color: colors.muted,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  heroTitle: {
    marginTop: Theme.spacing.lg,
    color: colors.text,
    fontSize: 42,
    lineHeight: 48,
    fontWeight: "700",
    letterSpacing: -1.6,
  },
  heroAccent: { color: colors.blue },
  heroDescription: {
    maxWidth: 390,
    marginTop: Theme.spacing.md,
    color: colors.muted,
    fontSize: Theme.typography.body.fontSize,
    lineHeight: Theme.typography.body.lineHeight,
  },
  primaryAction: {
    minHeight: 56,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xl,
    paddingHorizontal: Theme.spacing.lg,
    marginTop: Theme.spacing.lg,
    borderRadius: Theme.radii.button,
    backgroundColor: colors.blue,
  },
  primaryActionText: { color: Theme.brand.white, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
  trustRow: { flexDirection: "row", alignItems: "center", gap: Theme.spacing.xs, marginTop: Theme.spacing.lg },
  trustText: { color: colors.muted, fontSize: Theme.typography.bodySmall.fontSize },
  sectionHeading: { marginBottom: Theme.spacing.lg },
  eyebrow: {
    color: colors.blue,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  sectionTitle: {
    marginTop: 8,
    color: colors.text,
    fontSize: Theme.typography.heading.fontSize,
    lineHeight: Theme.typography.heading.lineHeight,
    fontWeight: "700",
    letterSpacing: -0.7,
  },
  offerList: { gap: Theme.spacing.md },
  offerCard: {
    minHeight: 92,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.md,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    ...Theme.card,
  },
  offerIcon: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.card,
    backgroundColor: colors.soft,
  },
  offerIconBlue: { backgroundColor: colors.blueSoft },
  offerCopy: { flex: 1 },
  offerTitle: { color: colors.text, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
  driverSection: {
    marginTop: Theme.spacing.xxl,
    padding: Theme.spacing.lg,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    ...Theme.card,
  },
  driverIntro: { marginBottom: Theme.spacing.lg },
  driverDescription: {
    marginTop: Theme.spacing.sm,
    color: colors.muted,
    fontSize: Theme.typography.bodySmall.fontSize,
    lineHeight: Theme.typography.bodySmall.lineHeight,
  },
  form: { gap: Theme.spacing.sm },
  fieldLabel: {
    marginTop: Theme.spacing.sm,
    color: colors.muted,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  input: {
    minHeight: 52,
    paddingHorizontal: Theme.spacing.md,
    borderRadius: Theme.radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    color: colors.text,
    fontSize: Theme.typography.bodySmall.fontSize,
  },
  serviceChoices: { gap: Theme.spacing.xs, marginTop: Theme.spacing.xxs },
  serviceChoice: {
    minHeight: Theme.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.sm,
    paddingHorizontal: Theme.spacing.md,
    borderRadius: Theme.radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  serviceChoiceSelected: {
    borderColor: colors.blue,
    backgroundColor: colors.blueTint,
  },
  serviceChoiceText: { color: colors.muted, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "500" },
  serviceChoiceTextSelected: { color: colors.text },
  error: { color: colors.danger, fontSize: Theme.typography.bodySmall.fontSize, lineHeight: Theme.typography.bodySmall.lineHeight },
  submitButton: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Theme.spacing.md,
    marginTop: Theme.spacing.xs,
    borderRadius: Theme.radii.button,
    backgroundColor: colors.blue,
  },
  busyButton: { opacity: 0.7 },
  submitText: { color: Theme.brand.white, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  privacyNote: { color: colors.muted, fontSize: Theme.typography.metadata.fontSize, lineHeight: Theme.typography.metadata.lineHeight },
  successCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Theme.spacing.sm,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  successCopy: { flex: 1 },
  successTitle: { color: colors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  successDescription: {
    marginTop: Theme.spacing.xs,
    color: colors.muted,
    fontSize: Theme.typography.bodySmall.fontSize,
    lineHeight: Theme.typography.bodySmall.lineHeight,
  },
  signInLink: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Theme.spacing.xxs,
    minHeight: Theme.touchTarget,
  },
  signInText: { color: colors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "500" },
  footer: {
    alignItems: "center",
    gap: Theme.spacing.md,
    paddingTop: Theme.spacing.xxl,
  },
  footerCopy: { color: colors.muted, fontSize: Theme.typography.metadata.fontSize },
});
