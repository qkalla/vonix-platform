import React, { useEffect, useState } from "react";
import { AnnouncementBannerStrip } from "@/components/commerce/AnnouncementBannerStrip";
import {
  fetchActiveAnnouncements,
  type AnnouncementPlacement,
  type AnnouncementService,
  type LiveAnnouncement,
} from "@/services/announcements";
import { useLanguage } from "@/services/language";

export function LiveAnnouncementPlacement({
  placement,
  service,
}: {
  placement: AnnouncementPlacement;
  service?: AnnouncementService;
}) {
  const { language } = useLanguage();
  const [announcements, setAnnouncements] = useState<LiveAnnouncement[]>([]);

  useEffect(() => {
    let active = true;
    void fetchActiveAnnouncements(language, placement, service).then((items) => {
      if (active) setAnnouncements(items);
    });
    return () => {
      active = false;
    };
  }, [language, placement, service]);

  return <AnnouncementBannerStrip announcements={announcements} />;
}
