import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Theme } from "@/constants/Theme";
import { ModalAtmosphere } from "@/components/ModalAtmosphere";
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
        <Ionicons name="person-circle-outline" size={24} color={Theme.colors.text} />
      </TouchableOpacity>
      <Modal
        animationType="slide"
        onRequestClose={() => setVisible(false)}
        transparent
        visible={visible}
      >
        <View style={styles.scrim}>
          <ModalAtmosphere />
          <SafeAreaView edges={["bottom"]} style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <View style={styles.headingCopy}>
                <Text style={styles.title}>{t("account.settings")}</Text>
              </View>
              <TouchableOpacity
                accessibilityLabel={t("nav.close")}
                accessibilityRole="button"
                onPress={() => setVisible(false)}
                style={styles.closeButton}
              >
                <Ionicons name="close" size={21} color={Theme.colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView
              contentContainerStyle={styles.content}
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.profileCard}>
                <LinearGradient
                  colors={["#0066FF", "#0B0B0F"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.avatar}
                >
                  <Text style={styles.avatarInitials}>
                    {(profile ? roleLabels[profile.role] : "Vonix")
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part[0]?.toUpperCase())
                      .join("") || "V"}
                  </Text>
                </LinearGradient>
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
                      color={Theme.colors.blue}
                    />
                  </View>
                  <Text style={styles.settingLabel}>{t("account.darkMode")}</Text>
                  <Switch
                    accessibilityLabel={t("account.darkMode")}
                    onValueChange={(enabled) =>
                      void setAppearance(enabled ? "dark" : "light")
                    }
                    thumbColor="#FFFFFF"
                    trackColor={{
                      false: Theme.colors.border,
                      true: Theme.colors.blue,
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
                          color={Theme.colors.blue}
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
                  <ActivityIndicator color={Theme.colors.danger} />
                ) : (
                  <>
                    <Ionicons
                      name="log-out-outline"
                      size={19}
                      color={Theme.colors.danger}
                    />
                    <Text style={styles.logoutLabel}>{t("account.signOut")}</Text>
                  </>
                )}
              </TouchableOpacity>
            </ScrollView>
          </SafeAreaView>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
  },
  scrim: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "transparent",
  },
  sheet: {
    maxHeight: "88%",
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    backgroundColor: Theme.colors.white,
    borderTopWidth: 1,
    borderColor: "rgba(59,130,246,0.28)",
    shadowColor: "#020617",
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.28,
    shadowRadius: 22,
    elevation: 18,
    paddingTop: 16,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingBottom: 15,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Theme.colors.border,
  },
  headingCopy: { flex: 1, gap: 4 },
  eyebrow: {
    color: Theme.colors.blue,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.2,
  },
  title: { color: Theme.colors.text, fontSize: 19, fontWeight: "800" },
  closeButton: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Theme.colors.background,
  },
  content: { padding: 20, paddingBottom: 30, gap: 18 },
  profileCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    padding: 15,
    borderRadius: 18,
    backgroundColor: Theme.colors.background,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 16,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarInitials: { color: "#FFFFFF", fontSize: 18, fontWeight: "900" },
  profileCopy: { flex: 1, gap: 3 },
  profileTitle: { color: Theme.colors.text, fontSize: 15, fontWeight: "800" },
  detail: { color: Theme.colors.muted, fontSize: 11 },
  status: { color: Theme.colors.blue, fontSize: 12, fontWeight: "700" },
  section: { gap: 10 },
  sectionTitle: { color: Theme.colors.text, fontSize: 14, fontWeight: "800" },
  settingRow: {
    minHeight: 55,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 12,
    borderRadius: 15,
    backgroundColor: Theme.colors.background,
  },
  settingIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Theme.colors.white,
  },
  settingLabel: { flex: 1, color: Theme.colors.text, fontSize: 13, fontWeight: "700" },
  languageList: { gap: 7 },
  languageOption: {
    minHeight: 45,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 13,
    borderRadius: 13,
    backgroundColor: Theme.colors.background,
  },
  languageOptionSelected: {
    borderWidth: 1,
    borderColor: Theme.colors.blue,
    backgroundColor: Theme.colors.blueSoft,
  },
  languageLabel: { color: Theme.colors.text, fontSize: 13, fontWeight: "600" },
  languageLabelSelected: { color: Theme.colors.blue, fontWeight: "800" },
  error: { color: Theme.colors.danger, fontSize: 12, lineHeight: 18 },
  logoutButton: {
    minHeight: 49,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Theme.colors.danger,
    backgroundColor: Theme.colors.white,
  },
  logoutLabel: { color: Theme.colors.danger, fontSize: 14, fontWeight: "800" },
});
