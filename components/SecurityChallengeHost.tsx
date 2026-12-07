import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  View,
} from "react-native";
import { WebView } from "react-native-webview";
import { AppText } from "@/components/ui/primitives";
import { SecondaryButton } from "@/components/ui/buttons";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import {
  cancelSecurityChallenge,
  getSecurityChallengeState,
  submitTurnstileToken,
  subscribeSecurityChallenge,
  type SecurityChallengeState,
} from "@/services/securityChallenge";
import type { DesignTokens } from "@/constants/tokens";

const TURNSTILE_ORIGIN = "https://vonixride.live";

function turnstileHtml(siteKey: string): string {
  return `<!doctype html>
<html><head>
<meta name="viewport" content="width=device-width, initial-scale=1" />
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
<style>html,body{margin:0;height:100%;background:transparent;display:flex;align-items:center;justify-content:center}</style>
</head><body>
<div class="cf-turnstile" data-sitekey="${siteKey}" data-theme="auto"
  data-callback="vonixTurnstileDone" data-error-callback="vonixTurnstileError"></div>
<script>
function vonixTurnstileDone(token){ window.ReactNativeWebView.postMessage(JSON.stringify({type:'token',token:token})); }
function vonixTurnstileError(){ window.ReactNativeWebView.postMessage(JSON.stringify({type:'error'})); }
</script>
</body></html>`;
}

/**
 * Full-screen self-unlock gate shown when the API rejects a request with
 * 429 IP_BLOCKED. Renders the Cloudflare Turnstile widget inside a WebView;
 * biometric unlock happens natively in services/securityChallenge.ts and
 * never reaches this component.
 */
export function SecurityChallengeHost() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { t } = useLanguage();
  const [challenge, setChallenge] = useState<SecurityChallengeState | null>(null);
  const [widgetFailed, setWidgetFailed] = useState(false);

  useEffect(() => subscribeSecurityChallenge(setChallenge), []);

  useEffect(() => {
    setWidgetFailed(false);
  }, [challenge?.turnstileSiteKey]);

  if (!challenge?.visible || challenge.mode !== "turnstile") return null;

  return (
    <Modal visible transparent={false} animationType="fade">
      <View style={styles.screen}>
        <View style={styles.card}>
          <AppText variant="screenTitle" style={styles.title}>
            {t("security.challengeTitle")}
          </AppText>
          <AppText variant="body" tone="muted" style={styles.subtitle}>
            {t("security.challengeSubtitle")}
          </AppText>
          {challenge.turnstileSiteKey && !widgetFailed ? (
            <View style={styles.widget}>
              <WebView
                originWhitelist={["https://challenges.cloudflare.com", TURNSTILE_ORIGIN]}
                source={{
                  html: turnstileHtml(challenge.turnstileSiteKey),
                  baseUrl: TURNSTILE_ORIGIN,
                }}
                style={styles.webview}
                javaScriptEnabled
                domStorageEnabled
                onMessage={(event) => {
                  try {
                    const data = JSON.parse(event.nativeEvent.data) as {
                      type?: string;
                      token?: string;
                    };
                    if (data.type === "token" && data.token) {
                      void submitTurnstileToken(data.token);
                    } else if (data.type === "error") {
                      setWidgetFailed(true);
                    }
                  } catch {
                    // ignore malformed bridge messages
                  }
                }}
                onError={() => setWidgetFailed(true)}
              />
            </View>
          ) : (
            <View style={styles.fallback}>
              <ActivityIndicator size="large" color={tokens.colors.primary} />
              <AppText variant="bodyCompact" tone="muted">
                {t("security.verifying")}
              </AppText>
            </View>
          )}
          <SecondaryButton
            label={t("security.cancel")}
            onPress={cancelSecurityChallenge}
          />
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: tokens.colors.background,
      alignItems: "center",
      justifyContent: "center",
      padding: tokens.spacing.lg,
    },
    card: {
      width: "100%",
      maxWidth: 420,
      alignItems: "center",
      gap: tokens.spacing.md,
    },
    title: { textAlign: "center" },
    subtitle: { textAlign: "center" },
    widget: {
      height: 76,
      width: "100%",
      borderRadius: 12,
      overflow: "hidden",
      backgroundColor: "transparent",
    },
    webview: { flex: 1, backgroundColor: "transparent" },
    fallback: {
      height: 76,
      width: "100%",
      alignItems: "center",
      justifyContent: "center",
      gap: tokens.spacing.sm,
    },
  });
