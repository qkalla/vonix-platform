import { AppText as Text } from "@/components/ui";
import { Link, Stack } from "expo-router";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useLanguage } from "@/services/language";
import { IS_BUSINESS_APP } from "@/services/appVariant";

export default function NotFoundScreen() {
  const { t } = useLanguage();
  const tokens = useTokens();
  const styles = createStyles(tokens);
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

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: "center",
    backgroundColor: tokens.colors.background,
  },
  content: { padding: tokens.spacing.xl, gap: tokens.spacing.md },
  eyebrow: {
    color: tokens.colors.blue,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.5,
  },
  title: {
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle.fontSize,
    lineHeight: tokens.typography.sectionTitle.lineHeight,
    fontWeight: "700",
  },
  description: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
  },
  link: {
    alignSelf: "flex-start",
    minHeight: 52,
    justifyContent: "center",
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    marginTop: tokens.spacing.xs,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  linkText: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
});
