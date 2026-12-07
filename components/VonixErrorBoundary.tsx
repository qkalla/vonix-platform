import React, { useCallback, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { AppText, PrimaryButton, SecondaryButton } from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import { persistErrorDiagnostic } from "@/services/errorHandler";

/**
 * Branded runtime error boundary. Keeps a crash from showing a raw red/dead
 * screen: users get a calm message plus two safe exits.
 */
class ErrorGuard extends React.Component<
  { children: React.ReactNode; onReset: () => void; onHome: () => void; labels: { title: string; body: string; retry: string; home: string } },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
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
        labels={this.props.labels}
        onReset={this.props.onReset}
        onHome={this.props.onHome}
      />
    );
  }
}

function getSafeErrorIdentifier(error: Error): string {
  const code = "code" in error ? error.code : undefined;
  if (
    (typeof code === "string" &&
      /^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(code)) ||
    (typeof code === "number" && Number.isSafeInteger(code))
  ) {
    return String(code);
  }
  return /^[A-Za-z][A-Za-z0-9_.-]{0,31}$/.test(error.name)
    ? error.name
    : "Error";
}

function ErrorFallback({
  error,
  labels,
  onReset,
  onHome,
}: {
  error: Error;
  labels: { title: string; body: string; retry: string; home: string };
  onReset: () => void;
  onHome: () => void;
}) {
  const tokens = useTokens();
  const errorIdentifier = getSafeErrorIdentifier(error);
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
        tone="danger"
        numberOfLines={2}
        style={styles.debugError}
      >
        {__DEV__
          ? `${errorIdentifier}: ${error.message}`
          : `Error: ${errorIdentifier}`}
      </AppText>
      <View style={styles.actions}>
        <PrimaryButton label={labels.retry} fullWidth onPress={onReset} />
        <SecondaryButton label={labels.home} fullWidth onPress={onHome} />
      </View>
    </View>
  );
}

export function VonixErrorBoundary({ children }: { children: React.ReactNode }) {
  const router = useRouter();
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
      labels={{
        title: "Something went wrong",
        body: "Vonix hit an unexpected problem on this screen. Try again, or return home to keep going.",
        retry: "Try again",
        home: "Return Home",
      }}
    >
      {children}
    </ErrorGuard>
  );
}

/** Same guard without navigation, for modal-style trees. */
export function VonixErrorBoundaryStatic({
  children,
  onReset,
  title = "Something went wrong",
  body = "Vonix hit an unexpected problem. Try again.",
}: {
  children: React.ReactNode;
  onReset?: () => void;
  title?: string;
  body?: string;
}) {
  const router = useRouter();
  return (
    <ErrorGuard
      onReset={onReset ?? (() => undefined)}
      onHome={() => router.replace("/(tabs)")}
      labels={{ title, body, retry: "Try again", home: "Return Home" }}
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
  debugError: { textAlign: "center", maxWidth: "100%" },
  actions: { alignSelf: "stretch", gap: 10, marginTop: 12 },
});
