import { Ionicons } from "@expo/vector-icons";
import { Link, Redirect } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { VonixLogo } from "@/components/VonixLogo";
import { MobilityArtwork } from "@/components/MobilityArtwork";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";
import { Theme } from "@/constants/Theme";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import {
  submitDriverApplication,
  type DriverService,
} from "@/services/driverApi";
import { isValidE164Phone, requireE164Phone } from "@/services/phoneNumber";

const offers: {
  service: DriverService;
}[] = [
  { service: "taxi" },
  { service: "moped" },
  { service: "cargo" },
];

export default function Landing() {
  const { t } = useLanguage();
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
                  <Ionicons name="arrow-forward" size={15} color={Theme.colors.text} />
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
                <Ionicons name="arrow-forward" size={18} color={Theme.colors.text} />
              </TouchableOpacity>
            </Link>
            <View style={styles.trustRow}>
              <Ionicons name="location-outline" size={15} color={Theme.colors.amber} />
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
                    color={Theme.colors.muted}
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
                    color={Theme.colors.success}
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
                    placeholderTextColor={Theme.colors.muted}
                    style={styles.input}
                    value={name}
                  />
                  <Text style={styles.fieldLabel}>{t("landing.phone")}</Text>
                  <PhoneNumberInput
                    accessibilityLabel={t("landing.phone")}
                    autoComplete="tel"
                    onChangeText={setPhone}
                    placeholder="+374 XXXXXXXXX"
                    placeholderTextColor={Theme.colors.muted}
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
                      <ActivityIndicator color={Theme.colors.text} />
                    ) : (
                      <>
                        <Text style={styles.submitText}>
                          {t("landing.sendApplication")}
                        </Text>
                        <Ionicons
                          name="arrow-forward"
                          size={17}
                          color={Theme.colors.text}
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

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  content: { paddingHorizontal: 22, paddingBottom: 44 },
  nav: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  navAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
  },
  navActionText: { color: Theme.colors.text, fontSize: 11, fontWeight: "700" },
  hero: { paddingTop: 42, paddingBottom: 52 },
  locationPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Theme.colors.success,
    shadowColor: Theme.colors.success,
    shadowOpacity: 0.8,
    shadowRadius: 6,
  },
  locationText: {
    color: Theme.colors.muted,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.4,
  },
  heroTitle: {
    marginTop: 25,
    color: Theme.colors.text,
    fontSize: 54,
    lineHeight: 58,
    fontWeight: "900",
    letterSpacing: -2.4,
  },
  heroAccent: { color: Theme.colors.blue },
  heroDescription: {
    maxWidth: 390,
    marginTop: 16,
    color: Theme.colors.muted,
    fontSize: 15,
    lineHeight: 24,
  },
  primaryAction: {
    minHeight: 54,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 28,
    paddingHorizontal: 20,
    marginTop: 26,
    borderRadius: 18,
    backgroundColor: Theme.colors.amber,
  },
  primaryActionText: { color: Theme.colors.text, fontSize: 13, fontWeight: "800" },
  trustRow: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 20 },
  trustText: { color: Theme.colors.muted, fontSize: 11 },
  sectionHeading: { marginBottom: 16 },
  eyebrow: {
    color: Theme.colors.blue,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.8,
  },
  sectionTitle: {
    marginTop: 8,
    color: Theme.colors.text,
    fontSize: 26,
    lineHeight: 32,
    fontWeight: "800",
    letterSpacing: -0.7,
  },
  offerList: { gap: 10 },
  offerCard: {
    minHeight: 86,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    padding: 15,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
  },
  offerIcon: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 17,
    backgroundColor: Theme.colors.soft,
  },
  offerIconBlue: { backgroundColor: Theme.colors.blueSoft },
  offerCopy: { flex: 1 },
  offerTitle: { color: Theme.colors.text, fontSize: 14, fontWeight: "800" },
  driverSection: {
    marginTop: 48,
    padding: 18,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
  },
  driverIntro: { marginBottom: 20 },
  driverDescription: {
    marginTop: 10,
    color: Theme.colors.muted,
    fontSize: 12,
    lineHeight: 19,
  },
  form: { gap: 9 },
  fieldLabel: {
    marginTop: 7,
    color: Theme.colors.muted,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    color: Theme.colors.text,
    fontSize: 13,
  },
  serviceChoices: { gap: 7, marginTop: 2 },
  serviceChoice: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 11,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
  },
  serviceChoiceSelected: {
    borderColor: Theme.colors.amber,
    backgroundColor: Theme.colors.amberSoft,
  },
  serviceChoiceText: { color: Theme.colors.muted, fontSize: 11, fontWeight: "600" },
  serviceChoiceTextSelected: { color: Theme.colors.text },
  error: { color: Theme.colors.danger, fontSize: 11, lineHeight: 16 },
  submitButton: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 15,
    marginTop: 4,
    borderRadius: 16,
    backgroundColor: Theme.colors.amber,
  },
  busyButton: { opacity: 0.7 },
  submitText: { color: Theme.colors.text, fontSize: 12, fontWeight: "800" },
  privacyNote: { color: Theme.colors.muted, fontSize: 10, lineHeight: 15 },
  successCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.background,
  },
  successCopy: { flex: 1 },
  successTitle: { color: Theme.colors.text, fontSize: 13, fontWeight: "800" },
  successDescription: {
    marginTop: 4,
    color: Theme.colors.muted,
    fontSize: 11,
    lineHeight: 16,
  },
  signInLink: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    minHeight: 48,
  },
  signInText: { color: Theme.colors.text, fontSize: 11, fontWeight: "600" },
  footer: {
    alignItems: "center",
    gap: 11,
    paddingTop: 34,
  },
  footerCopy: { color: Theme.colors.muted, fontSize: 10 },
});
