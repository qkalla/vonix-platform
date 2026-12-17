import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import {
  dismissAnnouncement,
  getAnnouncementRoute,
  isAnnouncementDismissed,
  dismissSponsorBanner,
  isSponsorBannerDismissed,
  subscribeAnnouncementDismissals,
  trackAnnouncementClick,
  trackAnnouncementImpression,
  type LiveAnnouncement,
} from "@/services/announcements";
import { selectionHaptic } from "@/services/haptics";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";

export function FloatingSponsorPill({
  banner,
  hidden = false,
  bottomOffset = 20,
}: {
  banner: LiveAnnouncement | null;
  hidden?: boolean;
  bottomOffset?: number;
}) {
  const tokens = useTokens();
  const router = useRouter();
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const [dismissalVersion, setDismissalVersion] = useState(0);

  useEffect(
    () => subscribeAnnouncementDismissals(() => setDismissalVersion((v) => v + 1)),
    [],
  );

  useEffect(() => {
    if (!banner?.id) return;
    let active = true;
    void Promise.all([
      isSponsorBannerDismissed(banner.id),
      Promise.resolve(
        isAnnouncementDismissed(banner.id, banner.placement, banner.service),
      ),
    ]).then(([persistedDismissal, sessionDismissal]) => {
      if (!active) return;
      if (persistedDismissal || sessionDismissal) {
        setDismissedId(banner.id);
      } else {
        trackAnnouncementImpression(banner.id);
      }
    });
    return () => {
      active = false;
    };
  }, [banner?.id, banner?.placement, banner?.service, dismissalVersion]);

  if (hidden || !banner || dismissedId === banner.id) {
    return null;
  }

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { bottom: bottomOffset }]}
    >
      <TapScale
        accessibilityRole="button"
        accessibilityLabel={`${banner.title}. ${banner.body}`}
        onPress={() => {
          selectionHaptic();
          trackAnnouncementClick(banner.id);
          router.push(getAnnouncementRoute(banner) as never);
        }}
        contentStyle={[
          styles.pill,
          {
            backgroundColor: tokens.colors.surface,
            borderColor: tokens.colors.border,
          },
        ]}
      >
        <View
          style={[
            styles.iconCircle,
            { backgroundColor: tokens.colors.primarySoft },
          ]}
        >
          <Ionicons name="gift-outline" size={18} color={tokens.colors.textMuted} />
        </View>
        <View style={styles.copy}>
          <Text
            variant="label"
            weight="bold"
            numberOfLines={1}
            style={{ color: tokens.colors.text }}
          >
            {banner.title}
          </Text>
          <Text
            variant="captionSmall"
            numberOfLines={1}
            style={{ color: tokens.colors.textMuted }}
          >
            {banner.body}
          </Text>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          hitSlop={10}
          onPress={() => {
            selectionHaptic();
            setDismissedId(banner.id);
            dismissAnnouncement(banner.id, banner.placement, banner.service);
            void dismissSponsorBanner(banner.id);
          }}
          style={styles.closeBtn}
        >
          <Ionicons name="close" size={16} color={tokens.colors.textMuted} />
        </TouchableOpacity>
      </TapScale>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    left: 20,
    right: 20,
    zIndex: 25,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    borderWidth: 1,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 5,
  },
  iconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: {
    flex: 1,
    minWidth: 0,
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
});
