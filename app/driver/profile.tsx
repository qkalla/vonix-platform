import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import {
  fetchDriverDashboard,
  getDriverAccessToken,
  signOutDriver,
  updateDriverServiceTier,
  type DriverServiceTier,
  type DriverVehicleType,
  type DriverDashboardData,
} from "@/services/driverApi";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { PartnerAccessGate } from "@/components/PartnerAccessGate";
import { NavigationVoiceSettings } from "@/components/NavigationVoiceSettings";
import {
  clearPartnerSession,
  getPartnerRole,
  type PartnerRole,
} from "@/services/partnerOnboarding";

const DRIVER_ROLES: readonly PartnerRole[] = [
  "ride_driver",
  "moped_courier",
  "cargo_driver",
];

export default function DriverProfileScreen() {
  return (
    <PartnerAccessGate allowedRoles={DRIVER_ROLES}>
      <DriverProfileContent />
    </PartnerAccessGate>
  );
}

function DriverProfileContent() {
  const router = useRouter();
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [dashboard, setDashboard] = useState<DriverDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tierSaving, setTierSaving] = useState(false);
  const [partnerRole, setPartnerRole] = useState<PartnerRole | null>(null);
  const [selectedVehicleType, setSelectedVehicleType] = useState<DriverVehicleType | null>(null);
  const [registrationInput, setRegistrationInput] = useState("");
  const [makeInput, setMakeInput] = useState("");
  const [modelInput, setModelInput] = useState("");
  const [yearInput, setYearInput] = useState("");
  const [colorInput, setColorInput] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const token = await getDriverAccessToken();
        if (!token) throw new Error(t("driver.signInDescription"));
        const [data, role] = await Promise.all([
          fetchDriverDashboard(),
          getPartnerRole(),
        ]);
        if (active) {
          setDashboard(data);
          setPartnerRole(role);
          setSelectedVehicleType(data.driver.vehicleType);
          setRegistrationInput(data.driver.vehicleRegistration ?? "");
          setMakeInput(data.driver.vehicleMake ?? "");
          setModelInput(data.driver.vehicleModel ?? "");
          setYearInput(data.driver.vehicleYear != null ? String(data.driver.vehicleYear) : "");
          setColorInput(data.driver.vehicleColor ?? "");
        }
      } catch (cause) {
        if (active) {
          console.error("Could not load the Vonix Business profile.", cause);
          setError(cause instanceof Error ? cause.message : t("driver.unavailable"));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [t]);

  const signOut = async () => {
    setLoading(true);
    try {
      await Promise.all([signOutDriver(), clearPartnerSession()]);
      router.replace("/driver");
    } catch (cause) {
      console.error("Could not sign out of Vonix Business.", cause);
      setError(cause instanceof Error ? cause.message : t("driver.unavailable"));
    } finally {
      setLoading(false);
    }
  };

  const returnToDashboard = async () => {
    try {
      const role = await getPartnerRole();
      router.replace(role === "moped_courier" ? "/moped" : "/driver/dashboard");
    } catch (cause) {
      console.error("Could not determine the partner dashboard route.", cause);
      router.replace("/driver/dashboard");
    }
  };

  const serviceTiers: DriverServiceTier[] =
    dashboard?.driver.vehicleType === "CAR"
      ? ["START", "COMFORT", "BUSINESS"]
      : dashboard?.driver.vehicleType === "MOPED" ||
          dashboard?.driver.vehicleType === "MOTORCYCLE"
        ? ["MOPED_EXPRESS", "FOOD_DELIVERY", "GROCERY", "PHARMACY"]
        : dashboard?.driver.vehicleType
          ? ["CARGO"]
          : [];

  const vehicleOptions: DriverVehicleType[] =
    partnerRole === "ride_driver"
      ? ["CAR"]
      : partnerRole === "moped_courier"
        ? ["MOPED", "MOTORCYCLE"]
        : partnerRole === "cargo_driver"
          ? ["VAN", "SPRINTER", "TRUCK"]
          : [];

  const defaultTierForVehicle = (vehicleType: DriverVehicleType): DriverServiceTier =>
    vehicleType === "CAR"
      ? "START"
      : vehicleType === "MOPED" || vehicleType === "MOTORCYCLE"
        ? "MOPED_EXPRESS"
        : "CARGO";

  const effectiveRegistration =
    dashboard?.driver.vehicleRegistration || registrationInput.trim();

  const vehicleDetailsPayload = () => {
    const year = Number.parseInt(yearInput.trim(), 10);
    return {
      ...(makeInput.trim() ? { vehicleMake: makeInput.trim() } : {}),
      ...(modelInput.trim() ? { vehicleModel: modelInput.trim() } : {}),
      ...(Number.isInteger(year) && year >= 1990 && year <= 2100 ? { vehicleYear: year } : {}),
      ...(colorInput.trim() ? { vehicleColor: colorInput.trim() } : {}),
    };
  };

  const saveVehicle = async () => {
    if (!selectedVehicleType || effectiveRegistration.length < 2 || tierSaving) return;
    setTierSaving(true);
    setError(null);
    try {
      await updateDriverServiceTier({
        vehicleType: selectedVehicleType,
        vehicleRegistration: effectiveRegistration,
        serviceTier: defaultTierForVehicle(selectedVehicleType),
        ...vehicleDetailsPayload(),
      });
      const refreshed = await fetchDriverDashboard();
      setDashboard(refreshed);
      setSelectedVehicleType(refreshed.driver.vehicleType);
      setRegistrationInput(refreshed.driver.vehicleRegistration ?? "");
      setMakeInput(refreshed.driver.vehicleMake ?? "");
      setModelInput(refreshed.driver.vehicleModel ?? "");
      setYearInput(refreshed.driver.vehicleYear != null ? String(refreshed.driver.vehicleYear) : "");
      setColorInput(refreshed.driver.vehicleColor ?? "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("driver.unavailable"));
    } finally {
      setTierSaving(false);
    }
  };

  const changeServiceTier = async (serviceTier: DriverServiceTier) => {
    const vehicleType = dashboard?.driver.vehicleType;
    const vehicleRegistration = effectiveRegistration;
    if (!vehicleType || vehicleRegistration.length < 2 || tierSaving) return;
    setTierSaving(true);
    setError(null);
    try {
      await updateDriverServiceTier({
        vehicleType,
        vehicleRegistration,
        serviceTier,
        ...vehicleDetailsPayload(),
      });
      const refreshed = await fetchDriverDashboard();
      setDashboard(refreshed);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("driver.unavailable"));
    } finally {
      setTierSaving(false);
    }
  };

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <View style={styles.header}>
        <TouchableOpacity
          accessibilityLabel={t("nav.returnMap")}
          accessibilityRole="button"
          onPress={() => void returnToDashboard()}
          style={styles.back}
        >
          <Ionicons name="arrow-back" size={20} color={tokens.colors.text} />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>{t("driver.profile")}</Text>
        </View>
      </View>
      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator color={tokens.colors.textMuted} />
        </View>
      ) : dashboard ? (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.identityCard}>
            <View style={[styles.avatar, { backgroundColor: tokens.colors.blue }]}>
              <Text style={styles.avatarInitials}>
                {dashboard.driver.name
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((part) => part[0]?.toUpperCase())
                  .join("") || "V"}
              </Text>
            </View>
            <Text style={styles.name}>{dashboard.driver.name}</Text>
            <Text style={styles.vehicle}>{dashboard.driver.vehicle}</Text>
            {dashboard.driver.rating !== undefined &&
            dashboard.driver.rating !== null &&
            Number.isFinite(dashboard.driver.rating) &&
            dashboard.driver.rating > 0 ? (
              <View style={styles.rating}>
                <Ionicons name="star" size={15} color={tokens.colors.textMuted} />
                <Text style={styles.ratingText}>{dashboard.driver.rating.toFixed(1)}</Text>
              </View>
            ) : null}
          </View>
          {vehicleOptions.length ? (
            <View style={styles.tierCard}>
              <Text style={styles.sectionTitle}>{t("driver.vehicleType")}</Text>
              <Text style={styles.tierDescription}>
                {t("driver.vehicleTypeDescription")}
              </Text>
              <View style={styles.tierOptions}>
                {vehicleOptions.map((vehicleType) => (
                  <TouchableOpacity
                    key={vehicleType}
                    accessibilityRole="button"
                    accessibilityState={{
                      selected: selectedVehicleType === vehicleType,
                      disabled: tierSaving,
                    }}
                    disabled={tierSaving}
                    onPress={() => setSelectedVehicleType(vehicleType)}
                    style={[
                      styles.tierOption,
                      selectedVehicleType === vehicleType && styles.tierOptionSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.tierOptionText,
                        selectedVehicleType === vehicleType && styles.tierOptionTextSelected,
                      ]}
                    >
                      {vehicleType.replaceAll("_", " ")}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TextInput
                value={registrationInput}
                onChangeText={setRegistrationInput}
                placeholder={t("driver.vehicleRegistrationPlate")}
                placeholderTextColor={tokens.colors.muted}
                autoCapitalize="characters"
                style={styles.registrationInput}
              />
              <View style={styles.vehicleDetailsRow}>
                <TextInput
                  value={makeInput}
                  onChangeText={setMakeInput}
                  placeholder="Make (e.g. Toyota)"
                  placeholderTextColor={tokens.colors.muted}
                  style={[styles.registrationInput, styles.vehicleDetailInput]}
                />
                <TextInput
                  value={modelInput}
                  onChangeText={setModelInput}
                  placeholder="Model (e.g. Camry)"
                  placeholderTextColor={tokens.colors.muted}
                  style={[styles.registrationInput, styles.vehicleDetailInput]}
                />
              </View>
              <View style={styles.vehicleDetailsRow}>
                <TextInput
                  value={yearInput}
                  onChangeText={setYearInput}
                  placeholder="Year (e.g. 2022)"
                  placeholderTextColor={tokens.colors.muted}
                  keyboardType="number-pad"
                  maxLength={4}
                  style={[styles.registrationInput, styles.vehicleDetailInput]}
                />
                <TextInput
                  value={colorInput}
                  onChangeText={setColorInput}
                  placeholder="Color (e.g. white)"
                  placeholderTextColor={tokens.colors.muted}
                  style={[styles.registrationInput, styles.vehicleDetailInput]}
                />
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                disabled={
                  tierSaving ||
                  !selectedVehicleType ||
                  effectiveRegistration.length < 2 ||
                  (selectedVehicleType === dashboard.driver.vehicleType &&
                    effectiveRegistration === (dashboard.driver.vehicleRegistration ?? ""))
                }
                onPress={() => void saveVehicle()}
                style={[
                  styles.saveVehicleButton,
                  (tierSaving ||
                    !selectedVehicleType ||
                    effectiveRegistration.length < 2) &&
                    styles.saveVehicleButtonDisabled,
                ]}
              >
                {tierSaving ? (
                  <ActivityIndicator color={tokens.colors.onPrimary} size="small" />
                ) : (
                  <Text style={styles.saveVehicleButtonText}>{t("driver.saveVehicle")}</Text>
                )}
              </TouchableOpacity>
            </View>
          ) : null}
          {serviceTiers.length ? (
            <View style={styles.tierCard}>
              <Text style={styles.sectionTitle}>{t("driver.serviceCategory")}</Text>
              <Text style={styles.tierDescription}>
                {t("driver.serviceCategoryDescription")}
              </Text>
              <View style={styles.tierOptions}>
                {serviceTiers.map((serviceTier) => (
                  <TouchableOpacity
                    key={serviceTier}
                    accessibilityRole="button"
                    accessibilityState={{
                      selected: dashboard.driver.serviceTier === serviceTier,
                      disabled: tierSaving,
                    }}
                    disabled={tierSaving}
                    onPress={() => void changeServiceTier(serviceTier)}
                    style={[
                      styles.tierOption,
                      dashboard.driver.serviceTier === serviceTier &&
                        styles.tierOptionSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.tierOptionText,
                        dashboard.driver.serviceTier === serviceTier &&
                          styles.tierOptionTextSelected,
                      ]}
                    >
                      {serviceTier.replaceAll("_", " ")}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              {tierSaving ? (
                <ActivityIndicator color={tokens.colors.textMuted} />
              ) : null}
              {error ? <Text accessibilityRole="alert" style={styles.tierError}>{error}</Text> : null}
            </View>
          ) : null}
          <Text style={styles.sectionTitle}>{t("driver.accountStats")}</Text>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>{t("driver.earnings")}</Text>
            <Text style={styles.statValue}>
              {new Intl.NumberFormat("hy-AM", {
                style: "currency",
                currency: "AMD",
                maximumFractionDigits: 0,
              }).format(dashboard.earningsTodayAmd)}
            </Text>
          </View>
          {dashboard.earningsWeekAmd != null ? (
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>This week</Text>
              <Text style={styles.statValue}>
                {new Intl.NumberFormat("hy-AM", {
                  style: "currency",
                  currency: "AMD",
                  maximumFractionDigits: 0,
                }).format(dashboard.earningsWeekAmd)}
              </Text>
            </View>
          ) : null}
          {dashboard.earningsAllTimeAmd != null ? (
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>All time</Text>
              <Text style={styles.statValue}>
                {new Intl.NumberFormat("hy-AM", {
                  style: "currency",
                  currency: "AMD",
                  maximumFractionDigits: 0,
                }).format(dashboard.earningsAllTimeAmd)}
              </Text>
            </View>
          ) : null}
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>{t("driver.recentTrips")}</Text>
            <Text style={styles.statValue}>{dashboard.completedTripsToday}</Text>
          </View>
          <NavigationVoiceSettings />
          <TouchableOpacity onPress={() => void signOut()} style={styles.signOut}>
            <Ionicons name="log-out-outline" size={18} color={tokens.colors.danger} />
            <Text style={styles.signOutText}>{t("account.signOut")}</Text>
          </TouchableOpacity>
        </ScrollView>
      ) : (
        <View style={styles.loading}>
          <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
          <TouchableOpacity onPress={() => router.replace("/driver")} style={styles.signOut}>
            <Text style={styles.signOutText}>{t("driver.retry")}</Text>
          </TouchableOpacity>
        </View>
      )}
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  header: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
  },
  back: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.white,
  },
  headerCopy: { gap: tokens.spacing.xxs },
  headerTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: tokens.spacing.lg,
  },
  content: { gap: tokens.spacing.md, padding: tokens.spacing.md },
  identityCard: {
    alignItems: "center",
    padding: tokens.spacing.xl,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  avatar: {
    width: 68,
    height: 68,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.card,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  avatarInitials: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.sectionTitle.fontSize,
    fontWeight: "700",
  },
  name: {
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle.fontSize,
    fontWeight: "700",
    marginTop: tokens.spacing.md,
  },
  vehicle: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    marginTop: tokens.spacing.xs,
  },
  rating: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    marginTop: tokens.spacing.sm,
  },
  ratingText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  tierCard: {
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  tierDescription: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
  },
  tierOptions: { flexDirection: "row", flexWrap: "wrap", gap: tokens.spacing.xs },
  tierOption: {
    minHeight: tokens.sizes.touchTarget,
    justifyContent: "center",
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.xs,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.white,
  },
  tierOptionSelected: {
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.blueSoft,
  },
  tierOptionText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  tierOptionTextSelected: { color: tokens.colors.textMuted },
  tierError: {
    color: tokens.colors.danger,
    fontSize: tokens.typography.captionSmall.fontSize,
  },
  registrationInput: {
    minHeight: 52,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radii.input,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "500",
    backgroundColor: tokens.colors.background,
  },
  vehicleDetailsRow: { flexDirection: "row", gap: tokens.spacing.xs },
  vehicleDetailInput: { flex: 1 },
  saveVehicleButton: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 52,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  saveVehicleButtonDisabled: { opacity: 0.45 },
  saveVehicleButtonText: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  sectionTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
    marginTop: tokens.spacing.xs,
  },
  statCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 64,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  statLabel: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
  },
  statValue: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  signOut: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.xs,
    marginTop: tokens.spacing.sm,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.dangerSoft,
  },
  signOutText: {
    color: tokens.colors.danger,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  error: {
    color: tokens.colors.danger,
    fontSize: tokens.typography.caption.fontSize,
    textAlign: "center",
  },
});
