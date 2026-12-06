import { StatusBar } from "expo-status-bar";
import React, { useEffect, useMemo, useState } from "react";
import { Linking, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { AppText, TopBar } from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import { api } from "@/services/api";
import type { DesignTokens } from "@/constants/tokens";
import { useAppTheme } from "@/services/theme";

type Office = {
  id: string;
  name: string;
  nameHy?: string | null;
  nameRu?: string | null;
  nameFr?: string | null;
  city?: string | null;
  district?: string | null;
  address?: string | null;
  workingHours?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  phone?: string | null;
};

function openDirections(office: Office) {
  const { latitude, longitude } = office;
  const label = encodeURIComponent(office.name);
  const urls =
    latitude != null && longitude != null
      ? [
          `maps://?q=${latitude},${longitude}`,
          `https://maps.apple.com/?q=${label}&ll=${latitude},${longitude}`,
          `geo:${latitude},${longitude}?q=${latitude},${longitude}(${label})`,
          `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`,
        ]
      : [
          `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${office.name} ${office.address ?? ""}`)}`,
        ];
  void (async () => {
    for (const url of urls) {
      try {
        if (await Linking.canOpenURL(url)) {
          await Linking.openURL(url);
          return;
        }
      } catch {
        // try next provider
      }
    }
  })();
}

export default function KycOfficesScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();
  const [offices, setOffices] = useState<Office[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    api
      .get<{ offices: Office[] }>("/public/offices", { retryOnUnauthorized: false })
      .then((data) => setOffices(data.offices ?? []))
      .catch(() => setError(true));
  }, []);

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title="Verification offices" fallbackRoute="/verification" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <AppText variant="body" tone="muted">
          Visit an official Vonix office for in-person KYC verification. Call ahead
          or get turn-by-turn directions.
        </AppText>
        {error ? (
          <AppText variant="body" tone="danger">
            Could not load offices. Check your connection and try again.
          </AppText>
        ) : null}
        {offices === null && !error ? (
          <AppText variant="body" tone="muted">Loading offices…</AppText>
        ) : null}
        {(offices ?? []).map((office) => (
          <View key={office.id} style={styles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="business-outline" size={22} color={tokens.colors.blue} />
              <View style={styles.cardTitleWrap}>
                <AppText variant="cardTitle" weight="semibold">{office.name}</AppText>
                {[office.city, office.district].filter(Boolean).length ? (
                  <AppText variant="caption" tone="muted">
                    {[office.city, office.district].filter(Boolean).join(", ")}
                  </AppText>
                ) : null}
              </View>
            </View>
            {office.address ? (
              <AppText variant="bodyCompact" tone="muted">{office.address}</AppText>
            ) : null}
            {office.workingHours ? (
              <View style={styles.row}>
                <Ionicons name="time-outline" size={15} color={tokens.colors.muted} />
                <AppText variant="caption" tone="muted">{office.workingHours}</AppText>
              </View>
            ) : null}
            <View style={styles.actions}>
              {office.phone ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  style={styles.actionButton}
                  onPress={() => void Linking.openURL(`tel:${office.phone}`)}
                >
                  <Ionicons name="call-outline" size={16} color={tokens.colors.blue} />
                  <AppText variant="caption" style={{ color: tokens.colors.blue }}>
                    {office.phone}
                  </AppText>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                accessibilityRole="button"
                style={[styles.actionButton, styles.mapsButton]}
                onPress={() => openDirections(office)}
              >
                <Ionicons name="navigate-outline" size={16} color={tokens.colors.onPrimary} />
                <AppText variant="caption" style={{ color: tokens.colors.onPrimary }}>
                  Open in Maps
                </AppText>
              </TouchableOpacity>
            </View>
          </View>
        ))}
        {offices !== null && offices.length === 0 && !error ? (
          <AppText variant="body" tone="muted">
            No active verification offices are listed yet. Contact support.
          </AppText>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: tokens.colors.background },
    content: {
      padding: tokens.spacing.screen,
      gap: tokens.spacing.md,
      paddingBottom: tokens.spacing.xxl,
    },
    card: {
      backgroundColor: tokens.colors.surface,
      borderRadius: tokens.radii.card,
      padding: tokens.spacing.md,
      gap: tokens.spacing.xs,
    },
    cardHeader: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm },
    cardTitleWrap: { flex: 1, gap: 2 },
    row: { flexDirection: "row", alignItems: "center", gap: 6 },
    actions: { flexDirection: "row", gap: tokens.spacing.sm, marginTop: tokens.spacing.xs },
    actionButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: tokens.spacing.md,
      paddingVertical: 8,
      borderRadius: tokens.radii.button,
      borderWidth: 1,
      borderColor: tokens.colors.border,
    },
    mapsButton: { backgroundColor: tokens.colors.blue, borderColor: tokens.colors.blue },
  });
