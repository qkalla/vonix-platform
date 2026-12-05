import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AppText,
  Avatar,
  PrimaryButton,
  Skeleton,
  TextButton,
  TextField,
  Toast,
  TopBar,
  useSafeBack,
} from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import {
  loadPassengerProfile,
  savePassengerProfile,
} from "@/components/account/accountStorage";
import type { DesignTokens } from "@/constants/tokens";
import { api, ApiError } from "@/services/api";
import { useAuthState } from "@/services/authState";
import { selectionHaptic } from "@/services/haptics";
import { isValidE164Phone, normalizePhoneInput } from "@/services/phoneNumber";
import { useAppTheme } from "@/services/theme";

const PROFILE_AVATARS = ["🙂", "😎", "🤓", "🥳", "😇", "🤠"] as const;

export default function EditProfileScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const insets = useSafeAreaInsets();
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();
  const auth = useAuthState();
  const signedIn = auth.status === "signedIn";
  const goBack = useSafeBack({ fallback: "/(tabs)/account" });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [avatarUri, setAvatarUri] = useState<string | undefined>(undefined);
  const [avatarEmoji, setAvatarEmoji] = useState<string | undefined>(undefined);
  const [publicId, setPublicId] = useState<string | undefined>(undefined);
  const [rating, setRating] = useState<number | undefined>(undefined);
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [phoneError, setPhoneError] = useState<string | undefined>(undefined);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const profile = await loadPassengerProfile().catch(() => null);
      let serverName = "";
      let serverPhone = "";
      if (signedIn) {
        try {
          const payload = await api.get<{ user?: { firstName?: string; lastName?: string; phone?: string | null } }>(
            "/auth/me",
            { retryOnUnauthorized: false },
          );
          const u = payload?.user;
          serverName = [u?.firstName, u?.lastName].filter(Boolean).join(" ").trim();
          serverPhone = typeof u?.phone === "string" ? u.phone : "";
        } catch {
          // offline or session expired — fall back to local profile
        }
      }
      if (!active) return;
      setName(serverName || profile?.name || "");
      setPhone(serverPhone || profile?.phone || "");
      setAvatarUri(profile?.avatarUri);
      setAvatarEmoji(profile?.avatarEmoji);
      setPublicId(profile?.publicId);
      setRating(profile?.rating);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [signedIn]);

  const pickAvatar = useCallback((emoji: string) => {
    selectionHaptic();
    setAvatarEmoji((current) => (current === emoji ? undefined : emoji));
    setAvatarUri(undefined);
  }, []);

  const handleSave = useCallback(async () => {
    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    let valid = true;

    if (cleanName.length < 2) {
      setNameError(tt("ui.profile.nameError"));
      valid = false;
    } else {
      setNameError(undefined);
    }

    if (cleanPhone && !isValidE164Phone(cleanPhone)) {
      setPhoneError(tt("ui.profile.phoneError"));
      valid = false;
    } else {
      setPhoneError(undefined);
    }

    if (!valid) return;

    setSaving(true);
    try {
      const parts = cleanName.split(/\s+/u).filter(Boolean);
      if (signedIn) {
        await api.patch<unknown>(
          "/auth/me",
          {
            firstName: parts[0] ?? cleanName,
            lastName: parts.slice(1).join(" ") || parts[0] || cleanName,
            ...(cleanPhone ? { phone: normalizePhoneInput(cleanPhone) } : {}),
          },
          { retryOnUnauthorized: false },
        );
      }
      await savePassengerProfile({
        name: cleanName,
        phone: cleanPhone ? normalizePhoneInput(cleanPhone) : "",
        avatarUri,
        avatarEmoji,
        publicId,
        rating,
      });
      selectionHaptic();
      setToast(tt("ui.profile.saved"));
      setTimeout(() => goBack(), 350);
    } catch (cause) {
      setToast(
        cause instanceof ApiError && cause.code === "PHONE_TAKEN"
          ? tt("ui.profile.phoneTaken")
          : tt("ui.profile.saveFailed"),
      );
    } finally {
      setSaving(false);
    }
  }, [avatarEmoji, avatarUri, goBack, name, phone, publicId, rating, signedIn, tt]);

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title={tt("ui.profile.title")} fallbackRoute="/(tabs)/account" />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {loading ? (
            <View style={styles.skeletonWrap}>
              <Skeleton width={80} height={80} radius={40} />
              <Skeleton width="100%" height={56} />
              <Skeleton width="100%" height={56} />
            </View>
          ) : (
            <>
              <View style={styles.avatarBlock}>
                <Avatar
                  name={name || tt("ui.account.memberFallback")}
                  source={avatarUri ? { uri: avatarUri } : undefined}
                  emoji={avatarEmoji}
                  size={80}
                />
                <View style={styles.avatarPicker}>
                  {PROFILE_AVATARS.map((emoji) => {
                    const selected = avatarEmoji === emoji;
                    return (
                      <Pressable
                        key={emoji}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`Avatar ${emoji}`}
                        onPress={() => pickAvatar(emoji)}
                        style={[
                          styles.avatarOption,
                          selected && {
                            borderColor: tokens.colors.blue,
                            backgroundColor: tokens.colors.primarySoft,
                          },
                        ]}
                      >
                        <AppText style={styles.avatarOptionEmoji}>{emoji}</AppText>
                      </Pressable>
                    );
                  })}
                </View>
                {avatarUri || avatarEmoji ? (
                  <TextButton
                    size="sm"
                    label={tt("ui.profile.removePhoto")}
                    onPress={() => {
                      setAvatarUri(undefined);
                      setAvatarEmoji(undefined);
                    }}
                  />
                ) : null}
              </View>

              <TextField
                label={tt("ui.profile.fullName")}
                value={name}
                onChangeText={(value) => {
                  setName(value);
                  if (nameError) setNameError(undefined);
                }}
                placeholder={tt("ui.profile.fullName")}
                autoCapitalize="words"
                autoComplete="name"
                error={nameError}
              />

              <TextField
                label={tt("ui.profile.phone")}
                value={phone}
                onFocus={() => {
                  if (!phone) setPhone("+374");
                }}
                onChangeText={(value) => {
                  setPhone(normalizePhoneInput(value));
                  if (phoneError) setPhoneError(undefined);
                }}
                placeholder="+374 XXXXXXXXX"
                keyboardType="phone-pad"
                autoComplete="tel"
                maxLength={16}
                hint={tt("ui.profile.phoneHint")}
                error={phoneError}
              />
            </>
          )}
        </ScrollView>

        {!loading ? (
          <View
            style={[
              styles.footer,
              { paddingBottom: Math.max(tokens.spacing.md, insets.bottom + tokens.spacing.xs) },
            ]}
          >
            {toast ? (
              <AppText variant="caption" tone="primary" style={styles.inlineToast}>
                {toast}
              </AppText>
            ) : null}
            <PrimaryButton
              label={saving ? tt("ui.common.saving") : tt("ui.common.save")}
              fullWidth
              loading={saving}
              onPress={handleSave}
            />
          </View>
        ) : null}
      </KeyboardAvoidingView>
      {toast ? (
        <View pointerEvents="none" style={styles.toastOverlay}>
          <Toast message={toast} tone="success" />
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
    flex: {
      flex: 1,
    },
    content: {
      paddingHorizontal: tokens.spacing.screen,
      paddingTop: tokens.spacing.lg,
      paddingBottom: tokens.spacing.xxl,
      gap: tokens.spacing.lg,
    },
    skeletonWrap: {
      gap: tokens.spacing.md,
      alignItems: "center",
    },
    avatarBlock: {
      alignItems: "center",
      gap: tokens.spacing.xs,
    },
    avatarPicker: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "center",
      gap: tokens.spacing.sm,
      paddingHorizontal: tokens.spacing.lg,
    },
    avatarOption: {
      width: 52,
      height: 52,
      borderRadius: 26,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 2,
      borderColor: "transparent",
      backgroundColor: tokens.colors.surfaceMuted,
    },
    avatarOptionEmoji: {
      fontSize: 26,
    },
    footer: {
      paddingHorizontal: tokens.spacing.screen,
      paddingTop: tokens.spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: tokens.colors.divider,
      backgroundColor: tokens.colors.background,
      gap: tokens.spacing.xs,
    },
    inlineToast: {
      textAlign: "center",
    },
    toastOverlay: {
      position: "absolute",
      left: tokens.spacing.screen,
      right: tokens.spacing.screen,
      bottom: 96,
    },
  });
