import { AppText as Text } from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import {
  dismissAnnouncement,
  getAnnouncementRoute,
  isAnnouncementDismissed,
  resolveAnnouncementImageUrl,
  subscribeAnnouncementDismissals,
  trackAnnouncementClick,
  trackAnnouncementImpression,
  type LiveAnnouncement,
} from "@/services/announcements";
import { selectionHaptic } from "@/services/haptics";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";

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
  const scrollRef = useRef<ScrollView>(null);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dismissalVersion, setDismissalVersion] = useState(0);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const { width: screenWidth } = useWindowDimensions();
  const cardWidth = Math.max(280, Math.min(360, screenWidth - 32));
  const cardGap = 10;

  useEffect(
    () => subscribeAnnouncementDismissals(() => setDismissalVersion((v) => v + 1)),
    [],
  );

  const visibleAnnouncements = useMemo(
    () =>
      announcements.filter(
        (item) =>
          !isAnnouncementDismissed(item.id, item.placement, item.service),
      ),
    [announcements, dismissalVersion],
  );

  useEffect(() => {
    for (const item of visibleAnnouncements) {
      if (!tracked.current.has(item.id)) {
        tracked.current.add(item.id);
        trackAnnouncementImpression(item.id);
      }
    }
  }, [visibleAnnouncements]);

  const scrollToIndex = useCallback(
    (index: number) => {
      scrollRef.current?.scrollTo({
        x: index * (cardWidth + cardGap),
        animated: true,
      });
      setCurrentIndex(index);
    },
    [cardWidth],
  );

  const pauseRotation = useCallback(() => {
    setPaused(true);
    if (resumeTimer.current) {
      clearTimeout(resumeTimer.current);
      resumeTimer.current = null;
    }
  }, []);

  const resumeRotation = useCallback(() => {
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = setTimeout(() => setPaused(false), 2000);
  }, []);

  useEffect(() => {
    setCurrentIndex(0);
    scrollRef.current?.scrollTo({ x: 0, animated: false });
  }, [visibleAnnouncements.length, cardWidth]);

  useEffect(() => {
    if (visibleAnnouncements.length <= 1 || paused) return;
    const timer = setInterval(() => {
      const next = (currentIndex + 1) % visibleAnnouncements.length;
      scrollToIndex(next);
    }, 4000);
    return () => clearInterval(timer);
  }, [currentIndex, paused, scrollToIndex, visibleAnnouncements.length]);

  useEffect(
    () => () => {
      if (resumeTimer.current) clearTimeout(resumeTimer.current);
    },
    [],
  );

  if (visibleAnnouncements.length === 0) return null;

  const open = (item: LiveAnnouncement) => {
    selectionHaptic();
    trackAnnouncementClick(item.id);
    router.push(getAnnouncementRoute(item) as never);
  };

  return (
    <View style={styles.container}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        onTouchStart={pauseRotation}
        onTouchEnd={resumeRotation}
        onScrollBeginDrag={pauseRotation}
        onScrollEndDrag={resumeRotation}
        onMomentumScrollEnd={resumeRotation}
        onScroll={(event) => {
          const index = Math.round(
            event.nativeEvent.contentOffset.x / (cardWidth + cardGap),
          );
          if (
            index >= 0 &&
            index < visibleAnnouncements.length &&
            index !== currentIndex
          ) {
            setCurrentIndex(index);
          }
        }}
        scrollEventThrottle={32}
        decelerationRate="fast"
        snapToInterval={cardWidth + cardGap}
        snapToAlignment="start"
      >
        {visibleAnnouncements.map((item) => {
          const imageUrl = resolveAnnouncementImageUrl(item.imageUrl);
          return (
            <View
              key={item.id}
              style={[
                styles.card,
                { width: cardWidth, borderColor: tokens.colors.border },
              ]}
            >
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={item.title}
                activeOpacity={0.9}
                onPress={() => open(item)}
                style={styles.cardAction}
              >
                <View style={styles.media}>
                  {imageUrl ? (
                    <Image
                      source={{ uri: imageUrl }}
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
                    colors={["rgba(15,23,42,0.05)", "rgba(15,23,42,0.72)"]}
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
                    <View style={styles.ctaRow}>
                      <Text variant="captionSmall" weight="bold" style={styles.ctaText}>
                        {item.ctaLabel ?? "Explore"}
                      </Text>
                      <Ionicons name="arrow-forward" size={12} color="#FFFFFF" />
                    </View>
                  </View>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Dismiss ${item.title}`}
                hitSlop={8}
                onPress={() =>
                  dismissAnnouncement(item.id, item.placement, item.service)
                }
                style={styles.closeButton}
              >
                <Ionicons name="close" size={16} color="#0F172A" />
              </TouchableOpacity>
            </View>
          );
        })}
      </ScrollView>
      {visibleAnnouncements.length > 1 ? (
        <View style={styles.pagination}>
          {visibleAnnouncements.map((item, index) => (
            <View
              key={item.id}
              style={[
                styles.dot,
                {
                  width: index === currentIndex ? 18 : 6,
                  backgroundColor:
                    index === currentIndex
                      ? tokens.colors.primary
                      : tokens.colors.border,
                },
              ]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: 4,
  },
  row: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 10,
    alignItems: "flex-start",
  },
  card: {
    borderRadius: 16,
    overflow: "hidden",
    borderWidth: 1,
  },
  cardAction: {
    width: "100%",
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
  closeButton: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  pagination: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    justifyContent: "center",
    paddingTop: 6,
  },
  dot: {
    height: 5,
    borderRadius: 9999,
  },
});
