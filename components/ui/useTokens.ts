import { useMemo } from "react";
import {
  getTokens,
  type ColorTokens,
  type DesignTokens,
} from "@/constants/tokens";
import { useAppTheme } from "@/services/theme";

export type { ColorTokens, DesignTokens } from "@/constants/tokens";

export function useTokens(): DesignTokens {
  const { darkMode } = useAppTheme();
  return useMemo(() => getTokens(darkMode), [darkMode]);
}

}
