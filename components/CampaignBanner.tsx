import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { api } from "@/services/api";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";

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

export function CampaignBanner({ audience }: { audience: "CLIENT" | "BUSINESS" }) {
  const { language } = useLanguage();
  const { darkMode } = useAppTheme();
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
  const [banner, setBanner] = useState<Banner | null>(null);

  useEffect(() => {
    let active = true;
    void api.get<{ banners: Banner[] }>(
      `/campaigns/active?audience=${audience}&locale=${language}`,
      { authenticated: false },
    ).then(({ banners }) => {
      if (active) setBanner(banners[0] ?? null);
    }).catch((error: unknown) => {
      console.warn("Campaign banners could not be loaded.", error);
    });
    return () => {
      active = false;
    };
  }, [audience, language]);

  if (!banner) return null;
  return (
    <View
      accessibilityLabel={`${banner.copy.title}. ${banner.copy.message}`}
      style={[
        styles.card,
        { backgroundColor: banner.theme.backgroundColor },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: banner.theme.accentColor }]}>
        <Ionicons
          name={banner.confetti ? "sparkles" : "megaphone-outline"}
          size={19}
          color={banner.theme.foregroundColor}
        />
      </View>
      <View style={styles.copy}>
        <Text style={[styles.title, { color: banner.theme.foregroundColor }]}>
          {banner.copy.title}
        </Text>
        <Text style={[styles.message, { color: banner.theme.foregroundColor }]}>
          {banner.copy.message}
        </Text>
        {banner.promoCode ? (
          <Text style={[styles.promo, { color: banner.theme.foregroundColor }]}>
            {banner.promoCode}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const createStyles = (colors: ThemePalette) => StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    marginHorizontal: 16,
    marginBottom: 14,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  icon: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
  },
  copy: { flex: 1, gap: 4 },
  title: { fontSize: 14, fontWeight: "700" },
  message: { fontSize: 12, lineHeight: 17 },
  promo: { marginTop: 3, fontSize: 11, fontWeight: "700", letterSpacing: 1 },
});
