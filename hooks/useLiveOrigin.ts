import { useCallback } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useLanguage } from "@/services/language";
import type { AppDispatch } from "@/store/store";
import { selectOrigin, setOrigin } from "@/store/vonixSlices";
import type { VonixPlace } from "@/type";
import { useAutoOrigin, type AutoOriginStatus } from "@/components/autoOrigin";

/**
 * Wires the automatic GPS origin into the booking store and returns the label
 * Home / Food / Retail / Ride should display ("Locating..." or "Set your
 * location" until a real address is known).
 */
export function useLiveOrigin(): {
  origin: VonixPlace | null;
  status: AutoOriginStatus;
  label: string;
  isResolved: boolean;
  refresh: () => Promise<void>;
} {
  const dispatch = useDispatch<AppDispatch>();
  const { language, t } = useLanguage();
  const origin = useSelector(selectOrigin);

  const onResolved = useCallback(
    (place: VonixPlace) => {
      dispatch(setOrigin(place));
    },
    [dispatch],
  );

  const { status, resolveNow } = useAutoOrigin({ language, onResolved });

  const label = origin?.description?.trim()
    ? origin.description.trim()
    : status === "locating" || status === "idle"
      ? t("home.locating")
      : t("home.setYourLocation");

  return {
    origin,
    status,
    label,
    isResolved: Boolean(origin?.description?.trim()),
    refresh: resolveNow,
  };
}
