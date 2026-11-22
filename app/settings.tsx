import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar } from "expo-status-bar";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { ScreenHeader } from "@/components/ScreenHeader";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";
import { Theme } from "@/constants/Theme";
import { ModalAtmosphere } from "@/components/ModalAtmosphere";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { APP_LANGUAGES, useLanguage } from "@/services/language";
import {
  type AppearanceMode,
  useAppTheme,
} from "@/services/theme";
import { selectionHaptic } from "@/services/haptics";
import { deactivateBusinessDemo } from "@/services/businessDemo";
import { isValidE164Phone, normalizePhoneInput } from "@/services/phoneNumber";
import {
  getPartnerRole,
  getPartnerProfileSnapshot,
  signOutPartner,
  type PartnerProfileSnapshot,
  type PartnerRole,
} from "@/services/partnerOnboarding";

const NOTIFICATION_SETTINGS_KEY = "vonix.passenger.notificationPreferences";
const TRUSTED_CONTACT_KEY = "vonix.passenger.trustedContact";
type NotificationPreferences = {
  tripUpdates: boolean;
  offers: boolean;
};

const defaultNotifications: NotificationPreferences = {
  tripUpdates: true,
  offers: false,
};

const appearanceChoices: readonly {
  value: AppearanceMode;
  icon: keyof typeof Ionicons.glyphMap;
  labelKey: string;
}[] = [
  { value: "system", icon: "phone-portrait-outline", labelKey: "account.appearance.system" },
  { value: "light", icon: "sunny-outline", labelKey: "account.appearance.light" },
  { value: "dark", icon: "moon-outline", labelKey: "account.appearance.dark" },
];

const businessRoleLabels: Record<PartnerRole, string> = {
  ride_driver: "Ride driver",
  cargo_driver: "Cargo operator",
  moped_courier: "Moped courier",
  restaurant: "Restaurant",
  retail_shop: "Shop",
  grocery_store: "Supermarket",
};

function parseNotificationPreferences(value: unknown): NotificationPreferences {
  if (
    typeof value !== "object" ||
    value === null ||
    !("tripUpdates" in value) ||
    !("offers" in value) ||
    typeof value.tripUpdates !== "boolean" ||
    typeof value.offers !== "boolean"
  ) {
    throw new Error("Saved notification preferences have an invalid format.");
  }
  return { tripUpdates: value.tripUpdates, offers: value.offers };
}

const externalSupportUrl =
  process.env.EXPO_PUBLIC_SUPPORT_URL?.trim() ?? "";
const supportEmail =
  process.env.EXPO_PUBLIC_SUPPORT_EMAIL?.trim() ?? "";
const validSupportUrl = (() => {
  try {
    const url = new URL(externalSupportUrl);
    return url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
})();
const validSupportEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(supportEmail)
  ? supportEmail
  : "";

export default function SettingsScreen() {
  const { language, setLanguage, t } = useLanguage();
  const { appearance, darkMode, setAppearance } = useAppTheme();
  const router = useRouter();
  const [notifications, setNotifications] =
    useState<NotificationPreferences>(defaultNotifications);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<
    "about" | "privacy" | "terms" | "security" | null
  >(null);
  const [trustedContact, setTrustedContact] = useState("");
  const [trustedContactDraft, setTrustedContactDraft] = useState("");
  const [languageVisible, setLanguageVisible] = useState(false);
  const [partnerRole, setPartnerRole] = useState<PartnerRole | null>(null);
  const [partnerProfile, setPartnerProfile] =
    useState<PartnerProfileSnapshot | null>(null);

  useEffect(() => {
    if (!IS_BUSINESS_APP) return;
    let active = true;
    Promise.all([getPartnerRole(), getPartnerProfileSnapshot()])
      .then(([role, profile]) => {
        if (!active) return;
        setPartnerRole(role);
        setPartnerProfile(profile);
      })
      .catch((cause: unknown) => {
        console.error("Could not load partner role for settings navigation.", cause);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(NOTIFICATION_SETTINGS_KEY)
      .then((serialized) => {
        if (!serialized) return;
        const parsed: unknown = JSON.parse(serialized);
        const preferences = parseNotificationPreferences(parsed);
        if (active) setNotifications(preferences);
      })
      .catch((cause: unknown) => {
        console.error("Could not load notification preferences.", cause);
        if (active) setError(t("account.preferenceSaveError"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t]);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(TRUSTED_CONTACT_KEY)
      .then((phone) => {
        if (active && phone) {
          setTrustedContact(phone);
          setTrustedContactDraft(phone);
        }
      })
      .catch((cause: unknown) => {
        console.error("Could not load trusted contact.", cause);
        if (active) setError(t("account.preferenceSaveError"));
      });
    return () => {
      active = false;
    };
  }, [t]);

  const changeAppearance = async (next: AppearanceMode) => {
    setSaving(true);
    setError(null);
    try {
      await setAppearance(next);
      selectionHaptic();
    } catch (cause) {
      console.error("Could not save appearance preference.", cause);
      setError(t("account.preferenceSaveError"));
    } finally {
      setSaving(false);
    }
  };

  const changeNotification = async (
    key: keyof NotificationPreferences,
    value: boolean,
  ) => {
    const next = { ...notifications, [key]: value };
    setSaving(true);
    setError(null);
    try {
      await AsyncStorage.setItem(
        NOTIFICATION_SETTINGS_KEY,
        JSON.stringify(next),
      );
      setNotifications(next);
      selectionHaptic();
    } catch (cause) {
      console.error("Could not save notification preferences.", cause);
      setError(t("account.preferenceSaveError"));
    } finally {
      setSaving(false);
    }
  };

  const contactSupport = async () => {
    const destination =
      validSupportUrl ||
      (validSupportEmail ? `mailto:${encodeURIComponent(validSupportEmail)}` : "");
    if (!destination) {
      setError(t("account.contactUnavailable"));
      return;
    }
    try {
      await Linking.openURL(destination);
    } catch (cause) {
      console.error("Could not open Vonix support contact.", cause);
      setError(t("account.contactUnavailable"));
    }
  };

  const saveTrustedContact = async () => {
    const phone = normalizePhoneInput(trustedContactDraft);
    if (!isValidE164Phone(phone)) {
      setError(t("account.phoneError"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await AsyncStorage.setItem(TRUSTED_CONTACT_KEY, phone);
      setTrustedContact(phone);
      selectionHaptic();
    } catch (cause) {
      console.error("Could not save trusted contact.", cause);
      setError(t("account.preferenceSaveError"));
    } finally {
      setSaving(false);
    }
  };

  const removeTrustedContact = async () => {
    setSaving(true);
    setError(null);
    try {
      await AsyncStorage.removeItem(TRUSTED_CONTACT_KEY);
      setTrustedContact("");
      setTrustedContactDraft("");
    } catch (cause) {
      console.error("Could not remove trusted contact.", cause);
      setError(t("account.preferenceSaveError"));
    } finally {
      setSaving(false);
    }
  };

  const callEmergencyServices = () => {
    Alert.alert(t("settings.emergencyTitle"), t("settings.emergencyConfirm"), [
      { text: t("account.keep"), style: "cancel" },
      {
        text: t("settings.callEmergency"),
        style: "destructive",
        onPress: () => {
          void Linking.openURL("tel:112").catch((cause: unknown) => {
            console.error("Could not open emergency call.", cause);
            setError(t("settings.emergencyUnavailable"));
          });
        },
      },
    ]);
  };

  const returnToPartnerDashboard = () => {
    if (partnerRole === "restaurant") router.replace("/restaurant");
    else if (partnerRole === "moped_courier") router.replace("/moped");
    else if (partnerRole === "retail_shop" || partnerRole === "grocery_store") {
      router.replace("/dashboard");
    } else {
      router.replace("/driver/dashboard");
    }
  };

  const changeLanguage = async (
    code: (typeof APP_LANGUAGES)[number]["code"],
  ) => {
    setSaving(true);
    setError(null);
    try {
      await setLanguage(code);
      setLanguageVisible(false);
      selectionHaptic();
    } catch (cause) {
      console.error("Could not save app language.", cause);
      setError(t("account.languageSaveError"));
    } finally {
      setSaving(false);
    }
  };

  const signOutBusinessPartner = async () => {
    setSaving(true);
    setError(null);
    try {
      await signOutPartner();
      await deactivateBusinessDemo();
      router.replace("/driver");
    } catch (cause) {
      console.error("Could not sign out the Business partner.", cause);
      try {
        await deactivateBusinessDemo();
      } catch (cleanupCause) {
        console.error("Could not clear the Business demo marker.", cleanupCause);
      }
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not safely sign out of Vonix Business.",
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleSection = (
    section: "about" | "privacy" | "terms" | "security",
  ) => {
    selectionHaptic();
    setExpanded((current) => (current === section ? null : section));
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader
        title={t("account.settings")}
        onClose={IS_BUSINESS_APP ? returnToPartnerDashboard : undefined}
      />
      <ScrollView contentContainerStyle={styles.content}>
        {IS_BUSINESS_APP ? (
          <>
            <Text style={styles.sectionTitle}>Partner profile</Text>
            <View style={styles.businessProfileCard}>
              <LinearGradient
                colors={["#0066FF", "#0B0B0F"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.businessAvatar}
              >
                <Text style={styles.businessAvatarInitials}>
                  {(partnerProfile
                    ? businessRoleLabels[partnerProfile.role]
                    : "Vonix"
                  )
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((part) => part[0]?.toUpperCase())
                    .join("") || "V"}
                </Text>
              </LinearGradient>
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>
                  {partnerProfile
                    ? businessRoleLabels[partnerProfile.role]
                    : "Vonix partner"}
                </Text>
                <Text style={styles.note}>
                  {partnerProfile
                    ? `Application · ${partnerProfile.applicationId}`
                    : "Partner account details"}
                </Text>
                {partnerProfile ? (
                  <Text style={styles.profileStatus}>
                    {partnerProfile.verificationStatus.replaceAll("_", " ")}
                  </Text>
                ) : null}
              </View>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => setLanguageVisible(true)}
              style={styles.linkCard}
            >
              <View style={styles.iconBox}>
                <Ionicons name="globe-outline" size={19} color={Theme.colors.blue} />
              </View>
              <Text style={styles.rowTitle}>Language</Text>
              <Text style={styles.note}>
                {APP_LANGUAGES.find((item) => item.code === language)?.nativeLabel}
              </Text>
              <Ionicons name="chevron-forward" size={17} color={Theme.colors.muted} />
            </TouchableOpacity>
          </>
        ) : null}
        {!IS_BUSINESS_APP ? (
          <>
            <Text style={styles.sectionTitle}>{t("account.profile")}</Text>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => setLanguageVisible(true)}
              style={styles.linkCard}
            >
              <View style={styles.iconBox}>
                <Ionicons name="globe-outline" size={19} color={Theme.colors.blue} />
              </View>
              <Text style={styles.rowTitle}>{t("account.language")}</Text>
              <Text style={styles.note}>
                {APP_LANGUAGES.find((item) => item.code === language)?.nativeLabel}
              </Text>
              <Ionicons name="chevron-forward" size={17} color={Theme.colors.muted} />
            </TouchableOpacity>
          </>
        ) : null}

        <Text style={styles.sectionTitle}>{t("account.appearance")}</Text>
        <View style={styles.card}>
          {(Platform.OS === "ios"
            ? appearanceChoices
            : appearanceChoices.filter((choice) => choice.value === "dark")
          ).map((choice) => {
            const selected = appearance === choice.value;
            return (
              <TouchableOpacity
                key={choice.value}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: saving }}
                disabled={saving}
                onPress={() => void changeAppearance(choice.value)}
                style={styles.choiceRow}
              >
                <View style={styles.iconBox}>
                  <Ionicons name={choice.icon} size={19} color={Theme.colors.blue} />
                </View>
                <Text style={styles.rowTitle}>{t(choice.labelKey)}</Text>
                {selected ? (
                  <Ionicons name="checkmark-circle" size={20} color={Theme.colors.blue} />
                ) : null}
              </TouchableOpacity>
            );
          })}
        </View>
        {!IS_BUSINESS_APP ? (
        <Text style={styles.sectionTitle}>{t("account.notifications")}</Text>
        ) : null}
        {!IS_BUSINESS_APP ? (
        <View style={[styles.card, styles.notificationCard]}>
          <PreferenceSwitch
            title={t("account.tripNotifications")}
            value={notifications.tripUpdates}
            disabled={loading || saving}
            onChange={(value) => void changeNotification("tripUpdates", value)}
          />
          <View style={styles.divider} />
          <PreferenceSwitch
            title={t("account.offerNotifications")}
            value={notifications.offers}
            disabled={loading || saving}
            onChange={(value) => void changeNotification("offers", value)}
          />
          <Text style={[styles.note, styles.notificationNote]}>
            {t("account.notificationsLocalOnly")}
          </Text>
          {loading || saving ? (
            <ActivityIndicator color={Theme.colors.burgundy} />
          ) : null}
        </View>
        ) : null}
        {Platform.OS !== "ios" ? (
          <Text style={styles.note}>{t("account.appearanceLimited")}</Text>
        ) : null}

        {!IS_BUSINESS_APP ? (
        <Text style={styles.sectionTitle}>{t("settings.trustedContacts")}</Text>
        ) : null}
        {!IS_BUSINESS_APP ? (
        <View style={[styles.card, styles.trustedContactCard]}>
          <Text style={styles.note}>{t("settings.trustedContactDescription")}</Text>
          <PhoneNumberInput
            accessibilityLabel={t("settings.trustedContactPhone")}
            autoComplete="tel"
            onFocus={() => {
              if (!trustedContactDraft) setTrustedContactDraft("+374");
            }}
            onChangeText={setTrustedContactDraft}
            placeholder="+374 XXXXXXXXX"
            placeholderTextColor={Theme.colors.muted}
            style={styles.contactInput}
            value={trustedContactDraft}
          />
          {trustedContact ? (
            <Text style={styles.note}>{t("settings.trustedContactSaved")}</Text>
          ) : null}
          <TouchableOpacity
            accessibilityRole="button"
            disabled={saving}
            onPress={() => void saveTrustedContact()}
            style={styles.emergencyButton}
          >
            <Text style={styles.emergencyButtonText}>{t("settings.saveContact")}</Text>
          </TouchableOpacity>
          {trustedContact ? (
            <TouchableOpacity
              accessibilityRole="button"
              disabled={saving}
              onPress={() => void removeTrustedContact()}
              style={styles.removeContactButton}
            >
              <Text style={styles.removeContactText}>{t("account.remove")}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        ) : null}

        {!IS_BUSINESS_APP ? (
        <Text style={styles.sectionTitle}>{t("settings.safety")}</Text>
        ) : null}
        {!IS_BUSINESS_APP ? (
        <TouchableOpacity
          accessibilityRole="button"
          onPress={callEmergencyServices}
          style={styles.emergencyCard}
        >
          <View style={styles.iconBox}>
            <Ionicons name="call-outline" size={19} color={Theme.colors.danger} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>{t("settings.emergencyTitle")}</Text>
            <Text style={styles.note}>{t("settings.emergencyDescription")}</Text>
          </View>
          <Ionicons name="chevron-forward" size={17} color={Theme.colors.muted} />
        </TouchableOpacity>
        ) : null}

        <Text style={styles.sectionTitle}>{t("settings.security")}</Text>
        <ExpandableCard
          icon="lock-closed-outline"
          title={t("settings.security")}
          expanded={expanded === "security"}
          onPress={() => toggleSection("security")}
        >
          <Text style={styles.bodyText}>{t("account.privacyDescription")}</Text>
        </ExpandableCard>

        <Text style={styles.sectionTitle}>{t("account.about")}</Text>
        <ExpandableCard
          icon="information-circle-outline"
          title={t("account.about")}
          expanded={expanded === "about"}
          onPress={() => toggleSection("about")}
        >
          <Text style={styles.bodyText}>{t("account.aboutDescription")}</Text>
          <Text style={styles.note}>
            {t("account.appVersion")}: {Constants.expoConfig?.version ?? "1.0.0"}
          </Text>
        </ExpandableCard>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => void contactSupport()}
          style={styles.linkCard}
        >
          <View style={styles.iconBox}>
            <Ionicons name="mail-outline" size={19} color={Theme.colors.blue} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>{t("account.contact")}</Text>
            <Text style={styles.note}>
              {validSupportEmail || validSupportUrl || t("account.contactUnavailable")}
            </Text>
          </View>
          {validSupportEmail || validSupportUrl ? (
            <Ionicons name="open-outline" size={17} color={Theme.colors.muted} />
          ) : null}
        </TouchableOpacity>

        <Text style={styles.sectionTitle}>{t("account.legal")}</Text>
        <ExpandableCard
          icon="shield-checkmark-outline"
          title={t("account.privacy")}
          expanded={expanded === "privacy"}
          onPress={() => toggleSection("privacy")}
        >
          <Text style={styles.bodyText}>{t("account.privacyDescription")}</Text>
        </ExpandableCard>
        <ExpandableCard
          icon="document-text-outline"
          title={t("account.terms")}
          expanded={expanded === "terms"}
          onPress={() => toggleSection("terms")}
        >
          <Text style={styles.bodyText}>{t("account.termsDescription")}</Text>
        </ExpandableCard>
        <Text style={styles.note}>{t("account.legalNotice")}</Text>
        {IS_BUSINESS_APP ? (
          <TouchableOpacity
            accessibilityRole="button"
            disabled={saving}
            onPress={() => void signOutBusinessPartner()}
            style={styles.businessSignOut}
          >
            {saving ? (
              <ActivityIndicator color={Theme.colors.danger} />
            ) : (
              <>
                <Ionicons name="log-out-outline" size={19} color={Theme.colors.danger} />
                <Text style={styles.businessSignOutLabel}>Log out</Text>
              </>
            )}
          </TouchableOpacity>
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        ) : null}
      </ScrollView>
      <Modal
        animationType="slide"
        onRequestClose={() => setLanguageVisible(false)}
        transparent
        visible={languageVisible}
      >
        <View style={styles.modalBackdrop}>
          <ModalAtmosphere />
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t("account.language")}</Text>
              <TouchableOpacity
                accessibilityLabel={t("nav.close")}
                accessibilityRole="button"
                onPress={() => setLanguageVisible(false)}
              >
                <Ionicons name="close" size={23} color={Theme.colors.text} />
              </TouchableOpacity>
            </View>
            {APP_LANGUAGES.map((item) => (
              <TouchableOpacity
                key={item.code}
                accessibilityRole="radio"
                accessibilityState={{ selected: item.code === language }}
                disabled={saving}
                onPress={() => void changeLanguage(item.code)}
                style={styles.choiceRow}
              >
                <Text style={styles.rowTitle}>{item.nativeLabel}</Text>
                <Text style={styles.note}>{item.label}</Text>
                {item.code === language ? (
                  <Ionicons name="checkmark-circle" size={20} color={Theme.colors.blue} />
                ) : null}
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function PreferenceSwitch({
  title,
  value,
  disabled,
  onChange,
}: {
  title: string;
  value: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.switchRow}>
      <Text style={styles.rowTitle}>{title}</Text>
      <Switch
        accessibilityLabel={title}
        disabled={disabled}
        onValueChange={onChange}
        trackColor={{ false: Theme.colors.border, true: Theme.colors.blue }}
        value={value}
      />
    </View>
  );
}

function ExpandableCard({
  icon,
  title,
  expanded,
  onPress,
  children,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  expanded: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.card}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={onPress}
        style={styles.linkCard}
      >
        <View style={styles.iconBox}>
          <Ionicons name={icon} size={19} color={Theme.colors.blue} />
        </View>
        <Text style={styles.rowTitle}>{title}</Text>
        <Ionicons
          name={expanded ? "chevron-up" : "chevron-down"}
          size={17}
          color={Theme.colors.muted}
        />
      </TouchableOpacity>
      {expanded ? <View style={styles.expandedContent}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  content: { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 40, gap: 10 },
  sectionTitle: { marginTop: 12, color: Theme.colors.text, fontSize: 15, fontWeight: "700" },
  businessProfileCard: {
    minHeight: 82,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 16,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
  },
  businessAvatar: {
    width: 46,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  businessAvatarInitials: { color: "#FFFFFF", fontSize: 17, fontWeight: "900" },
  profileStatus: {
    color: Theme.colors.blue,
    fontSize: 11,
    fontWeight: "800",
    textTransform: "capitalize",
  },
  businessSignOut: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Theme.colors.danger,
    backgroundColor: Theme.colors.white,
  },
  businessSignOutLabel: {
    color: Theme.colors.danger,
    fontSize: 13,
    fontWeight: "800",
  },
  card: {
    overflow: "hidden",
    borderRadius: 16,
    borderCurve: "continuous",
    borderWidth: 0,
    backgroundColor: Theme.colors.white,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 3,
  },
  notificationCard: { paddingTop: 4, paddingBottom: 12 },
  notificationNote: { marginHorizontal: 13, marginTop: 8 },
  trustedContactCard: { gap: 10, padding: 13 },
  choiceRow: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 11, paddingHorizontal: 13 },
  iconBox: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: Theme.colors.white },
  rowTitle: { flex: 1, color: Theme.colors.text, fontSize: 13, fontWeight: "600" },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 13, backgroundColor: Theme.colors.border },
  switchRow: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 13 },
  note: { color: Theme.colors.muted, fontSize: 11, lineHeight: 16 },
  bodyText: { color: Theme.colors.text, fontSize: 12, lineHeight: 19 },
  linkCard: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 13,
    borderRadius: 16,
    borderWidth: 0,
    backgroundColor: Theme.colors.white,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 3,
  },
  flex: { flex: 1, gap: 4 },
  expandedContent: { gap: 9, paddingHorizontal: 14, paddingBottom: 14 },
  error: { color: Theme.colors.danger, fontSize: 12, lineHeight: 18 },
  contactInput: { minHeight: 48, paddingHorizontal: 13, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: Theme.colors.border, backgroundColor: Theme.colors.white, color: Theme.colors.text, fontSize: 15 },
  emergencyButton: { minHeight: 48, alignItems: "center", justifyContent: "center", marginTop: 2, borderRadius: 12, backgroundColor: Theme.colors.blue },
  emergencyButtonText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  removeContactButton: { minHeight: 40, alignItems: "center", justifyContent: "center" },
  removeContactText: { color: Theme.colors.danger, fontSize: 12, fontWeight: "700" },
  emergencyCard: {
    minHeight: 74,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    padding: 13,
    borderRadius: 16,
    borderWidth: 0,
    backgroundColor: Theme.colors.white,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 3,
  },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "transparent" },
  modalCard: {
    padding: 20,
    paddingBottom: 30,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: "rgba(59,130,246,0.28)",
    backgroundColor: Theme.colors.white,
    gap: 10,
    shadowColor: "#020617",
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.28,
    shadowRadius: 22,
    elevation: 18,
  },
  modalHeader: { minHeight: 42, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  modalTitle: { color: Theme.colors.text, fontSize: 19, fontWeight: "800" },
});
