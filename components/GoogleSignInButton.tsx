import Constants from "expo-constants";
import * as Google from "expo-auth-session/providers/google";
import * as WebBrowser from "expo-web-browser";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import { useUiText } from "@/components/ui/i18n";
import { selectionHaptic } from "@/services/haptics";
import { postSocialCredential, SocialAuthError } from "@/services/socialAuth";

WebBrowser.maybeCompleteAuthSession();

function googleIosClientId(): string {
  const extra = Constants.expoConfig?.extra as
    | { google?: { iosClientId?: string } }
    | undefined;
  return extra?.google?.iosClientId?.trim() ?? "";
}

/* Google only accepts the reversed OAuth client-id scheme as the redirect
 * target for iOS clients (com.googleusercontent.apps.<reversed>:/oauth2redirect). */
function googleRedirectUri(iosClientId: string): string {
  const reversed = iosClientId.split(".").reverse().join(".");
  return `${reversed}:/oauth2redirect`;
}

export function GoogleSignInRow({
  onSuccess,
  onError,
}: {
  onSuccess: () => void;
  onError: (message: string) => void;
}) {
  const { tt: t } = useUiText();
  const tokens = useTokens();
  const iosClientId = useMemo(() => googleIosClientId(), []);
  const redirectUri = useMemo(
    () => (iosClientId ? googleRedirectUri(iosClientId) : ""),
    [iosClientId],
  );
  const [request, response, promptAsync] = Google.useAuthRequest(
    {
      iosClientId,
      redirectUri,
      scopes: ["openid", "profile", "email"],
    },
    { native: redirectUri },
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (response?.type !== "success") return;
    const idToken = response.params.id_token;
    if (typeof idToken !== "string" || idToken.length < 20) {
      onError(t("auth.socialFailed"));
      return;
    }
    setBusy(true);
    void postSocialCredential("google", idToken)
      .then(() => onSuccess())
      .catch((cause: unknown) => {
        onError(
          cause instanceof SocialAuthError && cause.code === "cancelled"
            ? t("auth.socialCancelled")
            : t("auth.socialFailed"),
        );
      })
      .finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [response]);

  if (!iosClientId) return null;

  return (
    <TapScale
      accessibilityLabel={t("auth.methodGoogle")}
      disabled={busy || !request}
      onPress={() => {
        selectionHaptic();
        void promptAsync();
      }}
      contentStyle={[
        styles.row,
        {
          borderColor: tokens.colors.border,
          backgroundColor: tokens.colors.surface,
        },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: tokens.colors.surfaceMuted }]}>
        <Ionicons name="logo-google" size={20} color={tokens.colors.text} />
      </View>
      <Text style={[styles.label, { color: tokens.colors.text }]}>{t("auth.methodGoogle")}</Text>
      {busy ? (
        <ActivityIndicator size="small" color={tokens.colors.textMuted} />
      ) : (
        <Ionicons name="arrow-forward" size={18} color={tokens.colors.textMuted} />
      )}
    </TapScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 56,
    paddingHorizontal: 20,
    borderRadius: 12,
    borderWidth: 1,
  },
  icon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
  },
  label: {
    flex: 1,
    fontSize: 16,
    fontWeight: "500",
  },
});
