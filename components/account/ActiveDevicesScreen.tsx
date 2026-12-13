import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText, Dialog, EmptyState, ErrorState, Skeleton, Toast, TopBar } from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import type { DesignTokens } from "@/constants/tokens";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";
import {
  listActiveSessions,
  revokeOtherSessions,
  revokeSession,
  type ActiveSession,
} from "@/services/sessions";

/**
 * Active Devices manager shared by Vonix and Vonix Business. Renders the
 * current device at the top plus every other session with hardware/OS, IP,
 * location and last-active time. Destructive actions use the danger token.
 */
export function ActiveDevicesScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt, language } = useUiText();
  const [sessions, setSessions] = useState<ActiveSession[] | null>(null);
  const [error, setError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(false);
    try {
      const result = await listActiveSessions();
      const current = result.find((s) => s.isCurrent);
      const others = result.filter((s) => !s.isCurrent);
      setSessions(current ? [current, ...others] : others);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const dateFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(
        language === "hy" ? "hy-AM" : language === "ru" ? "ru-RU" : language === "fr" ? "fr-FR" : "en-GB",
        { dateStyle: "medium", timeStyle: "short" },
      ),
    [language],
  );

  const deviceLine = (session: ActiveSession): string =>
    [session.deviceModel, session.deviceName, session.osVersion]
      .filter((part): part is string => Boolean(part && part.trim()))
      .filter((part, index, arr) => arr.indexOf(part) === index)
      .join(" · ") || tt("devices.unknownDevice");

  const handleRevoke = async (session: ActiveSession) => {
    selectionHaptic();
    setBusyId(session.id);
    try {
      await revokeSession(session.id);
      setSessions((prev) => (prev ? prev.filter((s) => s.id !== session.id) : prev));
      setToast(tt("devices.disconnected"));
    } catch {
      setToast(tt("devices.disconnectFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeOthers = async () => {
    setConfirmAll(false);
    selectionHaptic();
    setBusyId("all");
    try {
      await revokeOtherSessions();
      setSessions((prev) => (prev ? prev.filter((s) => s.isCurrent) : prev));
      setToast(tt("devices.othersDisconnected"));
    } catch {
      setToast(tt("devices.disconnectFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const othersExist = (sessions ?? []).some((s) => !s.isCurrent);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: tokens.colors.background }]} edges={["top"]}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title={tt("devices.title")} fallbackRoute="/account" />
      {sessions === null && !error ? (
        <View style={styles.body}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.row}>
              <Skeleton width="60%" height={16} />
              <Skeleton width="40%" height={12} style={{ marginTop: 8 }} />
            </View>
          ))}
        </View>
      ) : error ? (
        <ErrorState
          title={tt("devices.loadFailed")}
          description={tt("devices.loadFailedBody")}
          retryLabel={tt("ui.common.retry")}
          onRetry={() => void load()}
        />
      ) : sessions && sessions.length === 0 ? (
        <EmptyState title={tt("devices.empty")} description={tt("devices.emptyBody")} />
      ) : (
        <ScrollView contentContainerStyle={styles.body}>
          {(sessions ?? []).map((session) => {
            const isCurrent = session.isCurrent;
            return (
              <View key={session.id} style={[styles.row, { borderBottomColor: tokens.colors.divider }]}>
                <View style={styles.rowHeader}>
                  <Ionicons
                    name={session.platform === "android" ? "phone-portrait-outline" : "phone-portrait"}
                    size={20}
                    color={tokens.colors.textMuted}
                  />
                  <View style={styles.rowText}>
                    <AppText style={styles.deviceName} numberOfLines={2}>
                      {deviceLine(session)}
                    </AppText>
                    {isCurrent ? (
                      <AppText style={[styles.currentBadge, { color: tokens.colors.primary }]}>
                        {tt("devices.thisDevice")}
                      </AppText>
                    ) : null}
                  </View>
                  {!isCurrent ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={tt("devices.disconnect")}
                      disabled={busyId !== null}
                      onPress={() => void handleRevoke(session)}
                      style={styles.disconnectBtn}
                    >
                      {busyId === session.id ? (
                        <ActivityIndicator size="small" color={tokens.colors.danger} />
                      ) : (
                        <AppText style={[styles.disconnectText, { color: tokens.colors.danger }]}>
                          {tt("devices.disconnect")}
                        </AppText>
                      )}
                    </Pressable>
                  ) : null}
                </View>
                {session.ipAddress ? (
                  <AppText style={styles.meta}>{tt("devices.ip")}: {session.ipAddress}</AppText>
                ) : null}
                {session.locationLabel ? (
                  <AppText style={styles.meta}>{session.locationLabel}</AppText>
                ) : null}
                <AppText style={styles.meta}>
                  {tt("devices.lastActive")}: {dateFmt.format(new Date(session.lastActiveAt))}
                </AppText>
                {session.appVersion ? (
                  <AppText style={styles.meta}>{tt("devices.appVersion")}: {session.appVersion}</AppText>
                ) : null}
              </View>
            );
          })}
          {othersExist ? (
            <Pressable
              accessibilityRole="button"
              disabled={busyId !== null}
              onPress={() => setConfirmAll(true)}
              style={styles.revokeAll}
            >
              {busyId === "all" ? (
                <ActivityIndicator size="small" color={tokens.colors.danger} />
              ) : (
                <AppText style={[styles.disconnectText, { color: tokens.colors.danger }]}>
                  {tt("devices.disconnectAll")}
                </AppText>
              )}
            </Pressable>
          ) : null}
        </ScrollView>
      )}
      <Dialog
        visible={confirmAll}
        title={tt("devices.disconnectAll")}
        description={tt("devices.disconnectAllConfirm")}
        onClose={() => setConfirmAll(false)}
        primaryAction={{
          label: tt("devices.disconnectAll"),
          tone: "danger",
          onPress: () => void handleRevokeOthers(),
        }}
        secondaryAction={{
          label: tt("ui.common.cancel"),
          onPress: () => setConfirmAll(false),
        }}
      />
      <Toast visible={Boolean(toast)} tone="neutral" message={toast ?? ""} style={styles.toast} />
    </SafeAreaView>
  );
}

function createStyles(tokens: DesignTokens) {
  return StyleSheet.create({
    screen: { flex: 1 },
    body: { padding: 16, gap: 0 },
    row: { paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth },
    rowHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
    rowText: { flex: 1 },
    deviceName: { fontSize: 15, fontWeight: "600", color: tokens.colors.text },
    currentBadge: { fontSize: 12, fontWeight: "600", marginTop: 2 },
    meta: { fontSize: 12, color: tokens.colors.textMuted, marginTop: 4 },
    disconnectBtn: { paddingHorizontal: 12, paddingVertical: 6 },
    disconnectText: { fontSize: 13, fontWeight: "600" },
    revokeAll: { alignItems: "center", paddingVertical: 18 },
    toast: { position: "absolute", bottom: 32, alignSelf: "center" },
  });
}
