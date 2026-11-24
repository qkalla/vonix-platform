import {
  AppText as Text,
  Dialog,
  PrimaryButton,
} from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { api } from "@/services/api";
import { useAppTheme } from "@/services/theme";
import { Theme, type ThemePalette } from "@/constants/Theme";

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
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
  const background = colors.background;
  const card = colors.surface;
  const foreground = colors.text;
  const muted = colors.muted;

  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [reviewer, setReviewer] = useState<Reviewer | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [dialogMessage, setDialogMessage] = useState<{ title: string; description: string } | null>(null);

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
    } catch {
      setError("Could not load the verification queue.");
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
      } catch {
        setDialogMessage({
          title: "Approval failed",
          description: "The application could not be approved. Try again.",
        });
      } finally {
        setBusyId(null);
      }
    },
    [busyId, reviewerId, setDialogMessage],
  );

  const reject = useCallback(
    async (entry: QueueEntry) => {
      if (!entry.accountId || busyId) return;
      const reason = rejectReason.trim();
      if (reason.length < 3) {
        setDialogMessage({
          title: "Reason required",
          description: "Describe why this application is rejected.",
        });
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
      } catch {
        setDialogMessage({
          title: "Rejection failed",
          description: "The application could not be rejected. Try again.",
        });
      } finally {
        setBusyId(null);
      }
    },
    [busyId, rejectReason, reviewerId, setDialogMessage],
  );

  if (loading) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: background }]}>
        <ActivityIndicator color={colors.blue} size="large" />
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
            tintColor={colors.blue}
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
              <Ionicons name="map" size={20} color={colors.blue} />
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
              <Ionicons name="refresh" size={20} color={colors.blue} />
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
            <Ionicons name="checkmark-done-circle" size={40} color={colors.blue} />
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
                    color={Theme.brand.white}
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
                      { color: foreground, borderColor: colors.border },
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
                    style={[styles.approveButton, { backgroundColor: Theme.brand.blue }]}
                  >
                    {busyId === entry.applicationId ? (
                      <ActivityIndicator color={Theme.brand.white} size="small" />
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
      <Dialog
        visible={dialogMessage !== null}
        title={dialogMessage?.title ?? ""}
        description={dialogMessage?.description}
        onClose={() => setDialogMessage(null)}
      >
        <PrimaryButton label="Okay" onPress={() => setDialogMessage(null)} />
      </Dialog>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemePalette) => StyleSheet.create({
  safeArea: { flex: 1 },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: Theme.spacing.md,
  },
  loadingText: { fontSize: Theme.typography.bodySmall.fontSize },
  content: {
    padding: Theme.spacing.screen,
    paddingBottom: Theme.spacing.xxl,
    gap: Theme.spacing.md,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  headerActions: { flexDirection: "row", gap: Theme.spacing.xs },
  iconButton: {
    width: Theme.touchTarget,
    height: Theme.touchTarget,
    borderRadius: Theme.radii.button,
    alignItems: "center",
    justifyContent: "center",
  },
  eyebrow: {
    color: Theme.brand.blue,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
    letterSpacing: 1,
  },
  title: {
    fontSize: Theme.typography.heading.fontSize,
    lineHeight: Theme.typography.heading.lineHeight,
    fontWeight: "700",
    marginTop: Theme.spacing.xs,
  },
  card: {
    borderRadius: Theme.radii.card,
    padding: Theme.spacing.md,
    gap: Theme.spacing.sm,
  },
  cardHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xs,
    backgroundColor: Theme.brand.blue,
    borderRadius: Theme.radii.pill,
    paddingHorizontal: Theme.spacing.sm,
    paddingVertical: Theme.spacing.xs,
  },
  badgeText: {
    color: Theme.brand.white,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  statusPill: {
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "500",
  },
  entryName: {
    fontSize: Theme.typography.title.fontSize,
    fontWeight: "600",
  },
  muted: { fontSize: Theme.typography.bodySmall.fontSize },
  docRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Theme.spacing.xs,
    marginTop: Theme.spacing.xs,
  },
  docChip: {
    minHeight: Theme.touchTarget,
    justifyContent: "center",
    borderRadius: Theme.radii.small,
    paddingHorizontal: Theme.spacing.sm,
    paddingVertical: Theme.spacing.xs,
  },
  docChipText: {
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "500",
  },
  actionRow: {
    flexDirection: "row",
    gap: Theme.spacing.sm,
    marginTop: Theme.spacing.sm,
  },
  approveButton: {
    flex: 1,
    minHeight: 52,
    borderRadius: Theme.radii.button,
    paddingVertical: Theme.spacing.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  rejectOutline: {
    flex: 1,
    minHeight: 52,
    borderRadius: Theme.radii.button,
    borderWidth: 1,
    paddingVertical: Theme.spacing.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  rejectBox: { gap: Theme.spacing.xs, marginTop: Theme.spacing.xs },
  rejectButton: {
    flex: 1,
    minHeight: 52,
    borderRadius: Theme.radii.button,
    paddingVertical: Theme.spacing.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  neutralButton: {
    flex: 1,
    minHeight: 52,
    borderRadius: Theme.radii.button,
    paddingVertical: Theme.spacing.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: {
    color: Theme.brand.white,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
  },
  input: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: Theme.radii.input,
    paddingHorizontal: Theme.spacing.md,
    paddingVertical: Theme.spacing.sm,
    fontSize: Theme.typography.bodySmall.fontSize,
  },
  errorBanner: {
    backgroundColor: colors.dangerSoft,
    borderRadius: Theme.radii.input,
    padding: Theme.spacing.md,
  },
  errorText: {
    color: colors.danger,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
  },
  emptyTitle: {
    fontSize: Theme.typography.title.fontSize,
    fontWeight: "600",
    marginTop: Theme.spacing.xs,
  },
});
