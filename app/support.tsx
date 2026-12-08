import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  AppText,
  BottomSheet,
  IconButton,
  RatingStars,
  SecondaryButton,
  TopBar,
} from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import { useLockedPress } from "@/components/useLockedPress";
import { API_BASE_URL } from "@/config";
import type { DesignTokens } from "@/constants/tokens";
import { api, ApiError, getApiAccessToken } from "@/services/api";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";
import { loadImagePicker } from "@/services/optionalImagePicker";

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
  rating?: { rating: number; feedback?: string | null } | null;
  assignedStaffName?: string | null;
  assignedStaffCode?: string | null;
  closedByStaffName?: string | null;
  closedAt?: string | null;
};

type HistoryTicket = {
  id: string;
  referenceId?: string | null;
  subject?: string;
  status: string;
  createdAt?: string;
  _count?: { chatMessages?: number };
};

const TERMINAL_STATUSES = new Set(["RESOLVED", "EXPIRED", "CLOSED"]);

export default function SupportScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const params = useLocalSearchParams<{ orderId?: string }>();
  const orderId = typeof params.orderId === "string" ? params.orderId : undefined;

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      author: "bot",
      body: "Hi. I am the Vonix assistant. Tell me what happened and I will help or connect you to an agent.",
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
  const [ratingValue, setRatingValue] = useState(0);
  const [ratingNote, setRatingNote] = useState("");
  const [ratingBusy, setRatingBusy] = useState(false);
  const [agentName, setAgentName] = useState<string | null>(null);
  const [agentCode, setAgentCode] = useState<string | null>(null);
  const [closedByName, setClosedByName] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyTickets, setHistoryTickets] = useState<HistoryTicket[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [attachmentPickerOpen, setAttachmentPickerOpen] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [guestGate, setGuestGate] = useState(false);
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestFirstMessage, setGuestFirstMessage] = useState("");
  const [guestBusy, setGuestBusy] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const knownIds = useRef<Set<string>>(new Set(["welcome"]));

  useEffect(() => {
    void getApiAccessToken()
      .then((t) => {
        setAuthToken(t);
        if (!t) setGuestGate(true);
      })
      .catch(() => {
        setAuthToken(null);
        setGuestGate(true);
      });
  }, []);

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
        if (t.assignedStaffName) {
          setAgentName(t.assignedStaffName);
          setAgentCode(t.assignedStaffCode ?? null);
        }
        if (t.closedByStaffName) setClosedByName(t.closedByStaffName);
        const restored = (data.messages || []).map((m) => ({
          id: m.id,
          author:
            m.author === "AGENT"
              ? ("agent" as const)
              : m.author === "BOT"
                ? ("bot" as const)
                : ("user" as const),
          body: m.body,
          ...(Array.isArray(m.attachments) && m.attachments.length
            ? { attachments: m.attachments }
            : {}),
        }));
        if (restored.length) {
          setMessages(restored);
          for (const m of restored) knownIds.current.add(m.id);
        }
        if (TERMINAL_STATUSES.has(t.status)) {
          setSessionEnded(true);
          setRated(Boolean(t.rating));
        }
        requestAnimationFrame(() =>
          scrollRef.current?.scrollToEnd({ animated: false }),
        );
      } catch {
        // no active session or offline
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!ticketId) return undefined;
    let alive = true;
    const timer = setInterval(async () => {
      try {
        type PollResponse = {
          ticket?: (SupportTicketInfo & { subject?: string }) | null;
          messages?: { id: string; author: string; body: string; attachments?: Attachment[] | null }[];
        };
        const data: PollResponse = guestToken
          ? ((await api.get(
              `/support/guest/ticket?guestToken=${encodeURIComponent(guestToken)}`,
            )) as PollResponse)
          : await api.get<PollResponse>(
              `/support/chat/${encodeURIComponent(ticketId)}`,
            );
        if (data.ticket) {
          if (data.ticket.referenceId) setReferenceId(data.ticket.referenceId);
          if (data.ticket.assignedStaffName) {
            setAgentName(data.ticket.assignedStaffName);
            setAgentCode(data.ticket.assignedStaffCode ?? null);
          }
          if (data.ticket.closedByStaffName) setClosedByName(data.ticket.closedByStaffName);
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
            author:
              m.author === "AGENT"
                ? ("agent" as const)
                : m.author === "BOT"
                  ? ("bot" as const)
                  : ("user" as const),
            body: m.body,
            ...(Array.isArray(m.attachments) && m.attachments.length
              ? { attachments: m.attachments }
              : {}),
          })),
        ]);
        requestAnimationFrame(() =>
          scrollRef.current?.scrollToEnd({ animated: true }),
        );
      } catch {
        // transient
      }
    }, 6_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [ticketId, guestToken]);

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
        throw new Error(data?.error?.message || data?.message || "Upload failed");
      }
      setPendingFiles((prev) => [...prev, data]);
    } catch {
      setMessages((m) => [
        ...m,
        {
          id: `e-${Date.now()}`,
          author: "bot",
          body: "Attachment upload failed. Try a smaller JPG, PNG, WebP, or PDF file (max 8 MB).",
        },
      ]);
    } finally {
      setUploading(false);
    }
  };

  const pickFromLibrary = async () => {
    try {
      const ImagePicker = await loadImagePicker();
      if (!ImagePicker) {
        setMessages((m) => [
          ...m,
          { id: `e-${Date.now()}`, author: "bot", body: "Photo uploads are unavailable in this app build." },
        ]);
        return;
      }
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        const body = perm.canAskAgain
          ? "Photo library access is needed to attach images."
          : "Photo library access is disabled. Enable it in Settings to attach images.";
        setMessages((m) => [
          ...m,
          {
            id: `e-${Date.now()}`,
            author: "bot",
            body,
          },
        ]);
        if (!perm.canAskAgain) {
          Alert.alert("Photo access is off", body, [
            { text: "Not now", style: "cancel" },
            {
              text: "Open Settings",
              onPress: () => {
                void Linking.openSettings().catch((cause: unknown) => {
                  console.warn("Could not open photo permissions in Settings.", cause);
                });
              },
            },
          ]);
        }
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
        { id: `e-${Date.now()}`, author: "bot", body: "Photo picker is unavailable." },
      ]);
    }
  };

  const takePhoto = async () => {
    try {
      const ImagePicker = await loadImagePicker();
      if (!ImagePicker) {
        setMessages((m) => [
          ...m,
          { id: `e-${Date.now()}`, author: "bot", body: "Camera capture is unavailable in this app build." },
        ]);
        return;
      }
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        const body = perm.canAskAgain
          ? "Camera access is needed to take a photo."
          : "Camera access is disabled. Enable it in Settings to take a photo.";
        setMessages((m) => [
          ...m,
          { id: `e-${Date.now()}`, author: "bot", body },
        ]);
        if (!perm.canAskAgain) {
          Alert.alert("Camera access is off", body, [
            { text: "Not now", style: "cancel" },
            {
              text: "Open Settings",
              onPress: () => {
                void Linking.openSettings().catch((cause: unknown) => {
                  console.warn("Could not open camera permissions in Settings.", cause);
                });
              },
            },
          ]);
        }
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.85,
      });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      await uploadAsset(
        asset.uri,
        asset.fileName || `photo-${Date.now()}.jpg`,
        asset.mimeType || "image/jpeg",
      );
    } catch {
      setMessages((m) => [
        ...m,
        { id: `e-${Date.now()}`, author: "bot", body: "Camera is unavailable." },
      ]);
    }
  };

  const pickPdf = async () => {
    let mod: {
      getDocumentAsync?: (opts: {
        type: string[];
        multiple: boolean;
        copyToCacheDirectory: boolean;
      }) => Promise<{
        canceled: boolean;
        assets?: { uri: string; name?: string; mimeType?: string }[];
      }>;
      default?: {
        getDocumentAsync?: (opts: {
          type: string[];
          multiple: boolean;
          copyToCacheDirectory: boolean;
        }) => Promise<{
          canceled: boolean;
          assets?: { uri: string; name?: string; mimeType?: string }[];
        }>;
      };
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
        {
          id: `e-${Date.now()}`,
          author: "bot",
          body: "Document attachments are unavailable in this build.",
        },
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
      await uploadAsset(
        asset.uri,
        asset.name || "document.pdf",
        asset.mimeType || "application/pdf",
      );
    }
  };

  const openHistory = async () => {
    selectionHaptic();
    setHistoryOpen(true);
    setHistoryLoading(true);
    try {
      const data = await api.get<{ tickets?: HistoryTicket[] }>(
        "/support/chat/tickets",
      );
      setHistoryTickets(data.tickets ?? []);
    } catch {
      setHistoryTickets([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const viewTicket = async (ticket: HistoryTicket) => {
    selectionHaptic();
    setHistoryOpen(false);
    try {
      const data = await api.get<{
        ticket?: SupportTicketInfo | null;
        messages?: {
          id: string;
          author: string;
          body: string;
          attachments?: Attachment[] | null;
        }[];
      }>(`/support/chat/${encodeURIComponent(ticket.id)}`);
      const t = data.ticket;
      if (!t) return;
      ticketIdRef.current = t.id;
      setTicketId(t.id);
      setReferenceId(t.referenceId ?? null);
      setAgentName(t.assignedStaffName ?? null);
      setAgentCode(t.assignedStaffCode ?? null);
      setClosedByName(t.closedByStaffName ?? null);
      const restored = (data.messages || []).map((m) => ({
        id: m.id,
        author:
          m.author === "AGENT"
            ? ("agent" as const)
            : m.author === "BOT"
              ? ("bot" as const)
              : ("user" as const),
        body: m.body,
        ...(Array.isArray(m.attachments) && m.attachments.length
          ? { attachments: m.attachments }
          : {}),
      }));
      setMessages(
        restored.length
          ? restored
          : [
              {
                id: `e-${Date.now()}`,
                author: "bot",
                body: "This conversation has no messages.",
              },
            ],
      );
      knownIds.current = new Set(restored.map((m) => m.id));
      setSessionEnded(TERMINAL_STATUSES.has(t.status));
      setRated(Boolean(t.rating));
      setRatingNote("");
      setRatingValue(0);
      requestAnimationFrame(() =>
        scrollRef.current?.scrollToEnd({ animated: false }),
      );
    } catch {
      setMessages((m) => [
        ...m,
        {
          id: `e-${Date.now()}`,
          author: "bot",
          body: "Could not load that conversation.",
        },
      ]);
    }
  };

  const startNewTicket = () => {
    selectionHaptic();
    ticketIdRef.current = null;
    setTicketId(null);
    setReferenceId(null);
    setAgentName(null);
    setAgentCode(null);
    setClosedByName(null);
    setSessionEnded(false);
    setRated(false);
    setRatingNote("");
    setRatingValue(0);
    setMessages([
      {
        id: `w-${Date.now()}`,
        author: "bot",
        body: "Starting a new conversation. How can I help?",
      },
    ]);
    knownIds.current = new Set();
  };

  const submitRating = async () => {
    if (!ticketId || ratingBusy || rated || ratingValue < 1) return;
    selectionHaptic();
    setRatingBusy(true);
    try {
      await api.post(`/support/chat/${encodeURIComponent(ticketId)}/rate`, {
        rating: ratingValue,
        ...(ratingNote.trim() ? { feedback: ratingNote.trim().slice(0, 500) } : {}),
      });
      setRated(true);
    } catch {
      setMessages((m) => [
        ...m,
        {
          id: `e-${Date.now()}`,
          author: "bot",
          body: "Could not submit your rating. Please try again.",
        },
      ]);
    } finally {
      setRatingBusy(false);
    }
  };

  const submitGuestIntake = async () => {
    const name = guestName.trim();
    const email = guestEmail.trim();
    const phone = guestPhone.trim();
    if (name.length < 2) {
      setMessages((m) => [...m, { id: `e-${Date.now()}`, author: "bot", body: "Please enter your full name." }]);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setMessages((m) => [...m, { id: `e-${Date.now()}`, author: "bot", body: "Please enter a valid email address." }]);
      return;
    }
    if (!/^\+?[0-9][0-9\s\-()]{6,17}$/.test(phone)) {
      setMessages((m) => [...m, { id: `e-${Date.now()}`, author: "bot", body: "Please enter a valid phone number." }]);
      return;
    }
    setGuestBusy(true);
    try {
      const data = await api.post<{
        ticketId: string;
        guestToken: string;
        referenceId: string;
        reply: string;
      }>("/support/guest/intake", {
        name,
        email,
        phone,
        ...(guestFirstMessage.trim() ? { message: guestFirstMessage.trim() } : {}),
      });
      setGuestToken(data.guestToken);
      setGuestGate(false);
      ticketIdRef.current = data.ticketId;
      setTicketId(data.ticketId);
      setReferenceId(data.referenceId);
      const firstUserMsg = guestFirstMessage.trim();
      setMessages([
        ...(firstUserMsg
          ? [{ id: `u-${Date.now()}`, author: "user" as const, body: firstUserMsg }]
          : []),
        { id: `b-${Date.now()}`, author: "bot" as const, body: data.reply },
      ]);
      knownIds.current = new Set();
    } catch (err) {
      const detail = err instanceof ApiError ? err.message : "Please try again.";
      setMessages((m) => [
        ...m,
        { id: `e-${Date.now()}`, author: "bot", body: `Could not start support chat. ${detail}` },
      ]);
    } finally {
      setGuestBusy(false);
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
      body: body || "Attachment",
      ...(attachments.length ? { attachments } : {}),
    };
    setMessages((m) => [...m, userMsg]);
    try {
      if (guestToken) {
        const data = await api.post<{ reply: string }>("/support/guest/message", {
          guestToken,
          message: body || "Attachment",
        });
        setMessages((m) => [
          ...m,
          { id: `b-${Date.now()}`, author: "bot", body: data.reply },
        ]);
        return;
      }
      const data = await api.post<ChatResponse>("/support/chat", {
        message: body || "Attachment",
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
        ...m.map((x) =>
          x.id === userMsg.id && data.userMessageId
            ? { ...x, id: data.userMessageId }
            : x,
        ),
        botMsg,
      ]);
      if (data.userMessageId) knownIds.current.add(data.userMessageId);
      if (data.messageId) knownIds.current.add(data.messageId);
    } catch (err) {
      const detail = err instanceof ApiError ? err.message : "Please try again.";
      setMessages((m) => [
        ...m,
        {
          id: `e-${Date.now()}`,
          author: "bot",
          body: `Could not reach support right now. ${detail}`,
        },
      ]);
    } finally {
      setBusy(false);
      requestAnimationFrame(() =>
        scrollRef.current?.scrollToEnd({ animated: true }),
      );
    }
  };

  const { run: runSend } = useLockedPress(() => send(), 250);

  if (guestGate && !guestToken) {
    return (
      <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
        <StatusBar style={darkMode ? "light" : "dark"} />
        <TopBar title="Support" fallbackRoute="/(tabs)/account" />
        <ScrollView contentContainerStyle={styles.messages}>
          <View style={styles.guestCard}>
            <Ionicons name="chatbubbles-outline" size={28} color={tokens.colors.primary} />
            <AppText variant="sectionTitle" style={{ color: tokens.colors.text, textAlign: "center" }}>
              Chat with Vonix support
            </AppText>
            <AppText variant="body" style={{ color: tokens.colors.textMuted, textAlign: "center" }}>
              You are browsing as a guest. Leave your contact details so our
              team can reach you — no account needed.
            </AppText>
            <TextInput
              style={styles.guestInput}
              placeholder="Full name *"
              placeholderTextColor={tokens.colors.textMuted}
              autoCapitalize="words"
              value={guestName}
              onChangeText={setGuestName}
            />
            <TextInput
              style={styles.guestInput}
              placeholder="Email *"
              placeholderTextColor={tokens.colors.textMuted}
              autoCapitalize="none"
              keyboardType="email-address"
              value={guestEmail}
              onChangeText={setGuestEmail}
            />
            <TextInput
              style={styles.guestInput}
              placeholder="Phone number *"
              placeholderTextColor={tokens.colors.textMuted}
              keyboardType="phone-pad"
              value={guestPhone}
              onChangeText={setGuestPhone}
            />
            <TextInput
              style={[styles.guestInput, styles.guestInputMultiline]}
              placeholder="How can we help? (optional)"
              placeholderTextColor={tokens.colors.textMuted}
              multiline
              value={guestFirstMessage}
              onChangeText={setGuestFirstMessage}
            />
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.guestSubmit, guestBusy && { opacity: 0.6 }]}
              disabled={guestBusy}
              onPress={() => void submitGuestIntake()}
            >
              {guestBusy ? (
                <ActivityIndicator size="small" color={tokens.colors.onPrimary} />
              ) : (
                <AppText variant="body" weight="bold" style={{ color: tokens.colors.onPrimary }}>
                  Start chat
                </AppText>
              )}
            </TouchableOpacity>
            {messages.length > 1 ? (
              <View style={{ width: "100%", marginTop: 8 }}>
                {messages.slice(1).map((m) => (
                  <AppText
                    key={m.id}
                    variant="caption"
                    style={{ color: tokens.colors.textMuted, textAlign: "center", marginTop: 4 }}
                  >
                    {m.body}
                  </AppText>
                ))}
              </View>
            ) : null}
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar
        title={referenceId ? `Support · ${referenceId}` : "Support"}
        fallbackRoute="/(tabs)/account"
        right={
          guestToken ? undefined : (
          <IconButton
            accessibilityLabel="Support history"
            icon="time-outline"
            tone="ghost"
            iconSize={22}
            iconColor={tokens.colors.text}
            onPress={() => void openHistory()}
          />
          )
        }
      />
      {agentName ? (
        <View style={styles.agentBadge}>
          <Ionicons name="person-circle-outline" size={14} color={tokens.colors.primary} />
          <AppText variant="captionSmall" style={{ color: tokens.colors.textMuted }}>
            {`Agent ${agentName}${agentCode ? ` · ID: ${agentCode}` : ""}`}
          </AppText>
        </View>
      ) : null}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.messages}
          onContentSizeChange={() =>
            scrollRef.current?.scrollToEnd({ animated: false })
          }
        >
          {messages.map((m) => (
            <View
              key={m.id}
              style={[
                styles.bubble,
                m.author === "user"
                  ? styles.bubbleUser
                  : m.author === "agent"
                    ? styles.bubbleAgent
                    : styles.bubbleBot,
              ]}
            >
              <AppText
                variant="bodyCompact"
                tone={m.author === "user" ? "onPrimary" : "default"}
              >
                {m.body}
              </AppText>
              {(m.attachments || []).map((a) =>
                String(a.mime).startsWith("image/") ? (
                  <Image
                    key={a.fileId}
                    source={{
                      uri: fileUrl(a.fileId),
                      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
                    }}
                    style={styles.attachmentImage}
                    resizeMode="cover"
                  />
                ) : (
                  <View key={a.fileId} style={styles.attachmentFileRow}>
                    <Ionicons
                      name="document-attach-outline"
                      size={15}
                      color={tokens.darkMode ? tokens.colors.primaryLight : tokens.colors.primary}
                    />
                    <AppText variant="caption" tone="primary" numberOfLines={1}>
                      {a.name}
                    </AppText>
                  </View>
                ),
              )}
              {m.escalated ? (
                <AppText variant="captionSmall" tone="primary" style={styles.escalatedTag}>
                  Live agent notified
                </AppText>
              ) : null}
            </View>
          ))}
          {busy ? (
            <View style={[styles.bubble, styles.bubbleBot]}>
              <ActivityIndicator size="small" color={tokens.colors.primary} />
            </View>
          ) : null}
          {sessionEnded && !rated ? (
            <View style={styles.ratingBlock}>
              <AppText variant="label" weight="semibold">
                Rate your support experience
              </AppText>
              <RatingStars
                rating={ratingValue}
                accessibilityLabel="Support rating"
                onChange={setRatingValue}
              />
              <TextInput
                style={styles.ratingNoteInput}
                value={ratingNote}
                onChangeText={setRatingNote}
                placeholder="Optional note for the team (visible to admins only)"
                placeholderTextColor={tokens.colors.textMuted}
                multiline
                maxLength={500}
              />
              {ratingBusy ? (
                <ActivityIndicator size="small" color={tokens.colors.primary} />
              ) : (
                <SecondaryButton
                  label="Submit rating"
                  fullWidth
                  disabled={ratingValue < 1}
                  onPress={() => void submitRating()}
                />
              )}
            </View>
          ) : null}
          {sessionEnded && rated ? (
            <AppText variant="caption" tone="muted" style={styles.ratingThanks}>
              {closedByName
                ? `Chat ended by ${closedByName}. Thanks for your feedback.`
                : "Thanks for your feedback. This conversation has ended."}
            </AppText>
          ) : null}
        </ScrollView>

        {pendingFiles.length ? (
          <View style={styles.pendingRow}>
            {pendingFiles.map((a) => (
              <View key={a.fileId} style={styles.pendingChip}>
                <Ionicons
                  name="document-attach-outline"
                  size={14}
                  color={tokens.colors.textMuted}
                />
                <AppText variant="captionSmall" numberOfLines={1} style={{ maxWidth: 110 }}>
                  {a.name}
                </AppText>
                <IconButton
                  accessibilityLabel={`Remove ${a.name}`}
                  icon="close"
                  tone="ghost"
                  size={44}
                  iconSize={14}
                  onPress={() =>
                    setPendingFiles((p) => p.filter((x) => x.fileId !== a.fileId))
                  }
                />
              </View>
            ))}
          </View>
        ) : null}

        {sessionEnded ? (
          <View style={styles.composer}>
            <SecondaryButton
              label="Start a new conversation"
              fullWidth
              onPress={startNewTicket}
            />
          </View>
        ) : (
          <View style={styles.composer}>
            {guestToken ? null : (
            <IconButton
              accessibilityLabel="Attach file"
              icon="attach"
              tone="muted"
              disabled={uploading || busy}
              onPress={() => {
                selectionHaptic();
                setAttachmentPickerOpen(true);
              }}
            />
            )}
            <TextInput
              style={styles.input}
              value={input}
              onChangeText={setInput}
              placeholder="Describe your issue"
              placeholderTextColor={tokens.colors.textMuted}
              multiline
              maxLength={2000}
              editable={!busy}
              onSubmitEditing={() => void runSend()}
            />
            <IconButton
              accessibilityLabel="Send"
              icon="send"
              tone="primary"
              disabled={(!input.trim() && !pendingFiles.length) || busy}
              onPress={() => void runSend()}
            />
          </View>
        )}

        <AppText variant="captionSmall" tone="muted" style={styles.footer}>
          Escalations create a support ticket with your order context.
        </AppText>
      </KeyboardAvoidingView>

      <BottomSheet
        visible={attachmentPickerOpen}
        title="Attach a file"
        onClose={() => setAttachmentPickerOpen(false)}
      >
        <View style={styles.sheetActions}>
          <SecondaryButton
            label="Choose from photo library"
            fullWidth
            onPress={() => {
              setAttachmentPickerOpen(false);
              void pickFromLibrary();
            }}
          />
          <SecondaryButton
            label="Take a photo"
            fullWidth
            onPress={() => {
              setAttachmentPickerOpen(false);
              void takePhoto();
            }}
          />
          <SecondaryButton
            label="Choose PDF from files"
            fullWidth
            onPress={() => {
              setAttachmentPickerOpen(false);
              void pickPdf();
            }}
          />
        </View>
      </BottomSheet>

      <BottomSheet
        visible={historyOpen}
        title="Support history"
        onClose={() => setHistoryOpen(false)}
      >
        {historyLoading ? (
          <ActivityIndicator size="small" color={tokens.colors.primary} />
        ) : historyTickets.length === 0 ? (
          <AppText variant="bodyCompact" tone="muted">
            No past conversations yet.
          </AppText>
        ) : (
          <ScrollView style={{ maxHeight: 420 }}>
            {historyTickets.map((t) => (
              <TouchableOpacity
                key={t.id}
                accessibilityRole="button"
                onPress={() => void viewTicket(t)}
                style={styles.historyRow}
              >
                <View style={{ flex: 1 }}>
                  <AppText variant="label" weight="semibold" numberOfLines={1}>
                    {t.referenceId ?? t.subject ?? "Conversation"}
                  </AppText>
                  <AppText variant="captionSmall" tone="muted" numberOfLines={1}>
                    {t.subject ?? ""}
                    {t.createdAt
                      ? ` · ${new Date(t.createdAt).toLocaleDateString()}`
                      : ""}
                  </AppText>
                </View>
                <AppText
                  variant="captionSmall"
                  style={{
                    color:
                      t.status === "CLOSED" || t.status === "RESOLVED"
                        ? tokens.colors.textMuted
                        : tokens.colors.primary,
                  }}
                >
                  {t.status}
                </AppText>
                <Ionicons
                  name="chevron-forward"
                  size={16}
                  color={tokens.colors.textMuted}
                />
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}
      </BottomSheet>
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: tokens.colors.background },
    flex: { flex: 1 },
    messages: {
      padding: tokens.spacing.md,
      gap: tokens.spacing.sm,
      flexGrow: 1,
      justifyContent: "flex-end",
    },
    bubble: {
      maxWidth: "82%",
      paddingHorizontal: tokens.spacing.md,
      paddingVertical: tokens.spacing.sm,
      borderRadius: tokens.radii.card,
    },
    bubbleUser: {
      alignSelf: "flex-end",
      backgroundColor: tokens.colors.primary,
      borderBottomRightRadius: tokens.spacing.xxs,
    },
    bubbleBot: {
      alignSelf: "flex-start",
      backgroundColor: tokens.colors.surfaceMuted,
      borderBottomLeftRadius: tokens.spacing.xxs,
    },
    bubbleAgent: {
      alignSelf: "flex-start",
      backgroundColor: tokens.colors.primarySoft,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      borderBottomLeftRadius: tokens.spacing.xxs,
    },
    escalatedTag: {
      marginTop: tokens.spacing.xs,
    },
    attachmentImage: {
      marginTop: tokens.spacing.xs,
      width: 200,
      height: 140,
      borderRadius: tokens.radii.photo,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    attachmentFileRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
      marginTop: tokens.spacing.xs,
    },
    ratingBlock: {
      alignSelf: "center",
      marginVertical: tokens.spacing.md,
      paddingHorizontal: tokens.spacing.lg,
      paddingVertical: tokens.spacing.md,
      borderRadius: tokens.radii.card,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
      alignItems: "center",
      gap: tokens.spacing.sm,
    },
    ratingThanks: {
      alignSelf: "center",
      marginVertical: tokens.spacing.xs,
    },
    ratingNoteInput: {
      alignSelf: "stretch",
      minHeight: 56,
      borderRadius: tokens.radii.card,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surfaceMuted,
      color: tokens.colors.text,
      paddingHorizontal: tokens.spacing.md,
      paddingVertical: tokens.spacing.sm,
      fontSize: 14,
    },
    agentBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xxs,
      paddingHorizontal: tokens.spacing.lg,
      paddingVertical: tokens.spacing.xs,
    },
    historyRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.sm,
      paddingVertical: tokens.spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: tokens.colors.divider,
    },
    pendingRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: tokens.spacing.xs,
      paddingHorizontal: tokens.spacing.md,
      paddingTop: tokens.spacing.xs,
    },
    pendingChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xxs,
      paddingLeft: tokens.spacing.sm,
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.surfaceMuted,
      borderWidth: 1,
      borderColor: tokens.colors.border,
    },
    composer: {
      flexDirection: "row",
      alignItems: "flex-end",
      gap: tokens.spacing.xs,
      paddingHorizontal: tokens.spacing.md,
      paddingVertical: tokens.spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: tokens.colors.divider,
      backgroundColor: tokens.colors.background,
    },
    input: {
      flex: 1,
      minHeight: tokens.sizes.touchTarget,
      maxHeight: 120,
      paddingHorizontal: tokens.spacing.md,
      paddingVertical: tokens.spacing.sm,
      borderRadius: tokens.radii.input,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
      color: tokens.colors.text,
      fontFamily: tokens.fonts.regular,
      fontSize: tokens.typography.bodyCompact.fontSize,
    },
    footer: {
      paddingHorizontal: tokens.spacing.md,
      paddingBottom: tokens.spacing.xs,
      textAlign: "center",
    },
    sheetActions: {
      gap: tokens.spacing.sm,
      paddingBottom: tokens.spacing.md,
    },
    guestCard: {
      alignSelf: "center",
      width: "100%",
      maxWidth: 420,
      gap: tokens.spacing.sm,
      padding: tokens.spacing.lg,
      borderRadius: tokens.radii.card,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
      marginTop: tokens.spacing.xl,
    },
    guestInput: {
      borderWidth: 1,
      borderColor: tokens.colors.border,
      borderRadius: tokens.radii.input,
      paddingHorizontal: tokens.spacing.md,
      paddingVertical: tokens.spacing.sm + 2,
      color: tokens.colors.text,
      fontFamily: tokens.fonts.regular,
      fontSize: tokens.typography.bodyCompact.fontSize,
      backgroundColor: tokens.colors.background,
    },
    guestInputMultiline: { minHeight: 72, textAlignVertical: "top" },
    guestSubmit: {
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: tokens.spacing.sm + 4,
      borderRadius: tokens.radii.input,
      backgroundColor: tokens.colors.primary,
      marginTop: tokens.spacing.xs,
    },
  });
