import { AppText as Text, PrimaryButton } from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import {
  trackAnnouncementClick,
  type LiveAnnouncement,
} from "@/services/announcements";
import { selectionHaptic } from "@/services/haptics";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React from "react";
import {
  Image,
  Modal,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";

export function AnnouncementPopupModal({
  announcement,
  onDismiss,
}: {
  announcement: LiveAnnouncement | null;
  onDismiss: () => void;
}) {
  const tokens = useTokens();
  const router = useRouter();

  if (!announcement) return null;

  const handleCta = () => {
    selectionHaptic();
    trackAnnouncementClick(announcement.id);
    onDismiss();
    if (announcement.ctaRoute) {
      router.push(announcement.ctaRoute as never);
    }
  };

  return (
    <Modal
      visible={Boolean(announcement)}
      transparent
      animationType="fade"
      onRequestClose={onDismiss}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: tokens.colors.surface,
              borderColor: tokens.colors.border,
            },
          ]}
        >
          <View style={styles.visualHeader}>
            {announcement.imageUrl ? (
              <Image
                source={{ uri: announcement.imageUrl }}
                resizeMode="cover"
                style={StyleSheet.absoluteFill}
              />
            ) : (
              <LinearGradient
                colors={["#0047CC", "#0066FF"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
            )}
            <LinearGradient
              colors={["rgba(15,23,42,0.08)", "rgba(15,23,42,0.55)"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 0, y: 1 }}
              style={StyleSheet.absoluteFill}
            />

            {!announcement.imageUrl ? (
              <View style={styles.heroIconBadge}>
                <Ionicons name="sparkles" size={28} color="#FFFFFF" />
              </View>
            ) : null}

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Close announcement"
              hitSlop={10}
              onPress={() => {
                selectionHaptic();
                onDismiss();
              }}
              style={styles.closeCircle}
            >
              <Ionicons name="close" size={18} color="#0F172A" />
            </TouchableOpacity>
          </View>

          <View style={styles.body}>
            <Text
              variant="cardTitle"
              weight="bold"
              style={{ color: tokens.colors.text }}
            >
              {announcement.title}
            </Text>
            <Text
              variant="bodyCompact"
              style={{ color: tokens.colors.textMuted, marginTop: 8, lineHeight: 20 }}
            >
              {announcement.body}
            </Text>

            <View style={styles.actions}>
              <PrimaryButton
                label={announcement.ctaLabel ?? "Explore"}
                onPress={handleCta}
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.56)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  card: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 22,
    borderWidth: 1,
    overflow: "hidden",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.25,
    shadowRadius: 24,
    elevation: 12,
  },
  visualHeader: {
    height: 164,
    width: "100%",
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  heroIconBadge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  closeCircle: {
    position: "absolute",
    top: 12,
    right: 12,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.94)",
    alignItems: "center",
    justifyContent: "center",
  },
  body: {
    padding: 20,
  },
  actions: {
    marginTop: 18,
  },
});
