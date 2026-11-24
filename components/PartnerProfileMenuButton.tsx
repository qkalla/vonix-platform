import { useRouter } from "expo-router";
import { AppText as Text, BottomSheet } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Switch, TouchableOpacity, View } from "react-native";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import {
  APP_LANGUAGES,
  useLanguage,
} from "@/services/language";
import {
  getPartnerProfileSnapshot,
  signOutPartner,
  type PartnerProfileSnapshot,
} from "@/services/partnerOnboarding";
import { useAppTheme } from "@/services/theme";
import { deactivateBusinessDemo } from "@/services/businessDemo";

const roleLabels: Record<PartnerProfileSnapshot["role"], string> = {
  ride_driver: "Ride driver",
  cargo_driver: "Cargo driver",
  moped_courier: "Moped courier",
  restaurant: "Restaurant",
  retail_shop: "Shop",
  grocery_store: "Supermarket",
};

const statusLabels: Record<PartnerProfileSnapshot["verificationStatus"], string> = {
  not_started: "Not verified",
  pending: "Pending review",
  approved: "Active",
  rejected: "Action required",
};

export function PartnerProfileMenuButton() {
  const router = useRouter();
  const { appearance, darkMode, setAppearance } = useAppTheme();
  const themeColors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(themeColors);
  const { language, setLanguage, t } = useLanguage();
  const [profile, setProfile] = useState<PartnerProfileSnapshot | null>(null);
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (IS_BUSINESS_APP) {
      void getPartnerProfileSnapshot()
        .then((snapshot) => {
          if (active) setProfile(snapshot);
        })
        .catch((cause: unknown) => {
          console.error("Could not load the partner profile menu.", cause);
        });
    }
    return () => {
      active = false;
    };
  }, []);

  if (!IS_BUSINESS_APP || !profile) return null;

  const logout = async () => {
    setLoading(true);
    setError("");
    try {
      await signOutPartner();
      await deactivateBusinessDemo();
      setVisible(false);
      router.replace("/driver");
    } catch (cause) {
      console.error("Partner logout request failed.", cause);
      try {
        await deactivateBusinessDemo();
      } catch (cleanupCause) {
        console.error("Could not clear the Business demo marker.", cleanupCause);
      }
      setError(t("account.genericError"));
      setVisible(false);
      router.replace("/driver");
    } finally {
      setLoading(false);
    }
  };

  const selectLanguage = async (code: (typeof APP_LANGUAGES)[number]["code"]) => {
    try {
      await setLanguage(code);
    } catch (cause) {
      console.error("Could not save the selected language.", cause);
      setError(t("account.languageSaveError"));
    }
  };

  return (
    <>
      <TouchableOpacity
        accessibilityLabel={t("account.profile")}
        accessibilityRole="button"
        onPress={() => {
          setError("");
          setVisible(true);
        }}
        style={styles.iconButton}
      >
        <Ionicons name="person-circle-outline" size={24} color={themeColors.text} />
      </TouchableOpacity>
      <BottomSheet
        visible={visible}
        title={t("account.settings")}
        onClose={() => setVisible(false)}
      >
            <ScrollView
              contentContainerStyle={styles.content}
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.profileCard}>
                <View style={[styles.avatar, { backgroundColor: Theme.brand.blue }]}>
                  <Text style={styles.avatarInitials}>
                    {(profile ? roleLabels[profile.role] : "Vonix")
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part[0]?.toUpperCase())
                      .join("") || "V"}
                  </Text>
                </View>
                <View style={styles.profileCopy}>
                  <Text style={styles.profileTitle}>
                    {roleLabels[profile.role]}
                  </Text>
                  <Text style={styles.detail}>
                    Application reference · {profile.applicationId}
                  </Text>
                  <Text style={styles.status}>
                    {statusLabels[profile.verificationStatus]}
                  </Text>
                </View>
              </View>

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>{t("account.appearance")}</Text>
                <View style={styles.settingRow}>
                  <View style={styles.settingIcon}>
                    <Ionicons
                      name={darkMode ? "moon-outline" : "sunny-outline"}
                      size={19}
                      color={themeColors.blue}
                    />
                  </View>
                  <Text style={styles.settingLabel}>{t("account.darkMode")}</Text>
                  <Switch
                    accessibilityLabel={t("account.darkMode")}
                    onValueChange={(enabled) =>
                      void setAppearance(enabled ? "dark" : "light")
                    }
                    thumbColor={Theme.brand.white}
                    trackColor={{
                      false: themeColors.border,
                      true: themeColors.blue,
                    }}
                    value={appearance === "dark"}
                  />
                </View>
              </View>

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>{t("account.language")}</Text>
                <View style={styles.languageList}>
                  {APP_LANGUAGES.map((item) => (
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityState={{ selected: language === item.code }}
                      key={item.code}
                      onPress={() => void selectLanguage(item.code)}
                      style={[
                        styles.languageOption,
                        language === item.code && styles.languageOptionSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.languageLabel,
                          language === item.code && styles.languageLabelSelected,
                        ]}
                      >
                        {item.nativeLabel}
                      </Text>
                      {language === item.code ? (
                        <Ionicons
                          name="checkmark"
                          size={17}
                          color={themeColors.blue}
                        />
                      ) : null}
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {error ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {error}
                </Text>
              ) : null}
              <TouchableOpacity
                accessibilityRole="button"
                disabled={loading}
                onPress={() => void logout()}
                style={styles.logoutButton}
              >
                {loading ? (
                  <ActivityIndicator color={themeColors.danger} />
                ) : (
                  <>
                    <Ionicons
                      name="log-out-outline"
                      size={19}
                      color={themeColors.danger}
                    />
                    <Text style={styles.logoutLabel}>{t("account.signOut")}</Text>
                  </>
                )}
              </TouchableOpacity>
            </ScrollView>
      </BottomSheet>
    </>
  );
}

const createStyles = (themeColors: ThemePalette) => StyleSheet.create({
  iconButton: {
    width: Theme.touchTarget,
    height: Theme.touchTarget,
    borderRadius: Theme.radii.button,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.white,
  },
  scrim: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "transparent",
  },
  sheet: {
    maxHeight: "88%",
    borderTopLeftRadius: Theme.radii.sheet,
    borderTopRightRadius: Theme.radii.sheet,
    backgroundColor: themeColors.white,
    borderTopWidth: 1,
    borderColor: themeColors.border,
    shadowColor: "#020617",
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.14,
    shadowRadius: 20,
    elevation: 18,
    paddingTop: Theme.spacing.md,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Theme.spacing.screen,
    paddingBottom: Theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: themeColors.border,
  },
  headingCopy: { flex: 1, gap: 4 },
  eyebrow: {
    color: themeColors.blue,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  title: { color: themeColors.text, fontSize: Theme.typography.heading.fontSize, lineHeight: Theme.typography.heading.lineHeight, fontWeight: "700" },
  closeButton: {
    width: Theme.touchTarget,
    height: Theme.touchTarget,
    borderRadius: Theme.radii.button,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: themeColors.background,
  },
  content: { padding: Theme.spacing.screen, paddingBottom: 40, gap: Theme.spacing.lg },
  profileCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.md,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    backgroundColor: themeColors.background,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: Theme.radii.inner,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarInitials: { color: Theme.brand.white, fontSize: Theme.typography.body.fontSize, fontWeight: "700" },
  profileCopy: { flex: 1, gap: Theme.spacing.xxs },
  profileTitle: { color: themeColors.text, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
  detail: { color: themeColors.muted, fontSize: Theme.typography.bodySmall.fontSize },
  status: { color: themeColors.blue, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  section: { gap: Theme.spacing.sm },
  sectionTitle: { color: themeColors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  settingRow: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.md,
    paddingHorizontal: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    backgroundColor: themeColors.background,
  },
  settingIcon: {
    width: 40,
    height: 40,
    borderRadius: Theme.radii.inner,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: themeColors.white,
  },
  settingLabel: { flex: 1, color: themeColors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  languageList: { gap: Theme.spacing.xs },
  languageOption: {
    minHeight: Theme.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Theme.spacing.md,
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.background,
  },
  languageOptionSelected: {
    borderWidth: 1,
    borderColor: themeColors.blue,
    backgroundColor: themeColors.blueSoft,
  },
  languageLabel: { color: themeColors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "500" },
  languageLabelSelected: { color: themeColors.blue, fontWeight: "700" },
  error: { color: themeColors.danger, fontSize: Theme.typography.bodySmall.fontSize, lineHeight: Theme.typography.bodySmall.lineHeight },
  logoutButton: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Theme.spacing.sm,
    borderRadius: Theme.radii.button,
    borderWidth: 1,
    borderColor: themeColors.danger,
    backgroundColor: themeColors.white,
  },
  logoutLabel: { color: themeColors.danger, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
});
