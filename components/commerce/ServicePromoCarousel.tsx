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
  const placement =
    service === "SHOP"
      ? "SHOPS_HEADER"
      : service === "PHARMACY"
        ? "PHARMACY_HEADER"
        : "BEAUTY_HEADER";

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void Promise.all([
        fetchActiveAnnouncements(language, "VERTICAL_PROMO_STRIP"),
        fetchActiveAnnouncements(language, placement, service),
      ]).then(([verticalItems, headerItems]) => {
          if (!active) return;
          const items = [...headerItems, ...verticalItems];
          setAnnouncements(
            items.filter((item, index, list) =>
              list.findIndex((candidate) => candidate.id === item.id) === index &&
              (
                item.placement === placement ||
                item.placement === "VERTICAL_PROMO_STRIP"
              ) &&
              Boolean(item.imageUrl) &&
              (item.service === null ||
                item.service === "ALL" ||
                item.service === service),
            ),
          );
        });
      return () => {
        active = false;
      };
    }, [language, placement, service]),
  );

  return <AnnouncementBannerStrip announcements={announcements} />;
}
