import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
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
import { selectionHaptic } from "@/services/haptics";
import { isValidE164Phone, normalizePhoneInput } from "@/services/phoneNumber";
import { useAppTheme } from "@/services/theme";

export default function EditProfileScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const insets = useSafeAreaInsets();
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();
  const goBack = useSafeBack({ fallback: "/(tabs)/account" });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [avatarUri, setAvatarUri] = useState<string | undefined>(undefined);
  const [publicId, setPublicId] = useState<string | undefined>(undefined);
  const [rating, setRating] = useState<number | undefined>(undefined);
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [phoneError, setPhoneError] = useState<string | undefined>(undefined);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void loadPassengerProfile()
      .then((profile) => {
        if (!active || !profile) return;
        setName(profile.name);
        setPhone(profile.phone);
        setAvatarUri(profile.avatarUri);
        setPublicId(profile.publicId);
        setRating(profile.rating);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const pickPhoto = useCallback(async () => {
    try {
      const mod = await import("expo-image-picker");
      const perm = await mod.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setToast("Photo library permission is needed to pick a profile photo.");
        return;
      }
      const result = await mod.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });
      if (!result.canceled && result.assets?.[0]?.uri) {
        setAvatarUri(result.assets[0].uri);
      }
    } catch {
      setToast("Photo picker is unavailable on this build.");
    }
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
      await savePassengerProfile({
        name: cleanName,
        phone: cleanPhone ? normalizePhoneInput(cleanPhone) : "",
        avatarUri,
        publicId,
        rating,
      });
      selectionHaptic();
      setToast(tt("ui.profile.saved"));
      setTimeout(() => goBack(), 350);
    } finally {
      setSaving(false);
    }
  }, [avatarUri, goBack, name, phone, publicId, rating, tt]);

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
                  size={80}
                />
                <View style={styles.avatarActions}>
                  <TextButton
                    size="sm"
                    label={tt("ui.profile.changePhoto")}
                    onPress={pickPhoto}
                  />
                  {avatarUri ? (
                    <TextButton
                      size="sm"
                      label={tt("ui.profile.removePhoto")}
                      onPress={() => setAvatarUri(undefined)}
                    />
                  ) : null}
                </View>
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
    avatarActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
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
