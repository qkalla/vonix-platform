import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import { api } from "@/services/api";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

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
  const [banner, setBanner] = useState<Banner | null>(null);

  useEffect(() => {
    let active = true;
    void api
      .get<{ banners: Banner[] }>(
        `/campaigns/active?audience=${audience}&locale=${language}`,
        { authenticated: false },
      )
      .then(({ banners }) => {
        if (active) setBanner(banners[0] ?? null);
      })
      .catch(() => {
        // Silent fallback when offline
      });
    return () => {
      active = false;
    };
  }, [audience, language]);

  if (!banner) return null;

  return (
    <TapScale
      accessibilityRole="button"
      accessibilityLabel={`${banner.copy.title}. ${banner.copy.message}`}
      onPress={() => {
        if (!banner.promoCode) return;
        selectionHaptic();
        router.push({
          pathname: "/checkout",
          params: { promoCode: banner.promoCode },
        });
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
          color="#FFFFFF"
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
      {banner.promoCode ? (
        <Ionicons
          name="chevron-forward"
          size={18}
          color={tokens.colors.primary}
        />
      ) : null}
    </TapScale>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 16,
    marginBottom: 14,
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
