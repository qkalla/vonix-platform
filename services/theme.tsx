import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  Appearance,
  useColorScheme,
  View,
} from "react-native";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Theme } from "@/constants/Theme";

const APPEARANCE_KEY = "vonix.app.appearance";
const APPEARANCE_LOAD_TIMEOUT_MS = 1_500;
export type AppearanceMode = "system" | "light" | "dark";

type ThemeContextValue = {
  appearance: AppearanceMode;
  darkMode: boolean;
  appearanceLoaded: boolean;
  setAppearance: (appearance: AppearanceMode) => Promise<void>;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const [appearance, setAppearanceState] = useState<AppearanceMode>("system");
  const [appearanceLoaded, setAppearanceLoaded] = useState(false);
  const darkMode =
    appearance === "system" ? systemScheme === "dark" : appearance === "dark";

  useEffect(() => {
    let mounted = true;
    let settled = false;
    const timeout = setTimeout(() => {
      if (!mounted || settled) return;
      settled = true;
      console.warn("Appearance preference loading timed out; continuing with the system theme.");
      setAppearanceLoaded(true);
    }, APPEARANCE_LOAD_TIMEOUT_MS);

    void AsyncStorage.getItem(APPEARANCE_KEY)
      .then((stored) => {
        if (!mounted || settled) return;
        if (
          (stored === "system" || stored === "light" || stored === "dark")
        ) {
          Appearance.setColorScheme(
            stored === "system" ? "unspecified" : stored,
          );
          setAppearanceState(stored);
        }
      })
      .catch((cause: unknown) => {
        if (!mounted || settled) return;
        console.error("Could not load Vonix appearance preference.", cause);
      })
      .finally(() => {
        if (mounted && !settled) {
          settled = true;
          clearTimeout(timeout);
          setAppearanceLoaded(true);
        }
      });
    return () => {
      mounted = false;
      clearTimeout(timeout);
    };
  }, []);

  const setAppearance = useCallback(async (next: AppearanceMode) => {
    await AsyncStorage.setItem(APPEARANCE_KEY, next);
    Appearance.setColorScheme(next === "system" ? "unspecified" : next);
    setAppearanceState(next);
  }, []);

  const value = useMemo(
    () => ({ appearance, darkMode, appearanceLoaded, setAppearance }),
    [appearance, darkMode, appearanceLoaded, setAppearance],
  );

  return (
    <ThemeContext.Provider value={value}>
      <View
        style={{
          flex: 1,
          backgroundColor: Theme.colors.background,
        }}
      >
        {children}
      </View>
    </ThemeContext.Provider>
  );
}

export function useAppTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useAppTheme must be used inside AppThemeProvider.");
  }
  return context;
}
