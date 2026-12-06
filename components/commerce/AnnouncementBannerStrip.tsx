import { AppText as Text } from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import {
  trackAnnouncementClick,
  trackAnnouncementImpression,
  type LiveAnnouncement,
} from "@/services/announcements";
import { selectionHaptic } from "@/services/haptics";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React, { useEffect, useRef } from "react";
import { Image, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";

/**
 * Horizontal swipeable banner carousel for header placements
 * (HOME_HEADER / FOOD_HEADER / MARKET_HEADER). Fires a real impression when
 * the strip mounts and a click + last-campaign attribution on tap.
 */
export function AnnouncementBannerStrip({
  announcements,
}: {
  announcements: LiveAnnouncement[];
}) {
  const tokens = useTokens();
  const router = useRouter();
  const tracked = useRef<Set<string>>(new Set());

  useEffect(() => {
    for (const item of announcements) {
      if (!tracked.current.has(item.id)) {
        tracked.current.add(item.id);
        trackAnnouncementImpression(item.id);
      }
    }
  }, [announcements]);

  if (announcements.length === 0) return null;

  const open = (item: LiveAnnouncement) => {
    selectionHaptic();
    trackAnnouncementClick(item.id);
    if (item.ctaRoute) {
      router.push(item.ctaRoute as never);
    } else if (item.merchant?.slug) {
      router.push(`/store/${item.merchant.slug}` as never);
    }
  };

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
    >
      {announcements.map((item) => (
        <TouchableOpacity
          key={item.id}
          accessibilityRole="button"
          accessibilityLabel={item.title}
          activeOpacity={0.9}
          onPress={() => open(item)}
          style={[styles.card, { borderColor: tokens.colors.border }]}
        >
          <View style={styles.media}>
            {item.imageUrl ? (
              <Image
                source={{ uri: item.imageUrl }}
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
              colors={["rgba(15,23,42,0.05)", "rgba(15,23,42,0.62)"]}
              start={{ x: 0, y: 0.3 }}
              end={{ x: 0, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.copy}>
              <Text
                variant="label"
                weight="bold"
                numberOfLines={1}
                style={styles.title}
              >
                {item.title}
              </Text>
              <Text
                variant="captionSmall"
                numberOfLines={2}
                style={styles.body}
              >
                {item.body}
              </Text>
              {item.ctaLabel ? (
                <View style={styles.ctaRow}>
                  <Text variant="captionSmall" weight="bold" style={styles.ctaText}>
                    {item.ctaLabel}
                  </Text>
                  <Ionicons name="arrow-forward" size={12} color="#FFFFFF" />
                </View>
              ) : null}
            </View>
          </View>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 10,
  },
  card: {
    width: 300,
    borderRadius: 16,
    overflow: "hidden",
    borderWidth: 1,
  },
  media: {
    height: 110,
    justifyContent: "flex-end",
  },
  copy: {
    padding: 12,
  },
  title: {
    color: "#FFFFFF",
  },
  body: {
    color: "rgba(255,255,255,0.85)",
    marginTop: 2,
  },
  ctaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 6,
  },
  ctaText: {
    color: "#FFFFFF",
  },
});
