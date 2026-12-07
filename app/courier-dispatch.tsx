import React, { useState } from "react";
import { Redirect, useRouter } from "expo-router";
import {
  ActivityIndicator,
  ScrollView,
  Share,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { SafeAreaView } from "react-native-safe-area-context";
import { PartnerAccessGate } from "@/components/PartnerAccessGate";
import { ScreenHeader } from "@/components/ScreenHeader";
import { AppText as Text } from "@/components/ui";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { getApiBaseUrl } from "@/config";
import {
  requestCourierDelivery,
  type QuickDispatchPackage,
  type QuickDispatchResult,
} from "@/services/merchantDelivery";
import type { PartnerRole } from "@/services/partnerOnboarding";

const MERCHANT_ROLES: readonly PartnerRole[] = [
  "restaurant",
  "retail_shop",
  "grocery_store",
];

const PACKAGE_OPTIONS: { value: QuickDispatchPackage; label: string }[] = [
  { value: "MOPED", label: "Moped" },
  { value: "CAR", label: "Car" },
  { value: "CARGO", label: "Cargo" },
];

type Point = { lat: number; lng: number } | null;

export default function CourierDispatchScreen() {
  if (!IS_BUSINESS_APP) return <Redirect href="/(tabs)" />;
  return (
    <PartnerAccessGate allowedRoles={MERCHANT_ROLES}>
      <CourierDispatchForm />
    </PartnerAccessGate>
  );
}

function useCourierDispatchTheme() {
  const tokens = useTokens();
  return { tokens, styles: createStyles(tokens) };
}

function CourierDispatchForm() {
  const { tokens, styles } = useCourierDispatchTheme();
  const router = useRouter();
  const [pickup, setPickup] = useState<Point>(null);
  const [dropoff, setDropoff] = useState<Point>(null);
  const [pickupLabel, setPickupLabel] = useState("");
  const [dropoffLabel, setDropoffLabel] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [packageSize, setPackageSize] = useState<QuickDispatchPackage>("MOPED");
  const [codAmount, setCodAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [locating, setLocating] = useState<"pickup" | "dropoff" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<QuickDispatchResult | null>(null);

  const captureLocation = async (target: "pickup" | "dropoff") => {
    setLocating(target);
    setError(null);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setError("Location permission is required to set coordinates.");
        return;
      }
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const point = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      };
      if (target === "pickup") setPickup(point);
      else setDropoff(point);
    } catch {
      setError("Could not read your location. Try again.");
    } finally {
      setLocating(null);
    }
  };

  const submit = async () => {
    if (!pickup || !dropoff) {
      setError("Capture both pickup and drop-off locations.");
      return;
    }
    if (!dropoffLabel.trim()) {
      setError("Enter a drop-off address or landmark.");
      return;
    }
    const cod = codAmount.trim() ? Number(codAmount) : undefined;
    if (cod !== undefined && (!Number.isInteger(cod) || cod < 0)) {
      setError("COD amount must be a whole number of dram.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await requestCourierDelivery({
        pickup: {
          ...pickup,
          ...(pickupLabel.trim() ? { label: pickupLabel.trim() } : {}),
        },
        dropoff: { ...dropoff, label: dropoffLabel.trim() },
        ...(recipientName.trim() ? { recipientName: recipientName.trim() } : {}),
        ...(recipientPhone.trim() ? { recipientPhone: recipientPhone.trim() } : {}),
        packageSize,
        ...(cod !== undefined ? { codAmountAmd: cod } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      setResult(res);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Dispatch failed.");
    } finally {
      setBusy(false);
    }
  };

  const trackingUrl = result
    ? `${getApiBaseUrl("Restaurant")}/track/${result.trackingToken}/page`
    : null;

  return (
      <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
        <ScreenHeader
          title="Request Courier"
          buttonMode="back"
          onClose={() => (router.canGoBack() ? router.back() : router.replace("/restaurant" as never))}
        />
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {result ? (
            <View style={styles.card}>
              <Ionicons name="checkmark-circle" size={40} color={tokens.colors.success} />
              <Text style={styles.resultTitle}>Courier dispatched</Text>
              <Text style={styles.muted}>
                Fare {result.fareAmd.toLocaleString()} AMD
                {result.recipientLinked
                  ? " · Recipient has a Vonix account — live tracking sent to their app."
                  : " · Share the tracking link with your customer."}
              </Text>
              {trackingUrl ? (
                <View style={styles.trackingBox}>
                  <Text style={styles.trackingUrl} selectable>
                    {trackingUrl}
                  </Text>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <TouchableOpacity
                      accessibilityRole="button"
                      style={styles.secondaryButton}
                      onPress={() =>
                        void Share.share({ message: `Track your Vonix delivery: ${trackingUrl}` })
                      }
                    >
                      <Text style={styles.secondaryButtonText}>Share link</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      accessibilityRole="button"
                      style={styles.secondaryButton}
                      onPress={() => setResult(null)}
                    >
                      <Text style={styles.secondaryButtonText}>New delivery</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : null}
            </View>
          ) : (
            <>
              <Text style={styles.sectionTitle}>Pickup (your store)</Text>
              <LocationRow
                styles={styles}
                tokens={tokens}
                label={pickupLabel}
                onChangeLabel={setPickupLabel}
                point={pickup}
                locating={locating === "pickup"}
                onCapture={() => void captureLocation("pickup")}
              />

              <Text style={styles.sectionTitle}>Drop-off</Text>
              <LocationRow
                styles={styles}
                tokens={tokens}
                label={dropoffLabel}
                onChangeLabel={setDropoffLabel}
                point={dropoff}
                locating={locating === "dropoff"}
                onCapture={() => void captureLocation("dropoff")}
                requireLabel
              />

              <Text style={styles.sectionTitle}>Recipient</Text>
              <TextInput
                style={styles.input}
                placeholder="Recipient name"
                placeholderTextColor={tokens.colors.muted}
                value={recipientName}
                onChangeText={setRecipientName}
              />
              <TextInput
                style={styles.input}
                placeholder="Recipient phone (+374…) — links their Vonix app"
                placeholderTextColor={tokens.colors.muted}
                keyboardType="phone-pad"
                value={recipientPhone}
                onChangeText={setRecipientPhone}
              />

              <Text style={styles.sectionTitle}>Package</Text>
              <View style={styles.packageRow}>
                {PACKAGE_OPTIONS.map((option) => (
                  <TouchableOpacity
                    key={option.value}
                    accessibilityRole="button"
                    onPress={() => setPackageSize(option.value)}
                    style={[
                      styles.packageChip,
                      packageSize === option.value && styles.packageChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.packageChipText,
                        packageSize === option.value && styles.packageChipTextActive,
                      ]}
                    >
                      {option.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TextInput
                style={styles.input}
                placeholder="Cash on delivery (AMD, optional)"
                placeholderTextColor={tokens.colors.muted}
                keyboardType="number-pad"
                value={codAmount}
                onChangeText={setCodAmount}
              />
              <TextInput
                style={[styles.input, styles.inputMultiline]}
                placeholder="Notes for the courier (optional)"
                placeholderTextColor={tokens.colors.muted}
                multiline
                value={notes}
                onChangeText={setNotes}
              />

              {error ? <Text style={styles.error}>{error}</Text> : null}

              <TouchableOpacity
                accessibilityRole="button"
                style={[styles.submitButton, busy && { opacity: 0.6 }]}
                disabled={busy}
                onPress={() => void submit()}
              >
                {busy ? (
                  <ActivityIndicator color={tokens.colors.onPrimary} />
                ) : (
                  <Text style={styles.submitButtonText}>Dispatch courier</Text>
                )}
              </TouchableOpacity>
            </>
          )}
        </ScrollView>
      </SafeAreaView>
  );
}

function LocationRow({
  styles,
  tokens,
  label,
  onChangeLabel,
  point,
  locating,
  onCapture,
  requireLabel,
}: {
  styles: ReturnType<typeof createStyles>;
  tokens: DesignTokens;
  label: string;
  onChangeLabel: (value: string) => void;
  point: Point;
  locating: boolean;
  onCapture: () => void;
  requireLabel?: boolean;
}) {
  return (
    <View style={styles.locationBlock}>
      <TextInput
        style={styles.input}
        placeholder={requireLabel ? "Drop-off address / landmark *" : "Address or landmark (optional)"}
        placeholderTextColor={tokens.colors.muted}
        value={label}
        onChangeText={onChangeLabel}
      />
      <TouchableOpacity
        accessibilityRole="button"
        style={styles.captureButton}
        onPress={onCapture}
        disabled={locating}
      >
        {locating ? (
          <ActivityIndicator size="small" color={tokens.colors.onPrimary} />
        ) : (
          <>
            <Ionicons name="locate" size={16} color={tokens.colors.onPrimary} />
            <Text style={styles.captureButtonText}>
              {point ? "Recapture GPS" : "Capture GPS"}
            </Text>
          </>
        )}
      </TouchableOpacity>
      {point ? (
        <Text style={styles.coords}>
          {point.lat.toFixed(5)}, {point.lng.toFixed(5)}
        </Text>
      ) : null}
    </View>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: tokens.colors.background },
    content: { padding: 16, paddingBottom: 48, gap: 8 },
    sectionTitle: {
      color: tokens.colors.text,
      fontSize: 13,
      fontWeight: "700",
      marginTop: 12,
      textTransform: "uppercase",
      letterSpacing: 0.5,
    },
    card: {
      alignItems: "center",
      gap: 10,
      padding: 20,
      borderRadius: 18,
      backgroundColor: tokens.colors.surface,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      marginTop: 16,
    },
    resultTitle: { color: tokens.colors.text, fontSize: 18, fontWeight: "800" },
    muted: { color: tokens.colors.muted, fontSize: 13, textAlign: "center" },
    trackingBox: {
      width: "100%",
      gap: 10,
      marginTop: 8,
      padding: 12,
      borderRadius: 12,
      backgroundColor: tokens.colors.background,
    },
    trackingUrl: { color: tokens.colors.blue, fontSize: 13, fontWeight: "600" },
    secondaryButton: {
      flex: 1,
      alignItems: "center",
      paddingVertical: 10,
      borderRadius: 10,
      backgroundColor: tokens.colors.blueSoft,
    },
    secondaryButtonText: { color: tokens.colors.blue, fontWeight: "700", fontSize: 13 },
    locationBlock: { gap: 8 },
    input: {
      backgroundColor: tokens.colors.surface,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
      color: tokens.colors.text,
      fontSize: 15,
    },
    inputMultiline: { minHeight: 70, textAlignVertical: "top" },
    captureButton: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingVertical: 12,
      borderRadius: 12,
      backgroundColor: tokens.colors.blue,
    },
    captureButtonText: { color: tokens.colors.onPrimary, fontWeight: "700" },
    coords: { color: tokens.colors.muted, fontSize: 12, textAlign: "center" },
    packageRow: { flexDirection: "row", gap: 8 },
    packageChip: {
      flex: 1,
      alignItems: "center",
      paddingVertical: 10,
      borderRadius: 10,
      backgroundColor: tokens.colors.surface,
      borderWidth: 1,
      borderColor: tokens.colors.border,
    },
    packageChipActive: { borderColor: tokens.colors.blue, backgroundColor: tokens.colors.blueSoft },
    packageChipText: { color: tokens.colors.text, fontWeight: "600" },
    packageChipTextActive: { color: tokens.colors.blue },
    error: { color: tokens.colors.danger, fontSize: 13, marginTop: 4 },
    submitButton: {
      marginTop: 16,
      alignItems: "center",
      paddingVertical: 15,
      borderRadius: 14,
      backgroundColor: tokens.colors.blue,
    },
    submitButtonText: { color: tokens.colors.onPrimary, fontWeight: "800", fontSize: 15 },
  });
