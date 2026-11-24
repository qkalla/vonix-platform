import { useMemo } from "react";
import { getTokens, type DesignTokens } from "@/constants/tokens";
import { useAppTheme } from "@/services/theme";

export function useTokens(): DesignTokens {
  const { darkMode } = useAppTheme();
  return useMemo(() => getTokens(darkMode), [darkMode]);
}
