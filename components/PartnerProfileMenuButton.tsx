import { useRouter } from "expo-router";
import { AppText as Text, BottomSheet } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Switch, TouchableOpacity, View } from "react-native";
import { useTokens } from "@/components/ui/useTokens";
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
  fleet: "Fleet Owner",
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
  const tokens = useTokens();
  const styles = createStyles(tokens);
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
          const merchantWorkspace =
            profile.role === "restaurant"
              ? "restaurant"
              : profile.role === "retail_shop" || profile.role === "grocery_store"
                ? "shop"
                : null;
          if (merchantWorkspace) {
            router.push(`/dashboard/${merchantWorkspace}/profile`);
            return;
          }
          setError("");
          setVisible(true);
        }}
        style={styles.iconButton}
      >
        <Ionicons name="person-circle-outline" size={24} color={tokens.colors.text} />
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
                <View style={[styles.avatar, { backgroundColor: tokens.colors.primary }]}>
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
                      color={tokens.colors.blue}
                    />
                  </View>
                  <Text style={styles.settingLabel}>{t("account.darkMode")}</Text>
                  <Switch
                    accessibilityLabel={t("account.darkMode")}
                    onValueChange={(enabled) =>
                      void setAppearance(enabled ? "dark" : "light")
                    }
                    thumbColor={tokens.colors.onPrimary}
                    trackColor={{
                      false: tokens.colors.border,
                      true: tokens.colors.blue,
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
                          color={tokens.colors.blue}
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
                  <ActivityIndicator color={tokens.colors.danger} />
                ) : (
                  <>
                    <Ionicons
                      name="log-out-outline"
                      size={19}
                      color={tokens.colors.danger}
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

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  iconButton: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    borderRadius: tokens.radii.button,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  scrim: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "transparent",
  },
  sheet: {
    maxHeight: "88%",
    borderTopLeftRadius: tokens.radii.sheet,
    borderTopRightRadius: tokens.radii.sheet,
    backgroundColor: tokens.colors.white,
    borderTopWidth: 1,
    borderColor: tokens.colors.border,
    shadowColor: "#020617",
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.14,
    shadowRadius: 20,
    elevation: 18,
    paddingTop: tokens.spacing.md,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: tokens.spacing.screen,
    paddingBottom: tokens.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: tokens.colors.border,
  },
  headingCopy: { flex: 1, gap: 4 },
  eyebrow: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  title: { color: tokens.colors.text, fontSize: tokens.typography.screenTitle.fontSize, lineHeight: tokens.typography.screenTitle.lineHeight, fontWeight: "700" },
  closeButton: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    borderRadius: tokens.radii.button,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: tokens.colors.background,
  },
  content: { padding: tokens.spacing.screen, paddingBottom: 40, gap: tokens.spacing.lg },
  profileCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.background,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: tokens.radii.inner,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarInitials: { color: tokens.colors.onPrimary, fontSize: tokens.typography.body.fontSize, fontWeight: "700" },
  profileCopy: { flex: 1, gap: tokens.spacing.xxs },
  profileTitle: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  detail: { color: tokens.colors.muted, fontSize: tokens.typography.label.fontSize },
  status: { color: tokens.colors.blue, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  section: { gap: tokens.spacing.sm },
  sectionTitle: { color: tokens.colors.text, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  settingRow: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.background,
  },
  settingIcon: {
    width: 40,
    height: 40,
    borderRadius: tokens.radii.inner,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: tokens.colors.white,
  },
  settingLabel: { flex: 1, color: tokens.colors.text, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  languageList: { gap: tokens.spacing.xs },
  languageOption: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.background,
  },
  languageOptionSelected: {
    borderWidth: 1,
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.blueSoft,
  },
  languageLabel: { color: tokens.colors.text, fontSize: tokens.typography.label.fontSize, fontWeight: "500" },
  languageLabelSelected: { color: tokens.colors.blue, fontWeight: "700" },
  error: { color: tokens.colors.danger, fontSize: tokens.typography.label.fontSize, lineHeight: tokens.typography.label.lineHeight },
  logoutButton: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.sm,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.danger,
    backgroundColor: tokens.colors.white,
  },
  logoutLabel: { color: tokens.colors.danger, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
});
