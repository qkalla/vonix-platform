import React, { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { SeasonalThemeOverlay } from "@/components/home/SeasonalThemeOverlay";
import { fetchSeasonalTheme, type AmbientEffect } from "@/services/seasonalTheme";

/**
 * Mounts the OTA seasonal ambient overlay (snow, petals, confetti, stars,
 * water sparkle) on any screen. Re-polls the theme feed on focus and when the
 * app returns to the foreground, so when VONIX OPS changes `ambientEffect` to
 * `NONE` (or selects DEFAULT/CLASSIC) the overlay stops on the very next
 * focus/resume — no App Store update needed.
 *
 * Usage: render inside a screen's root (after content) as
 *   <SeasonalAmbientHost />
 */
export function SeasonalAmbientHost() {
  const [effect, setEffect] = useState<AmbientEffect>("NONE");

  const refresh = useCallback(() => {
    let active = true;
    fetchSeasonalTheme({ force: true })
      .then((theme) => {
        if (active) setEffect(theme.ambientEffect);
      })
      .catch(() => {
        if (active) setEffect("NONE");
      });
    return () => {
      active = false;
    };
  }, []);

  useFocusEffect(refresh);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  return <SeasonalThemeOverlay effect={effect} />;
}
