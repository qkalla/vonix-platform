import React, { useCallback, useContext, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { AppText, PrimaryButton, SecondaryButton } from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import { persistErrorDiagnostic } from "@/services/errorHandler";
import { LanguageContext } from "@/services/language";

const ERROR_LABEL_FALLBACK: Record<string, string> = {
  "error.title": "Something went wrong",
  "error.body":
    "Vonix hit an unexpected problem on this screen. Try again, or return home to keep going.",
  "error.retry": "Try again",
  "error.home": "Return home",
};

function useErrorLabels() {
  // This boundary can render above LanguageProvider (per-screen layouts mount
  // it), so read the context directly with an English fallback instead of the
  // throwing useLanguage hook — the crash screen itself must never crash.
  const context = useContext(LanguageContext);
  const t = (key: string): string =>
    context?.t(key as never) ?? ERROR_LABEL_FALLBACK[key] ?? key;
  return {
    title: t("error.title"),
    body: t("error.body"),
    retry: t("error.retry"),
    home: t("error.home"),
  };
}

function shortErrorId(error: Error): string {
  const raw = `${error.name}:${error.message}`;
  let hash = 5381;
  for (let i = 0; i < raw.length; i++) {
    hash = ((hash << 5) + hash + raw.charCodeAt(i)) >>> 0;
  }
  return `ERR-${hash.toString(36).toUpperCase().padStart(6, "0").slice(0, 6)}`;
}

/**
 * Branded runtime error boundary. Keeps a crash from showing a raw red/dead
 * screen: users get a calm message plus two safe exits.
 */
class ErrorGuard extends React.Component<
  { children: React.ReactNode; onReset: () => void; onHome: () => void; labels: { title: string; body: string; retry: string; home: string } },
  { error: Error | null; errorInfo: React.ErrorInfo | null }
> {
  state = {
    error: null as Error | null,
    errorInfo: null as React.ErrorInfo | null,
  };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    this.setState({ errorInfo: info });
    persistErrorDiagnostic(error, false, info.componentStack ?? undefined);
    if (__DEV__) {
      console.error(
        `[VonixErrorBoundary] ${error.message}\nComponent stack:\n${info.componentStack || "(unavailable)"}`,
        error,
      );
    } else {
      console.error("Vonix UI error boundary caught an error.", error);
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <ErrorFallback
        error={this.state.error}
        errorInfo={this.state.errorInfo}
        labels={this.props.labels}
        onReset={this.props.onReset}
        onHome={this.props.onHome}
      />
    );
  }
}

function ErrorFallback({
  error,
  errorInfo,
  labels,
  onReset,
  onHome,
}: {
  error: Error;
  errorInfo: React.ErrorInfo | null;
  labels: { title: string; body: string; retry: string; home: string };
  onReset: () => void;
  onHome: () => void;
}) {
  const tokens = useTokens();
  const errorDetails = String(error?.message || error || "Unknown error");
  const componentStack = errorInfo?.componentStack
    ?.split("\n")
    .filter((line) => line.trim().length > 0)
    .slice(0, 3)
    .join("\n");
  return (
    <View style={[styles.screen, { backgroundColor: tokens.colors.background }]}>
      <View style={[styles.iconWrap, { backgroundColor: tokens.colors.surfaceMuted }]}>
        <Ionicons name="alert-circle-outline" size={30} color={tokens.colors.primary} />
      </View>
      <AppText variant="sectionTitle" weight="semibold" style={styles.title}>
        {labels.title}
      </AppText>
      <AppText variant="bodyCompact" tone="muted" style={styles.body}>
        {labels.body}
      </AppText>
      <AppText
        variant="captionSmall"
        tone="muted"
        selectable
        style={styles.errorId}
      >
        {shortErrorId(error)}
      </AppText>
      {__DEV__ ? (
        <>
          <AppText
            variant="captionSmall"
            tone="danger"
            selectable
            style={styles.debugError}
          >
            {errorDetails}
          </AppText>
          {componentStack ? (
            <AppText
              variant="captionSmall"
              tone="muted"
              selectable
              style={styles.debugStack}
            >
              {componentStack}
            </AppText>
          ) : null}
        </>
      ) : null}
      <View style={styles.actions}>
        <PrimaryButton label={labels.retry} fullWidth onPress={onReset} />
        <SecondaryButton label={labels.home} fullWidth onPress={onHome} />
      </View>
    </View>
  );
}

export function VonixErrorBoundary({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const labels = useErrorLabels();
  const [nonce, setNonce] = useState(0);

  const onReset = useCallback(() => setNonce((value) => value + 1), []);
  const onHome = useCallback(() => {
    setNonce((value) => value + 1);
    router.replace("/(tabs)");
  }, [router]);

  return (
    <ErrorGuard
      key={nonce}
      onReset={onReset}
      onHome={onHome}
      labels={labels}
    >
      {children}
    </ErrorGuard>
  );
}

/** Same guard without navigation, for modal-style trees. */
export function VonixErrorBoundaryStatic({
  children,
  onReset,
  title,
  body,
}: {
  children: React.ReactNode;
  onReset?: () => void;
  title?: string;
  body?: string;
}) {
  const router = useRouter();
  const localized = useErrorLabels();
  return (
    <ErrorGuard
      onReset={onReset ?? (() => undefined)}
      onHome={() => router.replace("/(tabs)")}
      labels={{
        title: title ?? localized.title,
        body: body ?? localized.body,
        retry: localized.retry,
        home: localized.home,
      }}
    >
      {children}
    </ErrorGuard>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: 28,
  },
  iconWrap: {
    width: 64,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 32,
  },
  title: { textAlign: "center" },
  body: { textAlign: "center" },
  errorId: { textAlign: "center" },
  debugError: { textAlign: "center", maxWidth: "100%" },
  debugStack: { textAlign: "left", maxWidth: "100%" },
  actions: { alignSelf: "stretch", gap: 10, marginTop: 12 },
});
