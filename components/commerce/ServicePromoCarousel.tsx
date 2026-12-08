import { AnnouncementBannerStrip } from "@/components/commerce/AnnouncementBannerStrip";
import type { AnnouncementService, LiveAnnouncement } from "@/services/announcements";
import { fetchActiveAnnouncements } from "@/services/announcements";
import { useLanguage } from "@/services/language";
import { useFocusEffect } from "expo-router";
import React, { useCallback, useState } from "react";

type RetailPromoService = Extract<
  AnnouncementService,
  "SHOP" | "PHARMACY" | "BEAUTY"
>;

export function ServicePromoCarousel({
  service,
}: {
  service: RetailPromoService;
}) {
  const { language } = useLanguage();
  const [announcements, setAnnouncements] = useState<LiveAnnouncement[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void fetchActiveAnnouncements(language, "VERTICAL_PROMO_STRIP").then(
        (items) => {
          if (!active) return;
          setAnnouncements(
            items.filter(
              (item) =>
                item.placement === "VERTICAL_PROMO_STRIP" &&
                Boolean(item.imageUrl) &&
                (item.service === null ||
                  item.service === "ALL" ||
                  item.service === service),
            ),
          );
        },
      );
      return () => {
        active = false;
      };
    }, [language, service]),
  );

  return <AnnouncementBannerStrip announcements={announcements} />;
}
