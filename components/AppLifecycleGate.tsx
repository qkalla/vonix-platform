import React, { useEffect, useState } from "react";
import { Linking, Modal, StyleSheet, View } from "react-native";
import { AppText, PrimaryButton } from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { Theme } from "@/constants/Theme";
import {
  ensureRemoteConfig,
  getAppStoreUrl,
  getAppLifecycle,
  isForceUpdateRequired,
  onAppConfigChange,
} from "@/services/promotions";

/**
 * Full-screen gate shown when the dashboard sets forceUpdate with a
 * minAppVersion above the installed build. Blocks all interaction until the
 * user updates via the store listing configured in remote config.
 */
export function AppLifecycleGate() {
  const { tt } = useUiText();
  const [required, setRequired] = useState(isForceUpdateRequired);

  useEffect(() => {
    void ensureRemoteConfig();
    const update = () => setRequired(isForceUpdateRequired());
    update();
    return onAppConfigChange(update);
  }, []);

  if (!required) return null;

  const storeUrl = getAppStoreUrl();
  const lifecycle = getAppLifecycle();

  return (
    <Modal visible transparent={false} animationType="fade">
      <View style={styles.root}>
        <AppText variant="screenTitle">{tt("ui.update.title")}</AppText>
        <AppText variant="body" tone="muted" style={styles.message}>
          {tt("ui.update.message")}
        </AppText>
        {lifecycle.latestAppVersion ? (
          <AppText variant="caption" tone="subtle">
            {`v${lifecycle.latestAppVersion}`}
          </AppText>
        ) : null}
        {storeUrl ? (
          <PrimaryButton
            label={tt("ui.update.button")}
            fullWidth
            onPress={() => {
              void Linking.openURL(storeUrl).catch(() => undefined);
            }}
          />
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    padding: 32,
    backgroundColor: Theme.colors.background,
  },
  message: { textAlign: "center" },
});
