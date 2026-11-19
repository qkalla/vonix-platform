import { Link, Stack } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Theme } from "@/constants/Theme";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useLanguage } from "@/services/language";
import { IS_BUSINESS_APP } from "@/services/appVariant";

export default function NotFoundScreen() {
  const { t } = useLanguage();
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

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: "center",
    backgroundColor: Theme.colors.background,
  },
  content: { padding: 28, gap: 12 },
  eyebrow: {
    color: Theme.colors.blue,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.5,
  },
  title: { color: Theme.colors.text, fontSize: 25, fontWeight: "800" },
  description: { color: Theme.colors.muted, fontSize: 14 },
  link: {
    alignSelf: "flex-start",
    paddingHorizontal: 15,
    paddingVertical: 11,
    marginTop: 5,
    borderRadius: 11,
    backgroundColor: Theme.colors.amber,
  },
  linkText: { color: Theme.colors.text, fontWeight: "700" },
});
