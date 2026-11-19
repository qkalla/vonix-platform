import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { useLocalSearchParams } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenHeader } from "@/components/ScreenHeader";
import { API_BASE_URL } from "@/config";
import { api, ApiError, getApiAccessToken } from "@/services/api";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";

const ACCENT = "#0066FF";

const DARK = {
  bg: "#000000",
  surface: "#16181D",
  bubbleBot: "#16181D",
  bubbleAgent: "#0F2E1D",
  agentBorder: "#1F5138",
  inputBg: "#1E2229",
  border: "#2A2E36",
  chipBg: "#16181D",
  text: "#FFFFFF",
  subText: "#F3F4F6",
  muted: "#9CA3AF",
  faint: "#6B7280",
  link: "#7DD3FC",
  imgBg: "#2A2E36",
};

const LIGHT = {
  bg: "#FFFFFF",
  surface: "#F3F4F6",
  bubbleBot: "#F3F4F6",
  bubbleAgent: "#DCFCE7",
  agentBorder: "#BBF7D0",
  inputBg: "#FFFFFF",
  border: "#E5E7EB",
  chipBg: "#F3F4F6",
  text: "#111827",
  subText: "#374151",
  muted: "#6B7280",
  faint: "#9CA3AF",
  link: "#0369A1",
  imgBg: "#E5E7EB",
};

type Attachment = {
  fileId: string;
  name: string;
  mime: string;
  size: number;
};

type ChatMessage = {
  id: string;
  author: "user" | "bot" | "agent";
  body: string;
  escalated?: boolean;
  attachments?: Attachment[];
};

type ChatResponse = {
  reply: string;
  escalated: boolean;
  ticketId: string | null;
  messageId?: string;
  userMessageId?: string;
};

type SupportTicketInfo = {
  id: string;
  referenceId?: string | null;
  status: string;
  rating?: { rating: number } | null;
};

const TERMINAL_STATUSES = new Set(["RESOLVED", "EXPIRED", "CLOSED"]);

export default function SupportScreen() {
  const { darkMode } = useAppTheme();
  const pal = darkMode ? DARK : LIGHT;
  const params = useLocalSearchParams<{ orderId?: string }>();
  const orderId = typeof params.orderId === "string" ? params.orderId : undefined;

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      author: "bot",
      body: "Hi! I'm the Vonix assistant. Tell me what happened — ride issue, payment question, or feedback — and I'll help or connect you to a human agent.",
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const ticketIdRef = useRef<string | null>(null);
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [referenceId, setReferenceId] = useState<string | null>(null);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [rated, setRated] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const knownIds = useRef<Set<string>>(new Set(["welcome"]));

  useEffect(() => {
    void getApiAccessToken().then((t) => { setAuthToken(t); });
  }, []);

  // Restore the customer's active support session so reopening the screen
  // continues the exact same thread instead of starting over.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const data = await api.get<{
          ticket: (SupportTicketInfo & { subject?: string }) | null;
          messages?: { id: string; author: string; body: string; attachments?: Attachment[] | null }[];
        }>("/support/chat/active");
        if (!alive || !data.ticket) return;
        const t = data.ticket;
        ticketIdRef.current = t.id;
        setTicketId(t.id);
        if (t.referenceId) setReferenceId(t.referenceId);
        const restored = (data.messages || []).map((m) => ({
          id: m.id,
          author: m.author === "AGENT" ? ("agent" as const) : m.author === "BOT" ? ("bot" as const) : ("user" as const),
          body: m.body,
          ...(Array.isArray(m.attachments) && m.attachments.length ? { attachments: m.attachments } : {}),
        }));
        if (restored.length) {
          setMessages(restored);
          for (const m of restored) knownIds.current.add(m.id);
        }
        if (TERMINAL_STATUSES.has(t.status)) {
          setSessionEnded(true);
          setRated(Boolean(t.rating));
        }
        requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: false }));
      } catch { /* no active session or offline — start fresh */ }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll the thread while a ticket exists so agent replies appear live.
  useEffect(() => {
    if (!ticketId) return;
    let alive = true;
    const timer = setInterval(async () => {
      try {
        const data = await api.get<{
          ticket?: SupportTicketInfo | null;
          messages?: { id: string; author: string; body: string; attachments?: Attachment[] | null }[];
        }>(`/support/chat/${encodeURIComponent(ticketId)}`);
        if (data.ticket) {
          if (data.ticket.referenceId) setReferenceId(data.ticket.referenceId);
          if (TERMINAL_STATUSES.has(data.ticket.status)) {
            setSessionEnded(true);
            setRated(Boolean(data.ticket.rating));
          }
        }
        if (!alive || !data.messages?.length) return;
        const fresh = data.messages.filter((m) => !knownIds.current.has(m.id));
        if (!fresh.length) return;
        for (const m of fresh) knownIds.current.add(m.id);
        setMessages((prev) => [
          ...prev,
          ...fresh.map((m) => ({
            id: m.id,
            author: m.author === "AGENT" ? ("agent" as const) : m.author === "BOT" ? ("bot" as const) : ("user" as const),
            body: m.body,
            ...(Array.isArray(m.attachments) && m.attachments.length ? { attachments: m.attachments } : {}),
          })),
        ]);
        requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
      } catch { /* transient — next tick retries */ }
    }, 6_000);
    return () => { alive = false; clearInterval(timer); };
  }, [ticketId]);

  const fileUrl = (fileId: string) =>
    `${API_BASE_URL}/v1/support/files/${fileId}`;

  const uploadAsset = async (uri: string, name?: string, mimeType?: string) => {
    setUploading(true);
    try {
      const token = await getApiAccessToken();
      setAuthToken(token);
      const form = new FormData();
      form.append("file", {
        uri,
        name: name || "attachment",
        type: mimeType || "application/octet-stream",
      } as unknown as Blob);
      const res = await fetch(`${API_BASE_URL}/v1/support/chat/attachments`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      });
      const data = (await res.json().catch(() => ({}))) as Attachment & {
        error?: { message?: string };
        message?: string;
      };
      if (!res.ok) {
        throw new Error(data?.error?.message || data?.message || `Upload failed (${res.status})`);
      }
      setPendingFiles((prev) => [...prev, data]);
    } catch {
      setMessages((m) => [
        ...m,
        { id: `e-${Date.now()}`, author: "bot", body: "Attachment upload failed. Try a smaller file (JPG, PNG, WebP or Vonix PDF, max 8 MB)." },
      ]);
    } finally {
      setUploading(false);
    }
  };

  const pickFromLibrary = async () => {
    try {
      const ImagePicker = await import("expo-image-picker");
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setMessages((m) => [
          ...m,
          { id: `e-${Date.now()}`, author: "bot", body: "Photo library access is needed to attach images. Enable it in Settings." },
        ]);
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.85,
        allowsMultipleSelection: true,
        selectionLimit: 4,
      });
      if (result.canceled || !result.assets?.length) return;
      for (const asset of result.assets) {
        const type = asset.mimeType || "image/jpeg";
        if (!["image/jpeg", "image/png", "image/webp"].includes(type)) continue;
        await uploadAsset(asset.uri, asset.fileName || `photo-${Date.now()}.jpg`, type);
      }
    } catch {
      setMessages((m) => [
        ...m,
        { id: `e-${Date.now()}`, author: "bot", body: "Photo picker is unavailable. Please update the Vonix app." },
      ]);
    }
  };

  const takePhoto = async () => {
    try {
      const ImagePicker = await import("expo-image-picker");
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setMessages((m) => [
          ...m,
          { id: `e-${Date.now()}`, author: "bot", body: "Camera access is needed to take a photo. Enable it in Settings." },
        ]);
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.85,
      });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      await uploadAsset(asset.uri, asset.fileName || `photo-${Date.now()}.jpg`, asset.mimeType || "image/jpeg");
    } catch {
      setMessages((m) => [
        ...m,
        { id: `e-${Date.now()}`, author: "bot", body: "Camera is unavailable. Please update the Vonix app." },
      ]);
    }
  };

  const pickPdf = async () => {
    let mod: {
      getDocumentAsync?: (opts: { type: string[]; multiple: boolean; copyToCacheDirectory: boolean }) => Promise<{
        canceled: boolean;
        assets?: { uri: string; name?: string; mimeType?: string }[];
      }>;
      default?: { getDocumentAsync?: (opts: { type: string[]; multiple: boolean; copyToCacheDirectory: boolean }) => Promise<{
        canceled: boolean;
        assets?: { uri: string; name?: string; mimeType?: string }[];
      }> };
    };
    try {
      mod = (await import("expo-document-picker")) as unknown as typeof mod;
    } catch {
      mod = {};
    }
    const getDocumentAsync = mod.getDocumentAsync ?? mod.default?.getDocumentAsync;
    if (!getDocumentAsync) {
      setMessages((m) => [
        ...m,
        { id: `e-${Date.now()}`, author: "bot", body: "File attachments need the latest Vonix build. Please update the app to send photos or documents." },
      ]);
      return;
    }
    const result = await getDocumentAsync({
      type: ["application/pdf"],
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (result.canceled || !result.assets?.length) return;
    for (const asset of result.assets.slice(0, 4)) {
      await uploadAsset(asset.uri, asset.name || "document.pdf", asset.mimeType || "application/pdf");
    }
  };

  const pickFiles = () => {
    selectionHaptic();
    Alert.alert("Attach", undefined, [
      { text: "Choose Photo Library", onPress: () => void pickFromLibrary() },
      { text: "Take Photo", onPress: () => void takePhoto() },
      { text: "Choose PDF Receipt from Files", onPress: () => void pickPdf() },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  const rateSession = async (stars: number) => {
    if (!ticketId || ratingBusy || rated) return;
    selectionHaptic();
    setRatingBusy(true);
    try {
      await api.post(`/support/chat/${encodeURIComponent(ticketId)}/rate`, { rating: stars });
      setRated(true);
    } catch {
      setMessages((m) => [
        ...m,
        { id: `e-${Date.now()}`, author: "bot", body: "Couldn't submit your rating — please try again." },
      ]);
    } finally {
      setRatingBusy(false);
    }
  };

  const send = async (raw?: string) => {
    const body = (raw ?? input).trim();
    if ((!body && !pendingFiles.length) || busy) return;
    selectionHaptic();
    setInput("");
    setBusy(true);
    const attachments = pendingFiles;
    setPendingFiles([]);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      author: "user",
      body: body || "📎 Attachment",
      ...(attachments.length ? { attachments } : {}),
    };
    setMessages((m) => [...m, userMsg]);
    try {
      const data = await api.post<ChatResponse>("/support/chat", {
        message: body || "📎 Attachment",
        ...(orderId ? { orderId } : {}),
        ...(ticketIdRef.current ? { ticketId: ticketIdRef.current } : {}),
        ...(attachments.length ? { attachments } : {}),
      });
      if (data.ticketId) {
        ticketIdRef.current = data.ticketId;
        setTicketId(data.ticketId);
      }
      const botMsg: ChatMessage = {
        id: data.messageId || `b-${Date.now()}`,
        author: "bot",
        body: data.reply,
        escalated: data.escalated,
      };
      setMessages((m) => [
        ...m.map((x) => (x.id === userMsg.id && data.userMessageId ? { ...x, id: data.userMessageId } : x)),
        botMsg,
      ]);
      if (data.userMessageId) knownIds.current.add(data.userMessageId);
      if (data.messageId) knownIds.current.add(data.messageId);
    } catch (err) {
      const detail = err instanceof ApiError ? err.message : "Please try again.";
      setMessages((m) => [
        ...m,
        { id: `e-${Date.now()}`, author: "bot", body: `Sorry, I couldn't reach support right now. ${detail}` },
      ]);
    } finally {
      setBusy(false);
      requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
    }
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: pal.bg }]} edges={["top", "bottom"]}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader title={referenceId ? `Vonix Support · ${referenceId}` : "Vonix Support"} buttonMode="back" />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={0}
      >
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.messages}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
        >
          {messages.map((m) => (
            <View
              key={m.id}
              style={[
                styles.bubble,
                m.author === "user" && styles.bubbleUser,
                m.author === "bot" && [styles.bubbleBot, { backgroundColor: pal.bubbleBot }],
                m.author === "agent" && [
                  styles.bubbleAgent,
                  { backgroundColor: pal.bubbleAgent, borderColor: pal.agentBorder },
                ],
              ]}
            >
              <Text style={[styles.bubbleText, { color: m.author === "user" ? "#FFFFFF" : pal.text }]}>{m.body}</Text>
              {(m.attachments || []).map((a) =>
                String(a.mime).startsWith("image/") ? (
                  <Image
                    key={a.fileId}
                    source={{
                      uri: fileUrl(a.fileId),
                      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
                    }}
                    style={[styles.attachmentImage, { backgroundColor: pal.imgBg }]}
                    resizeMode="cover"
                  />
                ) : (
                  <Text key={a.fileId} style={[styles.attachmentFile, { color: pal.link }]} numberOfLines={1}>
                    📎 {a.name}
                  </Text>
                ),
              )}
              {m.escalated ? (
                <Text style={[styles.escalatedTag, { color: pal.link }]}>→ live agent notified</Text>
              ) : null}
            </View>
          ))}
          {busy ? (
            <View style={[styles.bubble, styles.bubbleBot, { backgroundColor: pal.bubbleBot }]}>
              <ActivityIndicator size="small" color={ACCENT} />
            </View>
          ) : null}
          {sessionEnded && !rated ? (
            <View style={[styles.ratingCard, { backgroundColor: pal.surface, borderColor: pal.border }]}>
              <Text style={[styles.ratingTitle, { color: pal.text }]}>How was your support experience?</Text>
              <View style={styles.ratingStars}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <TouchableOpacity
                    key={n}
                    accessibilityRole="button"
                    accessibilityLabel={`Rate ${n} star${n > 1 ? "s" : ""}`}
                    disabled={ratingBusy}
                    onPress={() => void rateSession(n)}
                    hitSlop={6}
                  >
                    <Ionicons name="star" size={30} color={ACCENT} />
                  </TouchableOpacity>
                ))}
              </View>
              {ratingBusy ? <ActivityIndicator size="small" color={ACCENT} /> : null}
            </View>
          ) : null}
          {sessionEnded && rated ? (
            <Text style={[styles.ratingThanks, { color: pal.muted }]}>Thanks for your feedback — this conversation has ended.</Text>
          ) : null}
        </ScrollView>
        {pendingFiles.length ? (
          <View style={[styles.pendingRow, { backgroundColor: pal.bg }]}>
            {pendingFiles.map((a) => (
              <View key={a.fileId} style={[styles.pendingChip, { backgroundColor: pal.chipBg, borderColor: pal.border }]}>
                <Text style={[styles.pendingChipText, { color: pal.subText }]} numberOfLines={1}>📎 {a.name}</Text>
                <TouchableOpacity onPress={() => setPendingFiles((p) => p.filter((x) => x.fileId !== a.fileId))} hitSlop={6}>
                  <Ionicons name="close" size={13} color={pal.muted} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        ) : null}
        {sessionEnded ? (
          <View style={[styles.composer, { backgroundColor: pal.bg, borderTopColor: pal.border }]}>
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.newChatBtn, { backgroundColor: pal.surface, borderColor: pal.border }]}
              onPress={() => {
                selectionHaptic();
                ticketIdRef.current = null;
                setTicketId(null);
                setReferenceId(null);
                setSessionEnded(false);
                setRated(false);
                setMessages([
                  { id: `w-${Date.now()}`, author: "bot", body: "Starting a new conversation — how can I help?" },
                ]);
              }}
            >
              <Ionicons name="chatbubble-ellipses-outline" size={18} color={ACCENT} />
              <Text style={{ color: ACCENT, fontWeight: "600", fontSize: 14 }}>Start a new conversation</Text>
            </TouchableOpacity>
          </View>
        ) : (
        <View style={[styles.composer, { backgroundColor: pal.bg, borderTopColor: pal.border }]}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Attach file"
            style={[styles.attachBtn, { backgroundColor: pal.surface, borderColor: pal.border }]}
            disabled={uploading || busy}
            onPress={() => void pickFiles()}
          >
            {uploading ? (
              <ActivityIndicator size="small" color={ACCENT} />
            ) : (
              <Ionicons name="attach" size={20} color={ACCENT} />
            )}
          </TouchableOpacity>
          <TextInput
            style={[styles.input, { backgroundColor: pal.inputBg, borderColor: pal.border, color: pal.text }]}
            value={input}
            onChangeText={setInput}
            placeholder="Describe your issue…"
            placeholderTextColor={pal.faint}
            multiline
            maxLength={2000}
            editable={!busy}
            onSubmitEditing={() => void send()}
          />
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Send"
            style={[styles.sendBtn, !input.trim() && !pendingFiles.length && styles.sendBtnDisabled]}
            disabled={(!input.trim() && !pendingFiles.length) || busy}
            onPress={() => void send()}
          >
            <Ionicons name="send" size={18} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
        )}
        <Text style={[styles.footer, { color: pal.faint }]}>
          Escalations create a support ticket with your order context attached.
        </Text>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  messages: { padding: 16, gap: 8, flexGrow: 1, justifyContent: "flex-end" },
  bubble: {
    maxWidth: "82%",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
  },
  bubbleUser: {
    alignSelf: "flex-end",
    backgroundColor: ACCENT,
    borderBottomRightRadius: 4,
  },
  bubbleBot: {
    alignSelf: "flex-start",
    backgroundColor: "#1C1C1E",
    borderBottomLeftRadius: 4,
  },
  bubbleAgent: {
    alignSelf: "flex-start",
    backgroundColor: "#0F2E1D",
    borderWidth: 1,
    borderColor: "#1F5138",
    borderBottomLeftRadius: 4,
  },
  bubbleText: { fontSize: 14, lineHeight: 20 },
  escalatedTag: {
    marginTop: 6,
    fontSize: 10,
    color: "#7DD3FC",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  attachmentImage: {
    marginTop: 8,
    width: 200,
    height: 140,
    borderRadius: 10,
    backgroundColor: "#2A2A2A",
  },
  attachmentFile: {
    marginTop: 6,
    fontSize: 12,
    color: "#7DD3FC",
  },
  ratingCard: {
    alignSelf: "center",
    marginVertical: 10,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    gap: 8,
  },
  ratingTitle: { fontSize: 14, fontWeight: "600" },
  ratingStars: { flexDirection: "row", gap: 6 },
  ratingThanks: { alignSelf: "center", fontSize: 12, marginVertical: 8 },
  newChatBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  pendingRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    paddingHorizontal: 14,
    paddingTop: 8,
    backgroundColor: "#0A0A0A",
  },
  pendingChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: "#1C1C1E",
    borderWidth: 1,
    borderColor: "#2A2A2A",
    maxWidth: 180,
  },
  pendingChipText: { fontSize: 11, color: "#CCCCCC" },
  attachBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#2A2A2A",
    backgroundColor: "#111111",
    alignItems: "center",
    justifyContent: "center",
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: "#1C1C1E",
    backgroundColor: "#0A0A0A",
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 120,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#2A2A2A",
    backgroundColor: "#111111",
    color: "#FFFFFF",
    fontSize: 14,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: ACCENT,
    alignItems: "center",
    justifyContent: "center",
  },
  sendBtnDisabled: { opacity: 0.4 },
  footer: {
    paddingHorizontal: 14,
    paddingBottom: 8,
    fontSize: 10,
    color: "#555555",
    textAlign: "center",
  },
});
