import { AppText as Text, PrimaryButton } from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import {
  dismissAnnouncement,
  getAnnouncementRoute,
  resolveAnnouncementImageUrl,
  trackAnnouncementClick,
  type LiveAnnouncement,
} from "@/services/announcements";
import { selectionHaptic } from "@/services/haptics";
import { IS_BUSINESS_APP } from "@/services/appVariant";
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
import { useSafeAreaInsets } from "react-native-safe-area-context";

export function AnnouncementPopupModal({
  announcement,
  onDismiss,
}: {
  announcement: LiveAnnouncement | null;
  onDismiss: () => void;
}) {
  const tokens = useTokens();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const imageUrl = resolveAnnouncementImageUrl(announcement?.imageUrl);
  if (IS_BUSINESS_APP || !announcement || !imageUrl) return null;

  const dismiss = () => {
    dismissAnnouncement(
      announcement.id,
      announcement.placement ?? "POPUP",
      announcement.service,
    );
    onDismiss();
  };

  const handleCta = () => {
    selectionHaptic();
    trackAnnouncementClick(announcement.id);
    const route = getAnnouncementRoute(announcement);
    dismiss();
    router.push(route as never);
  };

  return (
    <Modal
      visible={Boolean(announcement)}
      transparent
      animationType="fade"
      onRequestClose={dismiss}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.contentWrap,
            {
              paddingTop: Math.max(insets.top, 16),
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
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
              <Image
                source={{ uri: imageUrl }}
                resizeMode="cover"
                style={StyleSheet.absoluteFill}
              />
              <LinearGradient
                colors={["rgba(15,23,42,0.08)", "rgba(15,23,42,0.55)"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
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
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Close announcement"
            hitSlop={10}
            onPress={() => {
              selectionHaptic();
              dismiss();
            }}
            style={styles.closeCircle}
          >
            <Ionicons name="close" size={18} color={tokens.colors.textMuted} />
          </TouchableOpacity>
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
  contentWrap: {
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 22,
    borderWidth: 1,
    overflow: "hidden",
  },
  visualHeader: {
    height: 164,
    width: "100%",
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  closeCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginTop: 16,
    backgroundColor: "#FFFFFF",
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
