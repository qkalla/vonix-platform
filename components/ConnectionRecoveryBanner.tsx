import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTokens } from "@/components/ui/useTokens";
import { AppText } from "@/components/ui/primitives";
import { Toast } from "@/components/ui/overlays";
import { useLockedPress } from "@/components/useLockedPress";
import { useConnectionRecovery } from "@/components/ui/useConnectionRecovery";
import { useLanguage } from "@/services/language";

export function ConnectionRecoveryBanner() {
  const { isOffline, retrying, checksRemaining, registerOnReconnect, retry } = useConnectionRecovery();
  const { language, t } = useLanguage();
  const tokens = useTokens();
  const insets = useSafeAreaInsets();
  const [backOnlineVisible, setBackOnlineVisible] = useState(false);

  const styles = useMemo(() => createBannerStyles(tokens, insets), [tokens, insets]);

  const { run: handleRetry, busy: retryBusy } = useLockedPress(retry, 600);

  useEffect(() => {
    registerOnReconnect(() => {
      setBackOnlineVisible(true);
      const timer = setTimeout(() => setBackOnlineVisible(false), 2000);
      return () => clearTimeout(timer);
    });
  }, [registerOnReconnect]);

  if (!isOffline && !backOnlineVisible) return null;

  return (
    <>
      {isOffline && (
        <View
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
          style={styles.banner}
        >
          <Ionicons name="wifi-off" size={20} color={tokens.colors.textMuted} />
          <AppText variant="captionSmall" weight="medium" style={styles.bannerText}>
            {t("connectivity.no_connection")}
          </AppText>
          {checksRemaining === 0 && (
            <Pressable
              accessibilityLabel={language === "hy" ? "Կրկին փորձել" : t("connectivity.retry")}
              accessibilityRole="button"
              accessibilityState={{ busy: retryBusy, disabled: retryBusy }}
              disabled={retryBusy}
              onPress={async () => {
                await handleRetry();
              }}
              style={styles.retryButton}
            >
              <AppText variant="captionSmall" weight="semibold" style={styles.retryText}>
                {retryBusy ? t("connectivity.reconnecting") : t("connectivity.retry")}
              </AppText>
            </Pressable>
          )}
        </View>
      )}
      {backOnlineVisible && (
        <Toast message={t("connectivity.back_online")} tone="success" visible={backOnlineVisible} />
      )}
    </>
  );
}

function createBannerStyles(tokens: ReturnType<typeof useTokens>, insets: ReturnType<typeof useSafeAreaInsets>) {
  return StyleSheet.create({
    banner: {
      width: "100%",
      marginTop: insets.top + 8,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.divider,
      backgroundColor: tokens.colors.surface,
    },
    bannerText: {
      flex: 1,
      marginLeft: 8,
      marginRight: 16,
      color: tokens.colors.text,
    },
    retryButton: {
      minHeight: 44,
      minWidth: 80,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 12,
      borderRadius: tokens.radii.button,
      marginLeft: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.divider,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    retryText: {
      fontSize: 13,
      fontWeight: "700",
      color: tokens.colors.text,
    },
  });
}
