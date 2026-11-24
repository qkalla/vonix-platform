import { AppText as Text } from "@/components/ui";
import { Link, Stack } from "expo-router";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useLanguage } from "@/services/language";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { useAppTheme } from "@/services/theme";

export default function NotFoundScreen() {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
  const returnPath = IS_BUSINESS_APP ? "/driver" : "/(tabs)";
  return (
    <SafeAreaView style={styles.screen}>
      <Stack.Screen options={{ title: "Vonix", headerShown: false }} />
      <ScreenHeader
        title={t("notFound.title")}
      />
      <View style={styles.content}>
        <Text style={styles.title}>{t("notFound.unavailable")}</Text>
        <Text style={styles.description}>
          {t("notFound.description")}
        </Text>
        <Link href={returnPath} style={styles.link}>
          <Text style={styles.linkText}>{t("notFound.return")}</Text>
        </Link>
      </View>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemePalette) => StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: "center",
    backgroundColor: colors.background,
  },
  content: { padding: Theme.spacing.xl, gap: Theme.spacing.md },
  eyebrow: {
    color: colors.blue,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.5,
  },
  title: {
    color: colors.text,
    fontSize: Theme.typography.heading.fontSize,
    lineHeight: Theme.typography.heading.lineHeight,
    fontWeight: "700",
  },
  description: {
    color: colors.muted,
    fontSize: Theme.typography.bodySmall.fontSize,
    lineHeight: Theme.typography.bodySmall.lineHeight,
  },
  link: {
    alignSelf: "flex-start",
    minHeight: 52,
    justifyContent: "center",
    paddingHorizontal: Theme.spacing.md,
    paddingVertical: Theme.spacing.sm,
    marginTop: Theme.spacing.xs,
    borderRadius: Theme.radii.button,
    backgroundColor: colors.blue,
  },
  linkText: {
    color: Theme.brand.white,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
  },
});
