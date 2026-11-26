import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTokens } from "@/components/ui/useTokens";
import { AppText } from "@/components/ui/primitives";
import { Toast } from "@/components/ui/overlays";
import { useUiText } from "@/components/ui/i18n";
import { useLockedPress } from "@/components/useLockedPress";
import { useConnectionRecovery } from "@/components/ui/useConnectionRecovery";

export function ConnectionRecoveryBanner() {
  const { isOffline, checksRemaining, registerOnReconnect, retry } =
    useConnectionRecovery();
  const { tt } = useUiText();
  const tokens = useTokens();
  const insets = useSafeAreaInsets();
  const [backOnlineVisible, setBackOnlineVisible] = useState(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const styles = useMemo(
    () => createBannerStyles(tokens, insets),
    [tokens, insets],
  );

  const { run: handleRetry, busy: retryBusy } = useLockedPress(retry, 600);

  useEffect(() => {
    registerOnReconnect(() => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setBackOnlineVisible(true);
      toastTimerRef.current = setTimeout(() => {
        setBackOnlineVisible(false);
        toastTimerRef.current = null;
      }, 2000);
    });
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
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
          <Ionicons
            name="cloud-offline-outline"
            size={20}
            color={tokens.colors.textMuted}
          />
          <AppText variant="captionSmall" weight="medium" style={styles.bannerText}>
            {tt("connectivity.no_connection", "No connection")}
          </AppText>
          {checksRemaining === 0 && (
            <Pressable
              accessibilityLabel={tt("connectivity.retry", "Retry")}
              accessibilityRole="button"
              accessibilityState={{ busy: retryBusy, disabled: retryBusy }}
              disabled={retryBusy}
              onPress={() => void handleRetry()}
              style={styles.retryButton}
            >
              <AppText variant="captionSmall" weight="semibold" style={styles.retryText}>
                {retryBusy
                  ? tt("connectivity.reconnecting", "Reconnecting…")
                  : tt("connectivity.retry", "Retry")}
              </AppText>
            </Pressable>
          )}
        </View>
      )}
      {backOnlineVisible && (
        <View pointerEvents="none" style={styles.toastWrap}>
          <Toast
            message={tt("connectivity.back_online", "Back online")}
            tone="success"
            visible={backOnlineVisible}
          />
        </View>
      )}
    </>
  );
}

function createBannerStyles(
  tokens: ReturnType<typeof useTokens>,
  insets: ReturnType<typeof useSafeAreaInsets>,
) {
  return StyleSheet.create({
    banner: {
      width: "100%",
      paddingTop: insets.top + 8,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: tokens.spacing.md,
      paddingBottom: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.divider,
      backgroundColor: tokens.colors.surface,
    },
    bannerText: {
      flex: 1,
      marginLeft: tokens.spacing.xs,
      marginRight: tokens.spacing.md,
      color: tokens.colors.text,
    },
    retryButton: {
      minHeight: tokens.sizes.touchTarget,
      minWidth: 80,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: tokens.spacing.sm,
      borderRadius: tokens.radii.button,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.divider,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    retryText: {
      color: tokens.colors.text,
    },
    toastWrap: {
      position: "absolute",
      top: insets.top + 8,
      left: tokens.spacing.screen,
      right: tokens.spacing.screen,
      zIndex: 50,
    },
  });
}
