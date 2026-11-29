import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  EmptyState,
  ListRow,
  SearchBar,
  Toast,
  TopBar,
} from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import type { DesignTokens } from "@/constants/tokens";
import { selectionHaptic } from "@/services/haptics";
import { APP_LANGUAGES, type AppLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";

export default function LanguageScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { language, setLanguage, tt } = useUiText();
  const [query, setQuery] = useState("");
  const [savingCode, setSavingCode] = useState<AppLanguage | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const clean = query.trim().toLocaleLowerCase();
    if (!clean) return APP_LANGUAGES;
    return APP_LANGUAGES.filter(
      (item) =>
        item.nativeLabel.toLocaleLowerCase().includes(clean) ||
        item.label.toLocaleLowerCase().includes(clean) ||
        item.code.toLocaleLowerCase().includes(clean),
    );
  }, [query]);

  const handleSelect = async (code: AppLanguage) => {
    if (savingCode) return;
    setSavingCode(code);
    setErrorMessage(null);
    try {
      await setLanguage(code);
      selectionHaptic();
    } catch {
      setErrorMessage(tt("account.languageSaveError", "Could not update language."));
    } finally {
      setSavingCode(null);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title={tt("ui.language.title")} fallbackRoute="/(tabs)/account" />
      <View style={styles.searchWrap}>
        <SearchBar
          value={query}
          onChangeText={setQuery}
          onClear={() => setQuery("")}
          placeholder={tt("ui.language.searchPlaceholder")}
          accessibilityLabel={tt("ui.language.searchPlaceholder")}
        />
      </View>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {filtered.length === 0 ? (
          <EmptyState
            icon="language-outline"
            title={tt("ui.language.title")}
            description={tt("ui.language.empty")}
          />
        ) : (
          filtered.map((item, index) => {
            const selected = item.code === language;
            return (
              <ListRow
                key={item.code}
                title={item.nativeLabel}
                subtitle={item.label}
                showChevron={false}
                showDivider={index < filtered.length - 1}
                disabled={savingCode !== null}
                onPress={() => handleSelect(item.code)}
                trailing={
                  selected ? (
                    <Ionicons
                      name="checkmark"
                      size={22}
                      color={tokens.darkMode ? tokens.colors.primaryLight : tokens.colors.primary}
                    />
                  ) : null
                }
              />
            );
          })
        )}
      </ScrollView>
      {errorMessage ? (
        <View pointerEvents="none" style={styles.toastWrap}>
          <Toast message={errorMessage} tone="danger" />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: tokens.colors.background,
    },
    searchWrap: {
      paddingHorizontal: tokens.spacing.screen,
      paddingTop: tokens.spacing.sm,
      paddingBottom: tokens.spacing.xs,
    },
    content: {
      paddingHorizontal: tokens.spacing.screen,
      paddingBottom: tokens.spacing.xxl,
    },
    toastWrap: {
      position: "absolute",
      left: tokens.spacing.screen,
      right: tokens.spacing.screen,
      bottom: tokens.spacing.lg,
    },
  });
