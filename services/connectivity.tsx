import { AppText as Text } from "@/components/ui";
import { AppState, StyleSheet, TouchableOpacity, View } from "react-native";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getApiBaseUrl } from "@/config";
import { useLanguage } from "@/services/language";
import { Theme } from "@/constants/Theme";
import { useAppTheme } from "@/services/theme";

export type ConnectionState = "checking" | "online" | "offline";

const CONNECTION_CHECK_INTERVAL_MS = 20_000;
const OFFLINE_RETRY_INTERVAL_MS = 3_000;
const CONNECTION_CHECK_TIMEOUT_MS = 8_000;
// Require consecutive failure signals before declaring offline so a single
// cold-start, timeout or flaky request never shows a false "Offline mode".
const OFFLINE_FAILURE_THRESHOLD = 2;

let connectionState: ConnectionState = "checking";
let consecutiveFailures = 0;
let activeCheck: Promise<ConnectionState> | null = null;
const listeners = new Set<(state: ConnectionState) => void>();

function updateConnectionState(next: ConnectionState): void {
  if (connectionState === next) return;
  connectionState = next;
  listeners.forEach((listener) => listener(next));
}

export function getConnectionState(): ConnectionState {
  return connectionState;
}

export function subscribeToConnectionState(
  listener: (state: ConnectionState) => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function markServerAvailable(): void {
  consecutiveFailures = 0;
  updateConnectionState("online");
}

export function markServerUnavailable(): void {
  consecutiveFailures += 1;
  if (consecutiveFailures >= OFFLINE_FAILURE_THRESHOLD) {
    updateConnectionState("offline");
  }
}

export class ServerUnavailableError extends Error {
  readonly code = "OFFLINE";

  constructor() {
    super("This action requires a connection to Vonix. Reconnect and try again.");
    this.name = "ServerUnavailableError";
  }
}

export function assertServerAvailable(): void {
  if (connectionState === "offline") throw new ServerUnavailableError();
}

export function checkServerConnection(): Promise<ConnectionState> {
  if (activeCheck) return activeCheck;
  activeCheck = (async () => {
    let apiBaseUrl: string;
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      CONNECTION_CHECK_TIMEOUT_MS,
    );
    try {
      apiBaseUrl = getApiBaseUrl("Connection check");
    } catch {
      markServerUnavailable();
      clearTimeout(timeout);
      return connectionState;
    }
    try {
      // /health/live is a pure liveness probe — /health also reports 503 when
      // optional dependencies (DB/Redis) are briefly degraded, which must not
      // be treated as the server being unreachable.
      const response = await fetch(`${apiBaseUrl}/health/live`, {
        method: "GET",
        signal: controller.signal,
      });
      if (response.ok) {
        markServerAvailable();
      } else {
        markServerUnavailable();
      }
    } catch {
      markServerUnavailable();
    } finally {
      clearTimeout(timeout);
    }
    return connectionState;
  })().finally(() => {
    activeCheck = null;
  });
  return activeCheck;
}

type ConnectivityContextValue = {
  state: ConnectionState;
  retry: () => Promise<void>;
};

const ConnectivityContext = createContext<ConnectivityContextValue | null>(null);

export function ConnectivityProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(getConnectionState);
  const [appIsActive, setAppIsActive] = useState(
    AppState.currentState === "active",
  );
  const retry = useCallback(async () => {
    await checkServerConnection();
  }, []);

  useEffect(() => subscribeToConnectionState(setState), []);

  useEffect(() => {
    const appStateSubscription = AppState.addEventListener("change", (next) => {
      const active = next === "active";
      setAppIsActive(active);
      if (active) void checkServerConnection();
    });
    return () => {
      appStateSubscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!appIsActive) return;
    void checkServerConnection();
    const interval = setInterval(() => {
      void checkServerConnection();
    }, state === "online"
      ? CONNECTION_CHECK_INTERVAL_MS
      : OFFLINE_RETRY_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [appIsActive, state]);

  const value = useMemo(() => ({ state, retry }), [retry, state]);
  return (
    <ConnectivityContext.Provider value={value}>
      {children}
    </ConnectivityContext.Provider>
  );
}

export function useConnectivity(): ConnectivityContextValue {
  const context = useContext(ConnectivityContext);
  if (!context) {
    throw new Error("useConnectivity must be used inside ConnectivityProvider.");
  }
  return context;
}

export function ConnectivityBanner() {
  const { state, retry } = useConnectivity();
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [retrying, setRetrying] = useState(false);
  if (state !== "offline") return null;
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;

  const message = retrying
    ? t("connectivity.reconnecting")
    : t("connectivity.offline");

  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      pointerEvents="box-none"
      style={[styles.bannerPosition, { marginTop: insets.top + 8 }]}
    >
      <View
        style={[
          styles.banner,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <View style={[styles.statusDot, { backgroundColor: colors.blue }]} />
        <Text
          numberOfLines={2}
          style={[styles.bannerText, { color: colors.text }]}
        >
          {message}
        </Text>
        <TouchableOpacity
          accessibilityLabel={
            language === "hy"
              ? "Կրկին փորձել"
              : language === "ru"
                ? "Повторить"
                : language === "fr"
                  ? "Réessayer"
                  : "Retry connection"
          }
          accessibilityRole="button"
          disabled={retrying}
          onPress={async () => {
            setRetrying(true);
            try {
              await retry();
            } finally {
              setRetrying(false);
            }
          }}
        >
          <Text style={[styles.retryText, { color: colors.blue }]}>
            {retrying
              ? language === "hy"
                ? "Կապ…"
                : language === "ru"
                  ? "Связь…"
                  : language === "fr"
                    ? "Connexion…"
                    : "Connecting…"
              : language === "hy"
              ? "Կրկին փորձել"
              : language === "ru"
                ? "Повторить"
                : language === "fr"
                  ? "Réessayer"
                  : "Try reconnecting"}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bannerPosition: {
    marginHorizontal: 16,
    marginBottom: 8,
  },
  banner: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 14,
    backgroundColor: "#0B0B0F",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  bannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 16,
  },
  retryText: {
    fontSize: 12,
    fontWeight: "700",
    paddingVertical: 6,
  },
});
