import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { ApiError } from "@/services/api";
import {
  queryAssistantCatalog,
  type AssistantCatalogResult,
} from "@/services/VonixAssistantEngine";
import type { AppLanguage } from "@/services/language";
import type { DynamicGeoPoint } from "@/type";
import { useAppTheme } from "@/services/theme";

const copy: Record<AppLanguage, {
  title: string;
  placeholder: string;
  search: string;
  stage: string;
  proceed: string;
  staged: string;
  unavailable: string;
  catalog: string;
  total: string;
  close: string;
  tryAgain: string;
}> = {
  hy: {
    title: "Vonix օգնական",
    placeholder: "Օրինակ՝ կաթ, լավաշ և 2 խնձոր",
    search: "Գտնել ապրանքները",
    stage: "Ավելացնել զամբյուղ",
    proceed: "Անցնել վճարման",
    staged: "Ապրանքներն ավելացված են զամբյուղում։",
    unavailable: "Այս ապրանքները մոտակա խանութներում միասին չգտնվեցին։",
    catalog: "Առկա ապրանքներ",
    total: "Ապրանքների գումար",
    close: "Փակել օգնականը",
    tryAgain: "Փորձեք այլ հարցում։",
  },
  en: {
    title: "Vonix assistant",
    placeholder: "For example: milk, lavash and 2 apples",
    search: "Find available items",
    stage: "Add to basket",
    proceed: "Proceed to Checkout",
    staged: "Items are in your basket.",
    unavailable: "Those items were not found together in nearby stores.",
    catalog: "In-stock items",
    total: "Items subtotal",
    close: "Close assistant",
    tryAgain: "Try another request.",
  },
  ru: {
    title: "Помощник Vonix",
    placeholder: "Например: молоко, лаваш и 2 яблока",
    search: "Найти товары",
    stage: "Добавить в корзину",
    proceed: "Перейти к оформлению",
    staged: "Товары добавлены в корзину.",
    unavailable: "Не удалось найти все товары вместе в ближайших магазинах.",
    catalog: "В наличии",
    total: "Сумма товаров",
    close: "Закрыть помощник",
    tryAgain: "Попробуйте другой запрос.",
  },
  fr: {
    title: "Assistant Vonix",
    placeholder: "Par exemple : lait, lavash et 2 pommes",
    search: "Trouver les articles",
    stage: "Ajouter au panier",
    proceed: "Passer au paiement",
    staged: "Les articles sont dans votre panier.",
    unavailable: "Ces articles n’ont pas été trouvés ensemble dans les commerces proches.",
    catalog: "Articles disponibles",
    total: "Sous-total des articles",
    close: "Fermer l’assistant",
    tryAgain: "Essayez une autre demande.",
  },
};

const languageOptions: { code: AppLanguage; label: string }[] = [
  { code: "hy", label: "AM" },
  { code: "en", label: "EN" },
  { code: "ru", label: "RU" },
  { code: "fr", label: "FR" },
];

const formatAmd = (amount: number) =>
  `${new Intl.NumberFormat("hy-AM").format(amount)} ֏`;

function localizedError(error: unknown, language: AppLanguage, message: string): string {
  if (error instanceof ApiError && error.code === "CONCIERGE_ITEMS_UNAVAILABLE") {
    return `${message} ${copy[language].tryAgain}`;
  }
  return error instanceof Error ? error.message : copy[language].tryAgain;
}

export function AIAssistantSheet({
  visible,
  initialLanguage,
  location,
  onClose,
  onStageItems,
  onProceedToCheckout,
}: {
  visible: boolean;
  initialLanguage: AppLanguage;
  location?: DynamicGeoPoint;
  onClose: () => void;
  onStageItems: (result: AssistantCatalogResult) => Promise<void>;
  onProceedToCheckout: () => void;
}) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [language, setLanguage] = useState(initialLanguage);
  const [text, setText] = useState("");
  const [result, setResult] = useState<AssistantCatalogResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [staging, setStaging] = useState(false);
  const [staged, setStaged] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const queryController = useRef<AbortController | null>(null);
  const t = copy[language];

  useEffect(
    () => () => queryController.current?.abort(),
    [],
  );

  const close = () => {
    if (staging) return;
    queryController.current?.abort();
    onClose();
  };

  const search = async () => {
    queryController.current?.abort();
    const controller = new AbortController();
    queryController.current = controller;
    setLoading(true);
    setError(null);
    setResult(null);
    setStaged(false);
    try {
      const nextResult = await queryAssistantCatalog({
        text,
        language,
        location,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) setResult(nextResult);
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (__DEV__) console.warn("Assistant catalog query failed.", cause);
        setError(localizedError(cause, language, t.unavailable));
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const stageItems = async () => {
    if (!result) return;
    setStaging(true);
    setError(null);
    try {
      await onStageItems(result);
      setStaged(true);
    } catch (cause) {
      if (__DEV__) console.warn("Assistant basket staging failed.", cause);
      setError(cause instanceof Error ? cause.message : t.tryAgain);
    } finally {
      setStaging(false);
    }
  };

  return (
    <Modal
      animationType="slide"
      onRequestClose={close}
      presentationStyle="pageSheet"
      visible={visible}
    >
      <SafeAreaView edges={["top", "bottom"]} style={styles.safeArea}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.keyboard}
        >
          <View style={styles.sheet}>
            <View style={styles.handle} />
          <View style={styles.header}>
            <View style={styles.headerCopy}>
              <Text style={styles.title}>{t.title}</Text>
            </View>
            <TouchableOpacity
              accessibilityLabel={t.close}
              accessibilityRole="button"
              disabled={staging}
              onPress={close}
              style={styles.closeButton}
            >
              <Ionicons name="close" size={21} color={tokens.colors.text} />
            </TouchableOpacity>
          </View>

          <View style={styles.languageRow}>
            {languageOptions.map((option) => {
              const selected = language === option.code;
              return (
                <TouchableOpacity
                  key={option.code}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    queryController.current?.abort();
                    queryController.current = null;
                    setLoading(false);
                    setLanguage(option.code);
                    setResult(null);
                    setStaged(false);
                    setError(null);
                  }}
                  style={[styles.languageChip, selected && styles.languageChipSelected]}
                >
                  <Text style={[styles.languageText, selected && styles.languageTextSelected]}>
                    {option.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <TextInput
              accessibilityLabel={t.placeholder}
              maxLength={1_000}
              multiline
              onChangeText={setText}
              placeholder={t.placeholder}
              placeholderTextColor={tokens.colors.muted}
              style={styles.input}
              value={text}
            />
            <TouchableOpacity
              accessibilityRole="button"
              disabled={loading || text.trim().length < 3}
              onPress={() => void search()}
              style={[styles.primaryButton, (loading || text.trim().length < 3) && styles.disabled]}
            >
              {loading ? (
                <ActivityIndicator color={tokens.colors.onPrimary} />
              ) : (
                <>
                  <Ionicons name="basket-outline" size={18} color={tokens.colors.onPrimary} />
                  <Text style={styles.primaryText}>{t.search}</Text>
                </>
              )}
            </TouchableOpacity>

            {error ? (
              <View accessibilityRole="alert" style={styles.errorCard}>
                <Ionicons name="information-circle-outline" size={19} color={tokens.colors.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {result ? (
              <View style={styles.resultCard}>
                <View style={styles.storeHeader}>
                  <View style={styles.storeIcon}>
                    <Ionicons name="storefront-outline" size={19} color={tokens.colors.monochrome} />
                  </View>
                  <View style={styles.storeCopy}>
                    <Text style={styles.storeName}>{result.merchant.name}</Text>
                    <Text numberOfLines={1} style={styles.storeAddress}>
                      {result.merchant.address} · {(result.distanceMeters / 1_000).toFixed(1)} km
                    </Text>
                  </View>
                </View>
                <Text style={styles.sectionTitle}>{t.catalog}</Text>
                {result.items.map((item) => (
                  <View key={item.menuItemId} style={styles.itemRow}>
                    <Text style={styles.itemName}>
                      {item.quantity} × {item.name}
                    </Text>
                    <Text style={styles.itemPrice}>{formatAmd(item.lineTotalAmd)}</Text>
                  </View>
                ))}
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>{t.total}</Text>
                  <Text style={styles.totalAmount}>{formatAmd(result.subtotalAmd)}</Text>
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={staging}
                  onPress={() => void stageItems()}
                  style={[styles.secondaryButton, staging && styles.disabled]}
                >
                  {staging ? (
                    <ActivityIndicator color={tokens.colors.monochrome} />
                  ) : (
                    <Text style={styles.secondaryText}>{staged ? t.staged : t.stage}</Text>
                  )}
                </TouchableOpacity>
                {staged ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={onProceedToCheckout}
                    style={styles.primaryButton}
                  >
                    <Text style={styles.primaryText}>{t.proceed}</Text>
                    <Ionicons name="arrow-forward" size={18} color={tokens.colors.onPrimary} />
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
          </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: tokens.colors.surface },
  keyboard: { flex: 1, backgroundColor: tokens.colors.surface },
  sheet: {
    flex: 1,
    gap: 0,
    marginTop: 4,
    overflow: "hidden",
    borderTopLeftRadius: tokens.radii.card,
    borderTopRightRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderTopWidth: 1,
    borderColor: tokens.colors.border,
  },
  handle: {
    width: 38,
    height: 4,
    alignSelf: "center",
    marginTop: tokens.spacing.sm,
    marginBottom: tokens.spacing.sm,
    borderRadius: 2,
    backgroundColor: tokens.colors.muted,
    opacity: 0.45,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    paddingHorizontal: tokens.spacing.screen,
    paddingTop: tokens.spacing.sm,
    paddingBottom: tokens.spacing.sm,
  },
  headerCopy: { flex: 1, gap: tokens.spacing.xs },
  title: {
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle.fontSize,
    fontWeight: "700",
  },
  closeButton: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.primarySoft,
  },
  languageRow: {
    flexDirection: "row",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.screen,
    paddingTop: tokens.spacing.md,
    paddingBottom: tokens.spacing.md,
  },
  languageChip: {
    minWidth: tokens.sizes.touchTarget,
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.primarySoft,
  },
  languageChipSelected: { backgroundColor: tokens.colors.blue },
  languageText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  languageTextSelected: { color: tokens.colors.onPrimary },
  content: {
    gap: tokens.spacing.md,
    paddingHorizontal: tokens.spacing.screen,
    paddingBottom: tokens.spacing.xxl,
  },
  input: {
    minHeight: 90,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.primarySoft,
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "400",
    lineHeight: tokens.typography.body.lineHeight,
    textAlignVertical: "top",
  },
  primaryButton: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  primaryText: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  disabled: { opacity: 0.5 },
  errorCard: {
    flexDirection: "row",
    gap: tokens.spacing.sm,
    alignItems: "center",
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.danger + "20",
  },
  errorText: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
  },
  resultCard: {
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.white,
    ...tokens.shadows.floating,
  },
  storeHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
  },
  storeIcon: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.primarySoft,
  },
  storeCopy: { flex: 1, gap: tokens.spacing.xs },
  storeName: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  storeAddress: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "400",
  },
  sectionTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle.fontSize,
    fontWeight: "700",
  },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
  },
  itemName: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  itemPrice: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: tokens.spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: tokens.colors.border,
  },
  totalLabel: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  totalAmount: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  secondaryButton: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.primarySoft,
  },
  secondaryText: {
    color: tokens.colors.monochrome,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
});
