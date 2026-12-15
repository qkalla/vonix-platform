import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Linking, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  AppText,
  Avatar,
  Dialog,
  Divider,
  ListRow,
  Radio,
  Skeleton,
  StatusPill,
  Switch,
  Toast,
  TopBar,
  useLockedNavigation,
} from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import {
  loadNotificationPreferences,
  saveNotificationPreferences,
  type NotificationPreferences,
} from "@/components/account/accountStorage";
import type { DesignTokens } from "@/constants/tokens";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { deactivateBusinessDemo } from "@/services/businessDemo";
import { selectionHaptic } from "@/services/haptics";
import { APP_LANGUAGES } from "@/services/language";
import {
  getPartnerProfileSnapshot,
  getPartnerRole,
  signOutPartner,
  type PartnerProfileSnapshot,
  type PartnerRole,
} from "@/services/partnerOnboarding";
import { useAppTheme, type AppearanceMode } from "@/services/theme";

const businessRoleLabels: Record<PartnerRole, string> = {
  ride_driver: "Ride driver",
  cargo_driver: "Cargo operator",
  moped_courier: "Moped courier",
  restaurant: "Restaurant",
  retail_shop: "Shop",
  grocery_store: "Supermarket",
  fleet: "Fleet Owner",
};

export default function SettingsScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { appearance, darkMode, setAppearance } = useAppTheme();
  const { language, tt } = useUiText();
  const { push, replace } = useLockedNavigation();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notifications, setNotifications] = useState<NotificationPreferences>({
    tripUpdates: true,
    offers: false,
  });
  const [partnerRole, setPartnerRole] = useState<PartnerRole | null>(null);
  const [partnerProfile, setPartnerProfile] =
    useState<PartnerProfileSnapshot | null>(null);
  const [emergencyConfirmOpen, setEmergencyConfirmOpen] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const tasks: Promise<unknown>[] = [];
    if (IS_BUSINESS_APP) {
      tasks.push(
        Promise.all([getPartnerRole(), getPartnerProfileSnapshot()]).then(
          ([role, profile]) => {
            if (!active) return;
            setPartnerRole(role);
            setPartnerProfile(profile);
          },
        ),
      );
    } else {
      tasks.push(
        loadNotificationPreferences().then((prefs) => {
          if (active) setNotifications(prefs);
        }),
      );
    }
    void Promise.allSettled(tasks).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const returnToPartnerDashboard = useCallback(() => {
    if (partnerRole === "restaurant") replace("/restaurant" as never);
    else if (partnerRole === "moped_courier") replace("/moped" as never);
    else if (partnerRole === "retail_shop" || partnerRole === "grocery_store") {
      replace("/dashboard" as never);
    } else {
      replace("/driver/dashboard" as never);
    }
    return true;
  }, [partnerRole, replace]);

  const changeAppearance = async (mode: AppearanceMode) => {
    if (saving) return;
    setSaving(true);
    try {
      await setAppearance(mode);
      selectionHaptic();
    } catch {
      setToast(tt("account.appearanceSaveError", "Could not update appearance."));
    } finally {
      setSaving(false);
    }
  };

  const toggleNotification = async (
    key: keyof NotificationPreferences,
    value: boolean,
  ) => {
    const next = { ...notifications, [key]: value };
    setNotifications(next);
    setSaving(true);
    try {
      await saveNotificationPreferences(next);
      selectionHaptic();
    } catch {
      setToast(tt("account.preferenceSaveError", "Could not save preferences."));
    } finally {
      setSaving(false);
    }
  };

  const handleBusinessSignOut = async () => {
    setSaving(true);
    try {
      await signOutPartner();
      await deactivateBusinessDemo().catch(() => undefined);
      setSignOutConfirmOpen(false);
      replace("/driver" as never);
    } catch {
      await deactivateBusinessDemo().catch(() => undefined);
      setToast("Could not safely sign out of Vonix Business.");
    } finally {
      setSaving(false);
    }
  };

  const languageLabel =
    APP_LANGUAGES.find((item) => item.code === language)?.nativeLabel ?? language;

  const appearanceOptions: readonly { value: AppearanceMode; label: string }[] = [
    { value: "light", label: tt("ui.appearance.light") },
    { value: "dark", label: tt("ui.appearance.dark") },
    { value: "system", label: tt("ui.appearance.system") },
  ];

  const partnerName = partnerProfile
    ? businessRoleLabels[partnerProfile.role]
    : "Vonix partner";

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar
        title={tt("ui.settings.title")}
        fallbackRoute={IS_BUSINESS_APP ? "/driver" : "/(tabs)/account"}
        onBack={IS_BUSINESS_APP ? returnToPartnerDashboard : undefined}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.skeletonWrap}>
            <Skeleton width="100%" height={56} />
            <Skeleton width="100%" height={56} />
            <Skeleton width="100%" height={56} />
          </View>
        ) : (
          <>
            {IS_BUSINESS_APP ? (
              <>
                <View style={styles.partnerHeader}>
                  <Avatar name={partnerName} size={52} />
                  <View style={styles.partnerCopy}>
                    <AppText variant="cardTitle" weight="semibold">
                      {partnerName}
                    </AppText>
                    {partnerProfile ? (
                      <StatusPill
                        label={partnerProfile.verificationStatus.replaceAll("_", " ")}
                        tone="neutral"
                      />
                    ) : null}
                  </View>
                </View>
                <Divider />
              </>
            ) : null}

            <View style={styles.section}>
              <AppText variant="caption" tone="muted" style={styles.groupTitle}>
                {tt("ui.language.title")}
              </AppText>
              <ListRow
                icon="language-outline"
                title={tt("ui.language.title")}
                value={languageLabel}
                onPress={() => push("/account/language" as never)}
              />
            </View>

            <Divider />

            <View style={styles.section}>
              <AppText variant="caption" tone="muted" style={styles.groupTitle}>
                {tt("ui.appearance.title")}
              </AppText>
              <View accessibilityRole="radiogroup">
                {appearanceOptions.map((option, idx) => (
                  <React.Fragment key={option.value}>
                    <Radio
                      label={option.label}
                      selected={appearance === option.value}
                      disabled={saving}
                      onPress={() => void changeAppearance(option.value)}
                    />
                    {idx < appearanceOptions.length - 1 ? <Divider /> : null}
                  </React.Fragment>
                ))}
              </View>
            </View>

            {!IS_BUSINESS_APP ? (
              <>
                <Divider />
                <View style={styles.section}>
                  <AppText variant="caption" tone="muted" style={styles.groupTitle}>
                    {tt("ui.notifications.title")}
                  </AppText>
                  <Switch
                    label={tt("ui.notifications.tripUpdates")}
                    subtitle={tt("ui.notifications.tripUpdatesHint")}
                    value={notifications.tripUpdates}
                    disabled={saving}
                    onValueChange={(val) => void toggleNotification("tripUpdates", val)}
                  />
                  <Divider />
                  <Switch
                    label={tt("ui.notifications.offers")}
                    subtitle={tt("ui.notifications.offersHint")}
                    value={notifications.offers}
                    disabled={saving}
                    onValueChange={(val) => void toggleNotification("offers", val)}
                  />
                </View>

                <Divider />

                <View style={styles.section}>
                  <AppText variant="caption" tone="muted" style={styles.groupTitle}>
                    {tt("ui.account.group.preferences")}
                  </AppText>
                  <ListRow
                    icon="shield-checkmark-outline"
                    title={tt("ui.safety.title")}
                    onPress={() => push("/account/safety" as never)}
                    showDivider
                  />
                  <ListRow
                    icon="call-outline"
                    title={tt("ui.safety.emergencyTitle")}
                    subtitle={tt("ui.safety.emergencySubtitle")}
                    destructive
                    onPress={() => setEmergencyConfirmOpen(true)}
                  />
                </View>
              </>
            ) : null}

            <Divider />

            <View style={styles.section}>
              <AppText variant="caption" tone="muted" style={styles.groupTitle}>
                {tt("ui.account.group.support")}
              </AppText>
              <ListRow
                icon="lock-closed-outline"
                title={tt("ui.security.title")}
                onPress={() => push("/account/security" as never)}
                showDivider
              />
              <ListRow
                icon="help-circle-outline"
                title={tt("ui.help.title")}
                onPress={() => push("/account/help" as never)}
                showDivider
              />
              <ListRow
                icon="document-text-outline"
                title={tt("ui.legal.title")}
                onPress={() => push("/account/legal" as never)}
                showDivider
              />
              <ListRow
                icon="information-circle-outline"
                title={tt("ui.about.title")}
                onPress={() => push("/account/about" as never)}
              />
            </View>

            {IS_BUSINESS_APP &&
            partnerRole &&
            ["restaurant", "grocery_store", "retail_shop"].includes(partnerRole) ? (
              <>
                <Divider />
                <View style={styles.section}>
                  <AppText variant="caption" tone="muted" style={styles.groupTitle}>
                    {tt("ui.account.group.store", "Store")}
                  </AppText>
                  <ListRow
                    icon="map-outline"
                    title={tt("business.deliveryZone", "Delivery zone")}
                    subtitle={tt(
                      "business.deliveryZoneHint",
                      "Set your radius or draw the coverage area",
                    )}
                    onPress={() => push("/business/delivery-zone" as never)}
                  />
                </View>
              </>
            ) : null}

            {IS_BUSINESS_APP ? (
              <>
                <Divider />
                <ListRow
                  icon="phone-portrait-outline"
                  title={tt("ui.devices.title")}
                  onPress={() => push("/settings/devices" as never)}
                  showDivider
                />
                <ListRow
                  icon="log-out-outline"
                  title={tt("ui.account.logout")}
                  destructive
                  showChevron={false}
                  onPress={() => setSignOutConfirmOpen(true)}
                />
              </>
            ) : null}
          </>
        )}
      </ScrollView>

      <Dialog
        visible={emergencyConfirmOpen}
        title={tt("ui.safety.emergencyTitle")}
        description={tt("settings.emergencyConfirm", "Call emergency services at 112 now?")}
        onClose={() => setEmergencyConfirmOpen(false)}
        secondaryAction={{
          label: tt("ui.common.cancel"),
          onPress: () => setEmergencyConfirmOpen(false),
        }}
        primaryAction={{
          label: tt("settings.callEmergency", "Call 112"),
          tone: "danger",
          onPress: () => {
            setEmergencyConfirmOpen(false);
            void Linking.openURL("tel:112").catch(() =>
              setToast("Could not open the phone dialer."),
            );
          },
        }}
      />

      <Dialog
        visible={signOutConfirmOpen}
        title={tt("ui.account.logoutConfirmTitle")}
        description="Sign out of your Vonix Business session on this device?"
        onClose={() => setSignOutConfirmOpen(false)}
        secondaryAction={{
          label: tt("ui.common.cancel"),
          onPress: () => setSignOutConfirmOpen(false),
        }}
        primaryAction={{
          label: tt("ui.account.logout"),
          tone: "danger",
          loading: saving,
          onPress: handleBusinessSignOut,
        }}
      />

      {toast ? (
        <View pointerEvents="none" style={styles.toastWrap}>
          <Toast message={toast} tone="danger" />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: tokens.colors.background,
    },
    content: {
      paddingHorizontal: tokens.spacing.screen,
      paddingTop: tokens.spacing.md,
      paddingBottom: tokens.spacing.xxl,
      gap: tokens.spacing.md,
    },
    skeletonWrap: {
      gap: tokens.spacing.sm,
    },
    partnerHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.md,
      paddingVertical: tokens.spacing.xs,
    },
    partnerCopy: {
      flex: 1,
      gap: tokens.spacing.xs,
    },
    section: {
      gap: tokens.spacing.xxs,
    },
    groupTitle: {
      paddingTop: tokens.spacing.xs,
      paddingBottom: tokens.spacing.xxs,
    },
    toastWrap: {
      position: "absolute",
      left: tokens.spacing.screen,
      right: tokens.spacing.screen,
      bottom: tokens.spacing.lg,
    },
  });
