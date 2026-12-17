import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Platform,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText } from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import {
  getTripChat,
  sendTripChatMessage,
  type TripChatMessage,
  type TripChatState,
} from "@/services/tripChat";

const QUICK_REPLIES = [
  "tripChat.quickOnWay",
  "tripChat.quickAtPickup",
  "tripChat.quickRunningLate",
  "tripChat.quickThanks",
] as const;

export default function TripChatScreen() {
  const { orderId: rawOrderId, actor: rawActor } = useLocalSearchParams<{
    orderId?: string | string[];
    actor?: string | string[];
  }>();
  const orderId =
    typeof rawOrderId === "string"
      ? rawOrderId.trim()
      : Array.isArray(rawOrderId) && typeof rawOrderId[0] === "string"
        ? rawOrderId[0].trim()
        : "";
  const actor: "partner" | "customer" =
    typeof rawActor === "string" && (rawActor === "partner" || rawActor === "customer")
      ? rawActor
      : "customer";
  const router = useRouter();
  const { t } = useLanguage();
  const tokens = useTokens();
  const styles = createStyles(tokens);

  const [chat, setChat] = useState<TripChatState | null>(null);
  const [messages, setMessages] = useState<TripChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<FlatList<TripChatMessage>>(null);

  const refresh = useCallback(async () => {
    if (!orderId) return;
    try {
      const state = await getTripChat(orderId, actor);
      setChat(state);
      setMessages(state.messages ?? []);
      setError(null);
    } catch (cause) {
      const status =
        cause && typeof cause === "object" && "status" in cause
          ? Number((cause as { status?: number }).status)
          : NaN;
      const isAuthOrServer =
        (Number.isFinite(status) && (status === 401 || status === 403 || status >= 500)) ||
        !Number.isFinite(status); // network error has no status
      // Surface auth/server/network failures as a retryable banner; never swallow them.
      setError(
        isAuthOrServer
          ? cause instanceof Error
            ? cause.message
            : t("tripChat.loadFailed")
          : t("tripChat.loadFailed"),
      );
    } finally {
      setLoading(false);
    }
  }, [orderId, actor, t]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 5_000);
    return () => clearInterval(timer);
  }, [refresh]);

  const send = useCallback(async (body: string) => {
    const text = body.trim();
    if (!text || !orderId || sending) return;
    setSending(true);
    try {
      const state = await sendTripChatMessage(orderId, text, actor);
      setChat(state);
      setMessages((prev) => {
        const next = state.messages;
        if (next && next.length >= prev.length) return next;
        return [...prev, ...(state.message ? [state.message] : [])];
      });
      setDraft("");
    } catch (cause) {
      const code =
        cause && typeof cause === "object" && "code" in cause
          ? String((cause as { code?: string }).code)
          : "";
      setError(
        code === "TRIP_CLOSED"
          ? t("tripChat.tripFinished")
          : t("tripChat.sendFailed"),
      );
      void refresh();
    } finally {
      setSending(false);
    }
  }, [orderId, actor, sending, refresh, t]);

  const locked = chat?.locked ?? false;
  const peerName = chat?.peer?.name?.trim() || t("tripChat.peerFallback");
  const peerPhone = chat?.peer?.phone?.trim() || null;

  const callPeer = () => {
    if (!peerPhone) return;
    void Linking.openURL(`tel:${peerPhone}`).catch(() => undefined);
  };

  const renderMessage = ({ item }: { item: TripChatMessage }) => (
    <View
      style={[
        styles.bubble,
        item.mine ? styles.bubbleMine : styles.bubbleTheirs,
      ]}
    >
      <AppText
        style={[
          styles.bubbleText,
          item.mine ? styles.bubbleTextMine : styles.bubbleTextTheirs,
        ]}
      >
        {item.body}
      </AppText>
      <AppText style={styles.bubbleTime}>
        {new Date(item.createdAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        })}
      </AppText>
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("common.back")}
          onPress={() => router.back()}
          style={styles.headerButton}
        >
          <Ionicons name="arrow-back" size={22} color={tokens.colors.text} />
        </TouchableOpacity>
        <View style={styles.headerTitleWrap}>
          <AppText style={styles.headerTitle} numberOfLines={1}>
            {t("tripChat.title")}
          </AppText>
          <AppText style={styles.headerSubtitle} numberOfLines={1}>
            {peerName}
            {locked ? ` · ${t("tripChat.closed")}` : ""}
          </AppText>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("tripChat.call")}
          onPress={callPeer}
          disabled={!peerPhone || locked}
          style={[
            styles.headerButton,
            (!peerPhone || locked) && styles.headerButtonDisabled,
          ]}
        >
          <Ionicons
            name="call"
            size={20}
            color={peerPhone ? tokens.colors.monochrome : tokens.colors.muted}
          />
        </TouchableOpacity>
      </View>

      {locked ? (
        <View style={styles.lockedBanner}>
          <Ionicons name="lock-closed" size={16} color={tokens.colors.muted} />
          <AppText style={styles.lockedText}>{t("tripChat.tripFinished")}</AppText>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={tokens.colors.text} />
        </View>
      ) : messages.length === 0 ? (
        // An empty conversation renders a clean empty state + quick replies; it
        // must never surface "Could not load this conversation.".
        <View style={styles.center}>
          <AppText style={styles.emptyText}>{t("tripChat.empty")}</AppText>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <AppText style={styles.errorText}>{error}</AppText>
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          contentContainerStyle={styles.listContent}
          onContentSizeChange={() =>
            listRef.current?.scrollToEnd({ animated: false })
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <AppText style={styles.emptyText}>{t("tripChat.empty")}</AppText>
            </View>
          }
        />
      )}

      {!locked && orderId ? (
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.quickReplies}>
            {QUICK_REPLIES.map((key) => (
              <TouchableOpacity
                key={key}
                accessibilityRole="button"
                onPress={() => void send(t(key))}
                style={styles.quickChip}
                disabled={sending}
              >
                <AppText style={styles.quickChipText}>{t(key)}</AppText>
              </TouchableOpacity>
            ))}
          </View>
          <View style={styles.composer}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={t("tripChat.placeholder")}
              placeholderTextColor={tokens.colors.muted}
              style={styles.input}
              maxLength={2000}
              multiline
            />
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t("tripChat.send")}
              onPress={() => void send(draft)}
              disabled={sending || !draft.trim()}
              style={[
                styles.sendButton,
                (sending || !draft.trim()) && styles.sendButtonDisabled,
              ]}
            >
              {sending ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Ionicons name="send" size={18} color="#fff" />
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      ) : null}
    </SafeAreaView>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: tokens.colors.background },
    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: tokens.spacing.sm,
      paddingVertical: tokens.spacing.xs,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: tokens.colors.border,
    },
    headerButton: {
      width: tokens.sizes.touchTarget,
      height: tokens.sizes.touchTarget,
      alignItems: "center",
      justifyContent: "center",
    },
    headerButtonDisabled: { opacity: 0.4 },
    headerTitleWrap: { flex: 1, alignItems: "center" },
    headerTitle: {
      fontSize: 16,
      fontWeight: "700",
      color: tokens.colors.text,
    },
    headerSubtitle: {
      fontSize: 12,
      color: tokens.colors.muted,
      marginTop: 1,
    },
    lockedBanner: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingVertical: tokens.spacing.sm,
      backgroundColor: tokens.colors.surface,
    },
    lockedText: { fontSize: 13, color: tokens.colors.muted },
    center: { flex: 1, alignItems: "center", justifyContent: "center", padding: tokens.spacing.xl },
    listContent: {
      padding: tokens.spacing.md,
      gap: tokens.spacing.xs,
      flexGrow: 1,
      justifyContent: "flex-end",
    },
    bubble: {
      maxWidth: "78%",
      borderRadius: 16,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    bubbleMine: {
      alignSelf: "flex-end",
      backgroundColor: tokens.colors.blue,
      borderBottomRightRadius: 4,
    },
    bubbleTheirs: {
      alignSelf: "flex-start",
      backgroundColor: tokens.colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      borderBottomLeftRadius: 4,
    },
    bubbleText: { fontSize: 15, lineHeight: 20 },
    bubbleTextMine: { color: "#fff" },
    bubbleTextTheirs: { color: tokens.colors.text },
    bubbleTime: {
      fontSize: 10,
      color: tokens.colors.muted,
      alignSelf: "flex-end",
      marginTop: 2,
      opacity: 0.8,
    },
    emptyText: { fontSize: 14, color: tokens.colors.muted, textAlign: "center" },
    errorText: { fontSize: 14, color: tokens.colors.danger, textAlign: "center" },
    quickReplies: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
      paddingHorizontal: tokens.spacing.md,
      paddingTop: tokens.spacing.sm,
    },
    quickChip: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.blueSoft,
    },
    quickChipText: { fontSize: 12, color: tokens.colors.monochrome, fontWeight: "600" },
    composer: {
      flexDirection: "row",
      alignItems: "flex-end",
      gap: tokens.spacing.sm,
      padding: tokens.spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: tokens.colors.border,
    },
    input: {
      flex: 1,
      minHeight: 40,
      maxHeight: 120,
      borderRadius: 20,
      backgroundColor: tokens.colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      paddingHorizontal: 14,
      paddingVertical: 9,
      fontSize: 15,
      color: tokens.colors.text,
    },
    sendButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: tokens.colors.blue,
      alignItems: "center",
      justifyContent: "center",
    },
    sendButtonDisabled: { opacity: 0.4 },
  });
