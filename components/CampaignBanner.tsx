import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import { api } from "@/services/api";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import {
  dismissAnnouncement,
  isAnnouncementDismissed,
  subscribeAnnouncementDismissals,
} from "@/services/announcements";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";

type Banner = {
  id: string;
  slug: string;
  copy: { title: string; message: string; actionLabel?: string };
  theme: {
    backgroundColor: string;
    foregroundColor: string;
    accentColor: string;
  };
  promoCode: string | null;
  confetti: boolean;
};

export function CampaignBanner({
  audience,
}: {
  audience: "CLIENT" | "BUSINESS";
}) {
  const { language } = useLanguage();
  const tokens = useTokens();
  const router = useRouter();
  const [banners, setBanners] = useState<Banner[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dismissalVersion, setDismissalVersion] = useState(0);

  useEffect(
    () => subscribeAnnouncementDismissals(() => setDismissalVersion((v) => v + 1)),
    [],
  );

  const visibleBanners = useMemo(
    () =>
      banners.filter(
        (item) =>
          !isAnnouncementDismissed(item.id, `CAMPAIGN_${audience}`, null),
      ),
    [audience, banners, dismissalVersion],
  );

  useEffect(() => {
    let active = true;
    void api
      .get<{ banners: Banner[] }>(
        `/campaigns/active?audience=${audience}&locale=${language}`,
        { authenticated: false },
      )
      .then(({ banners }) => {
        if (active) {
          setBanners(banners);
          setCurrentIndex(0);
        }
      })
      .catch(() => {
        // Silent fallback when offline
      });
    return () => {
      active = false;
    };
  }, [audience, language]);

  useEffect(() => {
    if (visibleBanners.length <= 1 || paused) return;
    const timer = setInterval(
      () => setCurrentIndex((index) => (index + 1) % visibleBanners.length),
      4000,
    );
    return () => clearInterval(timer);
  }, [paused, visibleBanners.length]);

  useEffect(() => {
    setCurrentIndex(0);
  }, [visibleBanners.length]);

  useEffect(
    () => () => {
      if (resumeTimer.current) clearTimeout(resumeTimer.current);
    },
    [],
  );

  const pauseRotation = () => {
    setPaused(true);
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = null;
  };
  const resumeRotation = () => {
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = setTimeout(() => setPaused(false), 2000);
  };
  const banner = visibleBanners[currentIndex] ?? null;
  if (!banner) return null;

  return (
    <View
      style={styles.wrap}
      onTouchStart={pauseRotation}
      onTouchEnd={resumeRotation}
    >
      <TapScale
        accessibilityRole="button"
        accessibilityLabel={`${banner.copy.title}. ${banner.copy.message}`}
        onPress={() => {
          selectionHaptic();
          if (banner.promoCode) {
            router.push({
              pathname: "/checkout",
              params: { promoCode: banner.promoCode },
            });
          } else {
            router.push(
              (audience === "BUSINESS" ? "/dashboard" : "/(tabs)/services") as never,
            );
          }
          resumeRotation();
        }}
        style={[
          styles.card,
          {
            backgroundColor: tokens.colors.primarySoft,
            borderColor: tokens.colors.primary,
          },
        ]}
      >
        <View
          style={[
            styles.iconWrap,
            { backgroundColor: tokens.colors.primary },
          ]}
        >
            <Ionicons
              name={banner.confetti ? "sparkles" : "pricetag-outline"}
              size={18}
              color={tokens.colors.onPrimary}
            />
        </View>
        <View style={styles.copy}>
          <Text
            variant="label"
            weight="bold"
            numberOfLines={1}
            style={{ color: tokens.colors.text }}
          >
            {banner.copy.title}
          </Text>
          <Text
            variant="caption"
            numberOfLines={2}
            style={{ color: tokens.colors.textMuted }}
          >
            {banner.copy.message}
          </Text>
          {banner.promoCode ? (
            <View
              style={[
                styles.promoPill,
                { backgroundColor: tokens.colors.surface },
              ]}
            >
              <Text
                variant="captionSmall"
                weight="bold"
                style={{ color: tokens.colors.primary, letterSpacing: 0.6 }}
              >
                {banner.promoCode}
              </Text>
            </View>
          ) : null}
        </View>
        <Ionicons
          name="chevron-forward"
          size={18}
          color={tokens.colors.primary}
        />
      </TapScale>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`Dismiss ${banner.copy.title}`}
        hitSlop={8}
        onPress={() =>
          dismissAnnouncement(banner.id, `CAMPAIGN_${audience}`, null)
        }
        style={styles.dismissButton}
      >
        <Ionicons name="close" size={16} color={tokens.colors.textMuted} />
      </TouchableOpacity>
      {visibleBanners.length > 1 ? (
        <View style={styles.pagination}>
          {visibleBanners.map((item, index) => (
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
  wrap: {
    position: "relative",
    marginHorizontal: 16,
    marginBottom: 14,
  },
  dismissButton: {
    position: "absolute",
    top: 8,
    right: 8,
    zIndex: 2,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  pagination: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    paddingTop: 6,
  },
  dot: {
    height: 5,
    borderRadius: 9999,
  },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  iconWrap: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
  },
  copy: {
    flex: 1,
    gap: 3,
  },
  promoPill: {
    alignSelf: "flex-start",
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
});
