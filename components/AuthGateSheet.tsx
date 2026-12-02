import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import {
  AppText,
  BottomSheet,
  PrimaryButton,
  SecondaryButton,
  TextButton,
} from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import {
  dismissAuthGuard,
  getPendingGuardRequest,
  subscribeAuthGuard,
} from "@/services/authGuard";

export function AuthGateSheet() {
  const { tt } = useUiText();
  const router = useRouter();
  const [request, setRequest] = useState(getPendingGuardRequest());

  useEffect(() => subscribeAuthGuard(setRequest), []);

  const close = () => {
    dismissAuthGuard();
    setRequest(null);
  };

  const go = (path: string) => {
    close();
    router.push(path as never);
  };

  const returnTo = request?.returnTo ?? "/(tabs)";
  const suffix = returnTo === "/(tabs)" ? "" : `?returnTo=${encodeURIComponent(returnTo)}`;

  return (
    <BottomSheet
      visible={Boolean(request)}
      title={tt("ui.account.guestTitle")}
      onClose={close}
    >
      <View style={styles.body}>
        {request?.context ? (
          <AppText variant="body" tone="muted">
            {request.context}
          </AppText>
        ) : null}
        <PrimaryButton
          label={tt("auth.methodApple")}
          fullWidth
          onPress={() => go(`/welcome?method=apple${suffix ? `&${suffix.slice(1)}` : ""}`)}
        />
        <SecondaryButton
          label={tt("auth.methodPhone")}
          fullWidth
          onPress={() => go(`/welcome?method=phone${suffix ? `&${suffix.slice(1)}` : ""}`)}
        />
        <SecondaryButton
          label={tt("auth.methodEmail")}
          fullWidth
          onPress={() => go(`/auth/email${suffix}`)}
        />
        <TextButton label={tt("ui.common.cancel")} fullWidth onPress={close} />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: 10, paddingBottom: 8 },
});
