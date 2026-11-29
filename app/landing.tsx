import React, { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Link, Redirect } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { VonixLogo } from "@/components/VonixLogo";
import { MobilityArtwork } from "@/components/MobilityArtwork";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";
import {
  AppText,
  Card,
  Badge,
  Divider,
} from "@/components/ui/primitives";
import {
  PrimaryButton,
  SecondaryButton,
  TextButton,
} from "@/components/ui/buttons";
import { TopBar, ListRow, EmptyState } from "@/components/ui/navigationChrome";
import { TextInput } from "react-native";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import {
  submitDriverApplication,
  type DriverService,
} from "@/services/driverApi";
import { isValidE164Phone, requireE164Phone } from "@/services/phoneNumber";
import { useAppTheme } from "@/services/theme";
import type { DesignTokens } from "@/constants/tokens";

const offers: { service: DriverService }[] = [
  { service: "taxi" },
  { service: "moped" },
  { service: "cargo" },
];

export default function Landing() {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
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
      <StatusBar style={darkMode ? "light" : "dark"} />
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
          {/* Header row */}
          <View style={styles.headerRow}>
            <VonixLogo size={28} />
            <Link href="/(tabs)" asChild>
              <SecondaryButton
                label={t("landing.openApp")}
                size="sm"
                onPress={() => undefined}
                icon={
                  <Ionicons
                    name="arrow-forward"
                    size={15}
                    color={tokens.colors.text}
                  />
                }
              />
            </Link>
          </View>

          {/* Hero */}
          <View style={styles.hero}>
            <Badge label={t("landing.tagline")} tone="success" />
            <AppText variant="screenTitle" weight="semibold" style={styles.heroTitle}>
              {t("landing.heroTitle")}
              {"\n"}
              <AppText variant="screenTitle" weight="semibold" tone="primary">
                {t("landing.heroAccent")}
              </AppText>
            </AppText>
            <AppText variant="bodyCompact" tone="muted" style={styles.heroDescription}>
              {t("landing.heroDescription")}
            </AppText>
            <Link href="/(tabs)" asChild>
              <PrimaryButton
                label={t("landing.explore")}
                onPress={selectionHaptic}
                icon={
                  <Ionicons
                    name="arrow-forward"
                    size={18}
                    color={tokens.colors.onPrimary}
                  />
                }
              />
            </Link>
            <View style={styles.trustRow}>
              <Ionicons
                name="location-outline"
                size={15}
                color={tokens.colors.primary}
              />
              <AppText variant="caption" tone="muted">
                {t("landing.trust")}
              </AppText>
            </View>
          </View>

          <Divider />

          {/* Services */}
          <View style={styles.sectionBlock}>
            <AppText variant="sectionTitle" weight="semibold">
              {t("landing.servicesTitle")}
            </AppText>
            <View style={styles.offerList}>
              {offers.map((offer) => (
                <Link
                  key={offer.service}
                  href={{
                    pathname: "/(tabs)",
                    params: {
                      service:
                        offer.service === "taxi" ? "start" : offer.service,
                    },
                  }}
                  asChild
                >
                  <ListRow
                    title={t(
                      `service.${offer.service === "taxi" ? "start" : offer.service}`,
                    )}
                    leading={
                      <View style={styles.offerIcon}>
                        <MobilityArtwork type={offer.service} size={32} />
                      </View>
                    }
                    onPress={selectionHaptic}
                  />
                </Link>
              ))}
            </View>
          </View>

          <Divider />

          {/* Driver application */}
          <View style={styles.sectionBlock}>
            <AppText variant="sectionTitle" weight="semibold">
              {t("landing.partnerTitle")}
            </AppText>
            <AppText variant="bodyCompact" tone="muted">
              {t("landing.partnerDescription")}
            </AppText>

            <Card style={styles.formCard}>
              {applicationId ? (
                <View style={styles.successCard} accessibilityRole="alert">
                  <Ionicons
                    name="checkmark-circle"
                    size={24}
                    color={tokens.colors.success}
                  />
                  <View style={styles.successCopy}>
                    <AppText variant="cardTitleCompact" weight="semibold">
                      {t("landing.applicationReceived")}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {t("landing.reference")} {applicationId}.{" "}
                      {t("landing.teamFollowUp")}
                    </AppText>
                  </View>
                </View>
              ) : (
                <View style={styles.formFields}>
                  <AppText variant="label" weight="medium" tone="muted">
                    {t("landing.name")}
                  </AppText>
                  <TextInput
                    accessibilityLabel={t("landing.fullName")}
                    autoCapitalize="words"
                    autoComplete="name"
                    onChangeText={setName}
                    placeholder={t("landing.fullName")}
                    value={name}
                  />
                  <AppText variant="label" weight="medium" tone="muted">
                    {t("landing.phone")}
                  </AppText>
                  <PhoneNumberInput
                    accessibilityLabel={t("landing.phone")}
                    autoComplete="tel"
                    onChangeText={setPhone}
                    placeholder="+374 XXXXXXXXX"
                    placeholderTextColor={tokens.colors.textMuted}
                    style={styles.phoneInput}
                    value={phone}
                  />
                  <AppText variant="label" weight="medium" tone="muted">
                    {t("landing.serviceInterest")}
                  </AppText>
                  <View style={styles.serviceChoices}>
                    {offers.map((offer) => {
                      const selected = serviceInterest === offer.service;
                      return (
                        <ListRow
                          key={offer.service}
                          title={t(
                            `service.${offer.service === "taxi" ? "start" : offer.service}`,
                          )}
                          leading={
                            <MobilityArtwork type={offer.service} size={25} />
                          }
                          trailing={
                            <Ionicons
                              name={
                                selected
                                  ? "radio-button-on"
                                  : "radio-button-off"
                              }
                              size={20}
                              color={
                                selected
                                  ? tokens.colors.primary
                                  : tokens.colors.textMuted
                              }
                            />
                          }
                          showChevron={false}
                          onPress={() => setServiceInterest(offer.service)}
                        />
                      );
                    })}
                  </View>
                  {error ? (
                    <AppText
                      accessibilityRole="alert"
                      variant="caption"
                      tone="danger"
                    >
                      {error}
                    </AppText>
                  ) : null}
                  <PrimaryButton
                    label={t("landing.sendApplication")}
                    onPress={submit}
                    loading={busy}
                    disabled={busy}
                    fullWidth
                    icon={
                      !busy ? (
                        <Ionicons
                          name="arrow-forward"
                          size={17}
                          color={tokens.colors.onPrimary}
                        />
                      ) : undefined
                    }
                  />
                  <AppText variant="caption" tone="muted">
                    {t("landing.privacy")}
                  </AppText>
                </View>
              )}
            </Card>
          </View>

          {/* Footer */}
          <View style={styles.footer}>
            <VonixLogo size={24} />
            <AppText variant="caption" tone="muted">
              {t("landing.footer")}
            </AppText>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    flex: { flex: 1 },
    screen: { flex: 1, backgroundColor: tokens.colors.background },
    content: {
      paddingHorizontal: tokens.spacing.screen,
      paddingBottom: tokens.spacing.xxl,
    },
    headerRow: {
      minHeight: tokens.sizes.topBarHeight,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    hero: {
      paddingTop: tokens.spacing.xl,
      paddingBottom: tokens.spacing.xxl,
      gap: tokens.spacing.md,
    },
    heroTitle: {
      letterSpacing: -0.5,
    },
    heroDescription: {
      maxWidth: 390,
    },
    trustRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
      marginTop: tokens.spacing.xs,
    },
    sectionBlock: {
      paddingVertical: tokens.spacing.lg,
      gap: tokens.spacing.md,
    },
    offerList: {
      gap: tokens.spacing.xxs,
    },
    offerIcon: {
      width: 44,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: tokens.radii.inner,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    formCard: {
      gap: tokens.spacing.md,
    },
    formFields: {
      gap: tokens.spacing.sm,
    },
    phoneInput: {
      minHeight: tokens.sizes.inputHeight,
      paddingHorizontal: tokens.spacing.md,
      borderRadius: tokens.radii.input,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
      color: tokens.colors.text,
      fontSize: tokens.typography.bodyCompact.fontSize,
      fontFamily: tokens.fonts.regular,
    },
    serviceChoices: {
      gap: tokens.spacing.xxs,
    },
    successCard: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: tokens.spacing.sm,
    },
    successCopy: {
      flex: 1,
      gap: tokens.spacing.xxs,
    },
    footer: {
      alignItems: "center",
      gap: tokens.spacing.md,
      paddingTop: tokens.spacing.xxl,
    },
  });
