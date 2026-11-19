import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { api, ApiError } from "@/services/api";
import { useAppTheme } from "@/services/theme";
import { Theme } from "@/constants/Theme";

type QueueDocument = {
  type: string;
  status: string;
  submittedAt: string;
};

type QueueEntry = {
  kind: "driver" | "merchant";
  applicationId: string;
  accountId: string | null;
  name: string;
  contact: string | null;
  detail: string | null;
  verificationStatus: string;
  isVerified: boolean;
  submittedAt: string;
  documents: QueueDocument[];
};

type Reviewer = { id: string; accountId: string | null };

const documentLabel = (type: string) =>
  type.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

export default function AdminVerificationScreen() {
  const { darkMode } = useAppTheme();
  const background = darkMode ? "#0A0A0A" : Theme.colors.background;
  const card = darkMode ? "#141414" : Theme.colors.surface;
  const foreground = darkMode ? "#FFFFFF" : Theme.colors.text;
  const muted = darkMode ? "#999999" : Theme.colors.muted;

  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [reviewer, setReviewer] = useState<Reviewer | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const reviewerId = useCallback(
    () => reviewer?.accountId ?? reviewer?.id ?? "",
    [reviewer],
  );

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [queueData, meData] = await Promise.all([
        api.get<{ queue: QueueEntry[] }>("/admin/verification/queue"),
        api.get<{ user: Reviewer }>("/auth/me"),
      ]);
      setQueue(queueData.queue);
      setReviewer(meData.user);
      setError(null);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Could not load the verification queue.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  const approve = useCallback(
    async (entry: QueueEntry) => {
      if (!entry.accountId || busyId) return;
      setBusyId(entry.applicationId);
      try {
        await api.post("/admin/verification/manual-approve", {
          accountId: entry.accountId,
          verifiedByWorkerId: reviewerId(),
        });
        setQueue((current) =>
          current.filter((item) => item.applicationId !== entry.applicationId),
        );
      } catch (cause) {
        Alert.alert(
          "Approval failed",
          cause instanceof ApiError ? cause.message : "Try again.",
        );
      } finally {
        setBusyId(null);
      }
    },
    [busyId, reviewerId],
  );

  const reject = useCallback(
    async (entry: QueueEntry) => {
      if (!entry.accountId || busyId) return;
      const reason = rejectReason.trim();
      if (reason.length < 3) {
        Alert.alert("Reason required", "Describe why this application is rejected.");
        return;
      }
      setBusyId(entry.applicationId);
      try {
        await api.post("/admin/verification/reject", {
          accountId: entry.accountId,
          verifiedByWorkerId: reviewerId(),
          reason,
        });
        setQueue((current) =>
          current.filter((item) => item.applicationId !== entry.applicationId),
        );
        setRejectingId(null);
        setRejectReason("");
      } catch (cause) {
        Alert.alert(
          "Rejection failed",
          cause instanceof ApiError ? cause.message : "Try again.",
        );
      } finally {
        setBusyId(null);
      }
    },
    [busyId, rejectReason, reviewerId],
  );

  if (loading) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: background }]}>
        <ActivityIndicator color="#0066FF" size="large" />
        <Text style={[styles.loadingText, { color: muted }]}>Loading review queue…</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: background }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor="#0066FF"
            onRefresh={() => {
              setRefreshing(true);
              void load(true);
            }}
          />
        }
      >
        <View style={styles.header}>
          <View>
            <Text style={[styles.title, { color: foreground }]}>Partner verification</Text>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Open dispatch center"
              onPress={() => router.push("/admin-dispatch")}
              style={[styles.iconButton, { backgroundColor: card }]}
            >
              <Ionicons name="map" size={20} color="#0066FF" />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Refresh queue"
              onPress={() => {
                setRefreshing(true);
                void load(true);
              }}
              style={[styles.iconButton, { backgroundColor: card }]}
            >
              <Ionicons name="refresh" size={20} color="#0066FF" />
            </TouchableOpacity>
          </View>
        </View>

        {error ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {queue.length === 0 && !error ? (
          <View style={[styles.card, { backgroundColor: card }]}>
            <Ionicons name="checkmark-done-circle" size={40} color="#0066FF" />
            <Text style={[styles.emptyTitle, { color: foreground }]}>Queue is clear</Text>
            <Text style={[styles.muted, { color: muted }]}>
              In-office verification requests from drivers and merchants will appear here.
            </Text>
          </View>
        ) : (
          queue.map((entry) => (
            <View key={entry.applicationId} style={[styles.card, { backgroundColor: card }]}>
              <View style={styles.cardHeader}>
                <View style={styles.badge}>
                  <Ionicons
                    name={entry.kind === "driver" ? "car" : "storefront"}
                    size={13}
                    color="#FFFFFF"
                  />
                  <Text style={styles.badgeText}>
                    {entry.kind === "driver" ? "DRIVER" : "MERCHANT"}
                  </Text>
                </View>
                <Text style={[styles.statusPill, { color: muted }]}>
                  {entry.verificationStatus.replaceAll("_", " ")}
                </Text>
              </View>
              <Text style={[styles.entryName, { color: foreground }]}>{entry.name}</Text>
              <Text style={[styles.muted, { color: muted }]}>
                {entry.accountId ?? entry.applicationId}
                {entry.detail ? ` · ${entry.detail}` : ""}
              </Text>
              {entry.contact ? (
                <Text style={[styles.muted, { color: muted }]}>{entry.contact}</Text>
              ) : null}
              <View style={styles.docRow}>
                {entry.documents.length === 0 ? (
                  <Text style={[styles.muted, { color: muted }]}>No documents uploaded yet.</Text>
                ) : (
                  entry.documents.map((doc) => (
                    <View
                      key={`${doc.type}-${doc.submittedAt}`}
                      style={[
                        styles.docChip,
                        {
                          backgroundColor:
                            doc.status === "APPROVED" ? "rgba(74,222,128,0.12)" : "#1C1C1E",
                        },
                      ]}
                    >
                      <Text style={[styles.docChipText, { color: muted }]}>
                        {documentLabel(doc.type)} · {doc.status.toLowerCase()}
                      </Text>
                    </View>
                  ))
                )}
              </View>
              {rejectingId === entry.applicationId ? (
                <View style={styles.rejectBox}>
                  <TextInput
                    accessibilityLabel="Rejection reason"
                    placeholder="Reason for rejection (min 3 characters)"
                    placeholderTextColor={muted}
                    value={rejectReason}
                    onChangeText={setRejectReason}
                    style={[
                      styles.input,
                      { color: foreground, borderColor: Theme.colors.border },
                    ]}
                  />
                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      accessibilityRole="button"
                      disabled={busyId === entry.applicationId}
                      onPress={() => reject(entry)}
                      style={[styles.rejectButton, { backgroundColor: "#7F1D1D" }]}
                    >
                      <Text style={styles.actionText}>Confirm reject</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      accessibilityRole="button"
                      onPress={() => {
                        setRejectingId(null);
                        setRejectReason("");
                      }}
                      style={[styles.neutralButton, { backgroundColor: "#1C1C1E" }]}
                    >
                      <Text style={[styles.actionText, { color: muted }]}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={busyId === entry.applicationId}
                    onPress={() => approve(entry)}
                    style={[styles.approveButton, { backgroundColor: "#0066FF" }]}
                  >
                    {busyId === entry.applicationId ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                      <Text style={styles.actionText}>Approve & verify</Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={busyId === entry.applicationId}
                    onPress={() => setRejectingId(entry.applicationId)}
                    style={[styles.rejectOutline, { borderColor: "#7F1D1D" }]}
                  >
                    <Text style={[styles.actionText, { color: "#F87171" }]}>Reject</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  loadingText: { fontSize: 14 },
  content: { padding: 20, paddingBottom: 48, gap: 14 },
  header: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" },
  headerActions: { flexDirection: "row", gap: 8 },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  eyebrow: { color: "#0066FF", fontSize: 12, fontWeight: "700", letterSpacing: 1.4 },
  title: { fontSize: 26, fontWeight: "800", marginTop: 4 },
  card: { borderRadius: 12, padding: 16, gap: 8 },
  cardHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#0066FF",
    borderRadius: 9999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: { color: "#FFFFFF", fontSize: 11, fontWeight: "800", letterSpacing: 0.6 },
  statusPill: { fontSize: 12, fontWeight: "600" },
  entryName: { fontSize: 17, fontWeight: "700" },
  muted: { fontSize: 13 },
  docRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  docChip: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  docChipText: { fontSize: 11, fontWeight: "600" },
  actionRow: { flexDirection: "row", gap: 10, marginTop: 8 },
  approveButton: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  rejectOutline: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  rejectBox: { gap: 8, marginTop: 8 },
  rejectButton: { flex: 1, borderRadius: 12, paddingVertical: 12, alignItems: "center" },
  neutralButton: { flex: 1, borderRadius: 12, paddingVertical: 12, alignItems: "center" },
  actionText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
  },
  errorBanner: {
    backgroundColor: "rgba(185,28,28,0.15)",
    borderRadius: 12,
    padding: 12,
  },
  errorText: { color: "#F87171", fontSize: 13, fontWeight: "600" },
  emptyTitle: { fontSize: 17, fontWeight: "700", marginTop: 8 },
});
