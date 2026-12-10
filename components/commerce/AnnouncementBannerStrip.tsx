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
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  AppState,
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

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") resumeRotation();
      else pauseRotation();
    });
    return () => subscription.remove();
  }, [pauseRotation, resumeRotation]);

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
                    <View
                      style={[
                        StyleSheet.absoluteFill,
                        { backgroundColor: tokens.colors.primary },
                      ]}
                    />
                  )}
                  <View
                    style={[
                      styles.copy,
                      { backgroundColor: tokens.colors.surface },
                    ]}
                  >
                    <Text
                      variant="label"
                      weight="bold"
                      numberOfLines={1}
                      style={[styles.title, { color: tokens.colors.text }]}
                    >
                      {item.title}
                    </Text>
                    <Text
                      variant="captionSmall"
                      numberOfLines={2}
                      style={[styles.body, { color: tokens.colors.textMuted }]}
                    >
                      {item.body}
                    </Text>
                    <View style={styles.ctaRow}>
                      <Text
                        variant="captionSmall"
                        weight="bold"
                        style={[styles.ctaText, { color: tokens.colors.primary }]}
                      >
                        {item.ctaLabel ?? "Explore"}
                      </Text>
                      <Ionicons name="arrow-forward" size={12} color={tokens.colors.primary} />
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
                <Ionicons name="close" size={16} color={tokens.colors.textMuted} />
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
