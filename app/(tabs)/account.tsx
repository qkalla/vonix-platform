import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AppText,
  Avatar,
  Dialog,
  Divider,
  ErrorState,
  ListRow,
  PrimaryButton,
  Skeleton,
  Toast,
  formatCurrencyAMD,
  useLockedNavigation,
} from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import { useLockedPress } from "@/components/useLockedPress";
import {
  copyToClipboardSafe,
  getPublicVonixTag,
  loadPassengerProfile,
  savePassengerProfile,
  type PassengerProfile,
} from "@/components/account/accountStorage";
import type { DesignTokens } from "@/constants/tokens";
import { api } from "@/services/api";
import { useAuthState } from "@/services/authState";
import { performLogout } from "@/services/logout";
import { selectionHaptic } from "@/services/haptics";
import { APP_LANGUAGES } from "@/services/language";
import { getStoredPaymentMethod, type PaymentMethodChoice } from "@/services/paymentMethod";
import { getSavedPlaces } from "@/services/savedPlaces";
import { useAppTheme } from "@/services/theme";
import { getVonixCoinWallet } from "@/services/vonixApi";

export default function AccountScreen() {
  const tokens = useTokens();
  const insets = useSafeAreaInsets();
  const bottomOffset = Math.max(insets.bottom, 12);
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { appearance, darkMode } = useAppTheme();
  const { language, tt } = useUiText();
  const { push } = useLockedNavigation();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const auth = useAuthState();
  const signedIn = auth.status === "signedIn";
  const [profile, setProfile] = useState<PassengerProfile | null>(null);
  const [vonixId, setVonixId] = useState("VNX");
  const [savedPlacesCount, setSavedPlacesCount] = useState(0);
  const [coinBalance, setCoinBalance] = useState<number | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodChoice>("cash");
  const [logoutDialogVisible, setLogoutDialogVisible] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((current) => (current === msg ? null : current));
    }, 2600);
  }, []);

  const hydrate = useCallback(async () => {
    if (auth.status === "loading") return;
    setLoadError(false);
    try {
      const isSignedIn = auth.status === "signedIn";

      if (isSignedIn) {
        const [loadedProfile, places, method] = await Promise.all([
          loadPassengerProfile(),
          getSavedPlaces().catch(() => []),
          getStoredPaymentMethod(),
        ]);
        // Prefer the server-side registered name/phone so the header shows
        // the real account identity instead of "Vonix member".
        let mergedProfile = loadedProfile;
        try {
          const me = await api.get<{
            user?: { firstName?: string; lastName?: string; phone?: string | null };
          }>("/auth/me", { retryOnUnauthorized: false });
          const serverName = [me?.user?.firstName, me?.user?.lastName]
            .filter(Boolean)
            .join(" ")
            .trim();
          const serverPhone = typeof me?.user?.phone === "string" ? me.user.phone : "";
          if (serverName || serverPhone) {
            mergedProfile = {
              name: serverName || loadedProfile?.name || "",
              phone: serverPhone || loadedProfile?.phone || "",
              avatarUri: loadedProfile?.avatarUri,
              avatarEmoji: loadedProfile?.avatarEmoji,
              publicId: loadedProfile?.publicId,
              rating: loadedProfile?.rating,
            };
            void savePassengerProfile(mergedProfile).catch(() => undefined);
          }
        } catch {
          // offline — keep the local profile
        }
        setProfile(mergedProfile);
        setSavedPlacesCount(places.length);
        setPaymentMethod(method);
        setVonixId(await getPublicVonixTag(mergedProfile));

        void getVonixCoinWallet()
          .then((wallet) => setCoinBalance(wallet.balanceCoins))
          .catch(() => setCoinBalance(null));
      } else {
        setProfile(null);
        setSavedPlacesCount(0);
        setCoinBalance(null);
      }
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [auth.status]);

  useFocusEffect(
    useCallback(() => {
      void hydrate();
    }, [hydrate]),
  );

  const handleCopyId = useCallback(async () => {
    selectionHaptic();
    const copied = await copyToClipboardSafe(vonixId);
    if (copied) {
      showToast(tt("ui.account.copied"));
    }
  }, [showToast, tt, vonixId]);

  const { run: runCopyId } = useLockedPress(handleCopyId);
  const { run: runEditProfile } = useLockedPress(() => push("/account/profile" as never));
  const { run: runSignIn } = useLockedPress(() => push("/welcome" as never));

  const handleConfirmLogout = useCallback(async () => {
    setLoggingOut(true);
    try {
      await performLogout();
      setLogoutDialogVisible(false);
      router.replace("/(tabs)" as never);
      showToast(tt("ui.account.logout"));
    } finally {
      setLoggingOut(false);
    }
  }, [router, showToast, tt]);

  const languageLabel =
    APP_LANGUAGES.find((item) => item.code === language)?.nativeLabel ?? language;

  const appearanceLabel =
    appearance === "dark"
      ? tt("ui.appearance.dark")
      : appearance === "light"
        ? tt("ui.appearance.light")
        : tt("ui.appearance.system");

  const paymentLabel =
    paymentMethod === "business"
      ? tt("ui.payments.business")
      : paymentMethod === "card"
        ? tt("ui.payments.card")
        : tt("ui.payments.cash");

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: 62 + bottomOffset + 32 }]}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.skeletonGroup}>
            <Skeleton width="55%" height={28} />
            <Skeleton width="100%" height={72} />
            <Skeleton width="100%" height={56} />
            <Skeleton width="100%" height={56} />
            <Skeleton width="100%" height={56} />
          </View>
        ) : loadError ? (
          <ErrorState
            title={tt("ui.account.title")}
            description={tt("account.genericError", "Could not load account details.")}
            retryLabel={tt("ui.common.retry")}
            onRetry={() => {
              setLoading(true);
              void hydrate();
            }}
          />
        ) : !signedIn ? (
          <>
            <View style={styles.guestHeader}>
              <AppText variant="screenTitle" weight="semibold">
                {tt("ui.account.guestTitle")}
              </AppText>
              <AppText variant="bodyCompact" tone="muted">
                {tt("ui.account.guestSubtitle")}
              </AppText>
              <PrimaryButton
                label={tt("ui.account.guestTitle")}
                fullWidth
                onPress={() => void runSignIn()}
                style={styles.guestButton}
              />
            </View>

            <Divider />

            <View style={styles.section}>
              <AppText variant="caption" tone="muted" style={styles.groupTitle}>
                {tt("ui.account.group.preferences")}
              </AppText>
              <ListRow
                icon="language-outline"
                title={tt("ui.account.language")}
                value={languageLabel}
                onPress={() => push("/account/language" as never)}
                showDivider
              />
              <ListRow
                icon="contrast-outline"
                title={tt("ui.account.appearance")}
                value={appearanceLabel}
                onPress={() => push("/account/appearance" as never)}
              />
            </View>

            <Divider />

            <View style={styles.section}>
              <AppText variant="caption" tone="muted" style={styles.groupTitle}>
                {tt("ui.account.group.support")}
              </AppText>
              <ListRow
                icon="help-circle-outline"
                title={tt("ui.account.help")}
                onPress={() => push("/account/help" as never)}
                showDivider
              />
              <ListRow
                icon="document-text-outline"
                title={tt("ui.account.legal")}
                onPress={() => push("/account/legal" as never)}
                showDivider
              />
              <ListRow
                icon="information-circle-outline"
                title={tt("ui.account.about")}
                onPress={() => push("/account/about" as never)}
                showDivider
              />
              <ListRow
                icon="briefcase-outline"
                title={tt("ui.account.earn")}
                onPress={() => push("/landing" as never)}
              />
            </View>
          </>
        ) : (
          <>
            <View style={styles.profileHeader}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={tt("ui.account.editProfile")}
                onPress={() => void runEditProfile()}
                style={({ pressed }) => [styles.profileTap, pressed && styles.pressed]}
              >
                <Avatar
                  name={profile?.name || tt("ui.account.memberFallback")}
                  source={profile?.avatarUri ? { uri: profile.avatarUri } : undefined}
                  emoji={profile?.avatarEmoji}
                  size={56}
                />
                <View style={styles.profileInfo}>
                  <AppText variant="sectionTitle" weight="semibold" numberOfLines={1}>
                    {profile?.name || tt("ui.account.memberFallback")}
                  </AppText>
                  {profile?.phone ? (
                    <AppText variant="caption" tone="muted" tabular>
                      {profile.phone}
                    </AppText>
                  ) : null}
                  <View style={styles.profileMetaRow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${tt("ui.account.vonixId")} ${vonixId}`}
                      onPress={() => void runCopyId()}
                      style={styles.idCopyChip}
                    >
                      <AppText variant="caption" tone="muted" tabular>
                        {vonixId}
                      </AppText>
                      <Ionicons
                        name="copy-outline"
                        size={13}
                        color={tokens.colors.textMuted}
                      />
                    </Pressable>
                    {typeof profile?.rating === "number" &&
                    Number.isFinite(profile.rating) &&
                    profile.rating > 0 ? (
                      <View style={styles.ratingInline}>
                        <Ionicons name="star" size={14} color={tokens.colors.warning} />
                        <AppText variant="caption" weight="medium" tabular>
                          {profile.rating.toFixed(1)}
                        </AppText>
                      </View>
                    ) : null}
                  </View>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={18}
                  color={tokens.colors.textSubtle}
                />
              </Pressable>
            </View>

            <View style={styles.quickActions}>
              <QuickActionTile
                icon="wallet-outline"
                label={tt("ui.account.quick.wallet")}
                onPress={() => push("/account/wallet" as never)}
              />
              <QuickActionTile
                icon="receipt-outline"
                label={tt("ui.account.quick.orders")}
                onPress={() => push("/(tabs)/activity" as never)}
              />
              <QuickActionTile
                icon="location-outline"
                label={tt("ui.account.quick.places")}
                onPress={() => push("/account/places" as never)}
              />
              <QuickActionTile
                icon="help-circle-outline"
                label={tt("ui.account.quick.help")}
                onPress={() => push("/account/help" as never)}
              />
            </View>

            <Divider />

            <View style={styles.section}>
              <AppText variant="caption" tone="muted" style={styles.groupTitle}>
                {tt("ui.account.group.activity")}
              </AppText>
              <ListRow
                icon="time-outline"
                title={tt("ui.account.history")}
                onPress={() => push("/(tabs)/activity" as never)}
                showDivider
              />
              <ListRow
                icon="bookmark-outline"
                title={tt("ui.account.savedPlaces")}
                value={savedPlacesCount > 0 ? String(savedPlacesCount) : undefined}
                onPress={() => push("/account/places" as never)}
                showDivider
              />
              <ListRow
                icon="heart-outline"
                title={tt("ui.account.favorites")}
                onPress={() => push("/account/favorites" as never)}
              />
            </View>

            <Divider />

            <View style={styles.section}>
              <AppText variant="caption" tone="muted" style={styles.groupTitle}>
                {tt("ui.account.group.payments")}
              </AppText>
              <ListRow
                icon="card-outline"
                title={tt("ui.account.payments")}
                value={paymentLabel}
                onPress={() => push("/account/payments" as never)}
                showDivider
              />
              <ListRow
                icon="star-outline"
                title={tt("ui.account.points", "Vonix Points")}
                onPress={() => push("/account/points" as never)}
                showDivider
              />
              <ListRow
                icon="wallet-outline"
                title={tt("ui.account.walletPromo")}
                value={coinBalance !== null ? formatCurrencyAMD(coinBalance) : undefined}
                onPress={() => push("/account/wallet" as never)}
                showDivider
              />
              <ListRow
                icon="gift-outline"
                title={tt("ui.account.invite")}
                onPress={() => push("/account/invite" as never)}
              />
            </View>

            <Divider />

            <View style={styles.section}>
              <AppText variant="caption" tone="muted" style={styles.groupTitle}>
                {tt("ui.account.group.preferences")}
              </AppText>
              <ListRow
                icon="notifications-outline"
                title={tt("ui.account.notifications")}
                onPress={() => push("/account/notifications" as never)}
                showDivider
              />
              <ListRow
                icon="shield-checkmark-outline"
                title={tt("ui.account.trustedContacts")}
                onPress={() => push("/account/safety" as never)}
                showDivider
              />
              <ListRow
                icon="lock-closed-outline"
                title={tt("ui.account.security")}
                onPress={() => push("/account/security" as never)}
                showDivider
              />
              <ListRow
                icon="language-outline"
                title={tt("ui.account.language")}
                value={languageLabel}
                onPress={() => push("/account/language" as never)}
                showDivider
              />
              <ListRow
                icon="contrast-outline"
                title={tt("ui.account.appearance")}
                value={appearanceLabel}
                onPress={() => push("/account/appearance" as never)}
              />
            </View>

            <Divider />

            <View style={styles.section}>
              <AppText variant="caption" tone="muted" style={styles.groupTitle}>
                {tt("ui.account.group.support")}
              </AppText>
              <ListRow
                icon="help-circle-outline"
                title={tt("ui.account.help")}
                onPress={() => push("/account/help" as never)}
                showDivider
              />
              <ListRow
                icon="document-text-outline"
                title={tt("ui.account.legal")}
                onPress={() => push("/account/legal" as never)}
                showDivider
              />
              <ListRow
                icon="information-circle-outline"
                title={tt("ui.account.about")}
                onPress={() => push("/account/about" as never)}
                showDivider
              />
              <ListRow
                icon="briefcase-outline"
                title={tt("ui.account.earn")}
                onPress={() => push("/landing" as never)}
              />
            </View>

            <Divider />

            <View style={styles.section}>
              <ListRow
                icon="phone-portrait-outline"
                title={tt("ui.devices.title")}
                onPress={() => push("/account/devices" as never)}
                showDivider
              />
              <ListRow
                icon="log-out-outline"
                title={tt("ui.account.logout")}
                showChevron={false}
                onPress={() => setLogoutDialogVisible(true)}
                showDivider
              />
              <ListRow
                icon="trash-outline"
                title={tt("ui.account.deleteAccount")}
                destructive
                onPress={() => push("/account/delete" as never)}
              />
            </View>
          </>
        )}
      </ScrollView>

      {toastMessage ? (
        <View pointerEvents="none" style={styles.toastWrap}>
          <Toast message={toastMessage} tone="neutral" />
        </View>
      ) : null}

      <Dialog
        visible={logoutDialogVisible}
        title={tt("ui.account.logoutConfirmTitle")}
        description={tt("ui.account.logoutConfirmBody")}
        onClose={() => setLogoutDialogVisible(false)}
        secondaryAction={{
          label: tt("ui.common.cancel"),
          onPress: () => setLogoutDialogVisible(false),
        }}
        primaryAction={{
          label: tt("ui.account.logout"),
          tone: "danger",
          loading: loggingOut,
          onPress: handleConfirmLogout,
        }}
      />
    </SafeAreaView>
  );
}

function QuickActionTile({
  icon,
  label,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
}) {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { run, busy } = useLockedPress(onPress);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy}
      onPress={() => void run()}
      style={({ pressed }) => [styles.quickTile, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={22} color={tokens.colors.text} />
      <AppText variant="captionSmall" weight="medium" numberOfLines={1}>
        {label}
      </AppText>
    </Pressable>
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
    skeletonGroup: {
      gap: tokens.spacing.md,
      paddingTop: tokens.spacing.sm,
    },
    guestHeader: {
      gap: tokens.spacing.sm,
      paddingVertical: tokens.spacing.md,
    },
    guestButton: {
      marginTop: tokens.spacing.xs,
    },
    profileHeader: {
      paddingVertical: tokens.spacing.sm,
    },
    profileTap: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.md,
      minHeight: 64,
    },
    profileInfo: {
      flex: 1,
      gap: 4,
    },
    profileMetaRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.sm,
    },
    idCopyChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xxs,
      minHeight: 28,
    },
    ratingInline: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
    },
    quickActions: {
      flexDirection: "row",
      gap: tokens.spacing.xs,
    },
    quickTile: {
      flex: 1,
      minHeight: 74,
      alignItems: "center",
      justifyContent: "center",
      gap: tokens.spacing.xs,
      paddingHorizontal: tokens.spacing.xs,
      borderRadius: tokens.radii.inner,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    section: {
      paddingTop: tokens.spacing.xs,
    },
    groupTitle: {
      paddingBottom: tokens.spacing.xxs,
    },
    toastWrap: {
      position: "absolute",
      left: tokens.spacing.screen,
      right: tokens.spacing.screen,
      bottom: tokens.spacing.lg,
    },
    pressed: {
      opacity: 0.76,
    },
  });
