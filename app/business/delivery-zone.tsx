import { AppText as Text, PrimaryButton, SecondaryButton, Chip } from "@/components/ui";
import { TopBar } from "@/components/ui";
import { VonixMap } from "@/components/map/VonixMap";
import { useTokens } from "@/components/ui/useTokens";
import { useUiText } from "@/components/ui/i18n";
import { selectionHaptic, impactHaptic, ImpactFeedbackStyle } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";
import {
  fetchDeliveryZone,
  fetchStoreProfile,
  updateDeliveryZone,
  type DeliveryFeeTier,
  type MerchantDeliveryZone,
} from "@/services/storeProfile";
import { Ionicons } from "@expo/vector-icons";
import {
  GeoJSONSource,
  Layer,
  ViewAnnotation,
  type CameraRef,
} from "@maplibre/maplibre-react-native";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Coordinate } from "@/type";

const RADIUS_MIN_KM = 1;
const RADIUS_MAX_KM = 25;

/** Circle polygon approximation for the live shaded radius overlay. */
function circlePolygon(
  center: Coordinate,
  radiusKm: number,
  steps = 64,
): [number, number][][] {
  const latDelta = radiusKm / 111.32;
  const lngDelta = radiusKm / (111.32 * Math.cos((center.lat * Math.PI) / 180));
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    ring.push([
      center.lng + lngDelta * Math.cos(angle),
      center.lat + latDelta * Math.sin(angle),
    ]);
  }
  return [ring];
}

export default function DeliveryZoneEditorScreen() {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const { tt } = useUiText();
  const styles = createStyles(tokens);
  const cameraRef = useRef<CameraRef>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [zone, setZone] = useState<MerchantDeliveryZone | null>(null);
  const [radiusKm, setRadiusKm] = useState(5);
  const [polygon, setPolygon] = useState<[number, number][][] | null>(null);
  const [mode, setMode] = useState<"radius" | "polygon">("radius");
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [tiers, setTiers] = useState<DeliveryFeeTier[]>([]);
  const [savedFlash, setSavedFlash] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const profile = await fetchStoreProfile();
      setBranches(profile.branches.map((b) => ({ id: b.id, name: b.name })));
      const resolvedBranchId = branchId ?? profile.branches[0]?.id ?? null;
      setBranchId(resolvedBranchId);
      const resolved = await fetchDeliveryZone(resolvedBranchId);
      setZone(resolved);
      setRadiusKm(
        Math.min(RADIUS_MAX_KM, Math.max(RADIUS_MIN_KM, resolved.deliveryRadiusKm)),
      );
      setPolygon(resolved.deliveryZonePolygon?.coordinates ?? null);
      setTiers(resolved.deliveryFeeTiers ?? []);
      if (resolved.deliveryZonePolygon?.coordinates?.length) setMode("polygon");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the delivery zone.");
    } finally {
      setLoading(false);
    }
    // branchId is intentionally excluded: load() sets it on first run only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const center: Coordinate = zone?.center ?? { lat: 40.1792, lng: 44.4991 };

  const radiusGeoJson = useMemo(
    () => ({
      type: "FeatureCollection" as const,
      features: [
        {
          type: "Feature" as const,
          properties: {},
          geometry: {
            type: "Polygon" as const,
            coordinates: circlePolygon(center, radiusKm),
          },
        },
      ],
    }),
    [center, radiusKm],
  );

  const polygonGeoJson = useMemo(() => {
    if (!polygon || polygon.length === 0) {
      return { type: "FeatureCollection" as const, features: [] };
    }
    return {
      type: "FeatureCollection" as const,
      features: [
        {
          type: "Feature" as const,
          properties: {},
          geometry: { type: "Polygon" as const, coordinates: polygon },
        },
      ],
    };
  }, [polygon]);

  const handleMapPress = useCallback(
    (coordinate: Coordinate) => {
      if (mode !== "polygon" || !zone) return;
      impactHaptic(ImpactFeedbackStyle.Light);
      const point: [number, number] = [coordinate.lng, coordinate.lat];
      setPolygon((current) => {
        const ring = current?.[0] ? [...current[0]] : [];
        // Drop the closing duplicate if present, append, then re-close.
        if (ring.length > 1) {
          const first = ring[0]!;
          const last = ring[ring.length - 1]!;
          if (first[0] === last[0] && first[1] === last[1]) ring.pop();
        }
        ring.push(point);
        if (ring.length >= 3) ring.push([...ring[0]!] as [number, number]);
        return [ring];
      });
    },
    [mode, zone],
  );

  const undoLastVertex = useCallback(() => {
    selectionHaptic();
    setPolygon((current) => {
      if (!current?.[0]) return current;
      const ring = [...current[0]];
      const first = ring[0];
      const last = ring[ring.length - 1];
      const closed = first && last && first[0] === last[0] && first[1] === last[1];
      if (closed) ring.pop();
      ring.pop();
      if (ring.length < 3) return ring.length ? [ring] : null;
      ring.push([...ring[0]!] as [number, number]);
      return [ring];
    });
  }, []);

  const save = useCallback(async () => {
    try {
      setSaving(true);
      setError(null);
      await updateDeliveryZone({
        branchId,
        deliveryRadiusKm: radiusKm,
        deliveryZonePolygon:
          mode === "polygon" && polygon && polygon[0] && polygon[0].length >= 4
            ? { type: "Polygon", coordinates: polygon }
            : null,
        deliveryFeeTiers: tiers.length ? tiers : null,
      });
      selectionHaptic();
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2200);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the delivery zone.");
    } finally {
      setSaving(false);
    }
  }, [branchId, radiusKm, mode, polygon, tiers]);

  const addTier = useCallback(() => {
    selectionHaptic();
    setTiers((current) => {
      const last = current[current.length - 1];
      const nextMax = Math.min(50, (last?.maxKm ?? 2) + 2);
      return [...current, { maxKm: nextMax, feeAmd: last?.feeAmd ?? 500 }];
    });
  }, []);

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title={tt("business.deliveryZone", "Delivery zone")} fallbackRoute="/(tabs)/more" />

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={tokens.colors.textMuted} />
          <Text style={{ color: tokens.colors.textMuted, marginTop: 10 }}>
            {tt("business.loadingZone", "Loading delivery zone…")}
          </Text>
        </View>
      ) : error && !zone ? (
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={32} color={tokens.colors.danger} />
          <Text style={{ color: tokens.colors.danger, marginTop: 8, textAlign: "center" }}>
            {error}
          </Text>
          <SecondaryButton label={tt("connectivity.retry", "Retry")} onPress={() => void load()} />
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          <View style={styles.mapWrap}>
            <VonixMap
              cameraRef={cameraRef}
              darkMode={darkMode}
              initialCenter={center}
              initialZoom={13}
              onPress={handleMapPress}
              style={StyleSheet.absoluteFill}
            >
              <GeoJSONSource
                id="zone-radius"
                data={radiusGeoJson as never}
              >
                <Layer
                  id="zone-radius-fill"
                  type="fill"
                  paint={{ "fill-color": tokens.colors.routeIndigo, "fill-opacity": 0.14 }}
                />
                <Layer
                  id="zone-radius-line"
                  type="line"
                  paint={{ "line-color": tokens.colors.routeIndigo, "line-width": 1.5 }}
                />
              </GeoJSONSource>
              <GeoJSONSource id="zone-polygon" data={polygonGeoJson as never}>
                <Layer
                  id="zone-polygon-fill"
                  type="fill"
                  paint={{ "fill-color": "#22C55E", "fill-opacity": 0.18 }}
                />
                <Layer
                  id="zone-polygon-line"
                  type="line"
                  paint={{ "line-color": "#16A34A", "line-width": 2 }}
                />
              </GeoJSONSource>
              <ViewAnnotation id="store-pin" lngLat={[center.lng, center.lat]}>
                <View style={[styles.storePin, { backgroundColor: tokens.colors.blue }]}>
                  <Ionicons name="storefront" size={16} color="#FFFFFF" />
                </View>
              </ViewAnnotation>
            </VonixMap>
          </View>

          <ScrollView
            style={[styles.panel, { backgroundColor: tokens.colors.surface }]}
            contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 28 }}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={[styles.title, { color: tokens.colors.text }]} numberOfLines={1}>
              {zone?.name ?? tt("business.myStore", "My store")}
            </Text>
            <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }} numberOfLines={1}>
              {zone?.address ?? ""}
            </Text>

            {branches.length > 1 ? (
              <View style={styles.chipRow}>
                {branches.map((branch) => (
                  <Chip
                    key={branch.id}
                    label={branch.name}
                    selected={branchId === branch.id}
                    onPress={() => {
                      selectionHaptic();
                      setBranchId(branch.id);
                      void fetchDeliveryZone(branch.id).then((z) => {
                        setZone(z);
                        setRadiusKm(
                          Math.min(RADIUS_MAX_KM, Math.max(RADIUS_MIN_KM, z.deliveryRadiusKm)),
                        );
                        setPolygon(z.deliveryZonePolygon?.coordinates ?? null);
                        setTiers(z.deliveryFeeTiers ?? []);
                      }).catch(() => undefined);
                    }}
                  />
                ))}
              </View>
            ) : null}

            <View style={styles.modeRow}>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => {
                  selectionHaptic();
                  setMode("radius");
                }}
                style={[
                  styles.modeBtn,
                  {
                    backgroundColor: mode === "radius" ? tokens.colors.blue : tokens.colors.surfaceMuted,
                  },
                ]}
              >
                <Ionicons
                  name="ellipse-outline"
                  size={16}
                  color={mode === "radius" ? "#FFFFFF" : tokens.colors.text}
                />
                <Text
                  style={{
                    color: mode === "radius" ? "#FFFFFF" : tokens.colors.text,
                    fontWeight: "600",
                    fontSize: 13,
                  }}
                >
                  {tt("business.radius", "Radius")}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => {
                  selectionHaptic();
                  setMode("polygon");
                }}
                style={[
                  styles.modeBtn,
                  {
                    backgroundColor: mode === "polygon" ? tokens.colors.success : tokens.colors.surfaceMuted,
                  },
                ]}
              >
                <Ionicons
                  name="shapes-outline"
                  size={16}
                  color={mode === "polygon" ? "#FFFFFF" : tokens.colors.text}
                />
                <Text
                  style={{
                    color: mode === "polygon" ? "#FFFFFF" : tokens.colors.text,
                    fontWeight: "600",
                    fontSize: 13,
                  }}
                >
                  {tt("business.polygon", "Draw zone")}
                </Text>
              </TouchableOpacity>
            </View>

            {mode === "radius" ? (
              <View style={{ gap: 10 }}>
                <View style={styles.stepperRow}>
                  <Text style={{ color: tokens.colors.text, fontWeight: "600" }}>
                    {tt("business.deliveryRadius", "Delivery radius")}
                  </Text>
                  <Text style={{ color: tokens.colors.textMuted, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
                    {radiusKm.toFixed(1)} km
                  </Text>
                </View>
                <View style={styles.stepperControls}>
                  <RoundStepper
                    icon="remove"
                    onPress={() => {
                      selectionHaptic();
                      setRadiusKm((v) => Math.max(RADIUS_MIN_KM, Math.round((v - 0.5) * 10) / 10));
                    }}
                    tokens={tokens}
                  />
                  <View style={[styles.sliderTrack, { backgroundColor: tokens.colors.surfaceMuted }]}>
                    <View
                      style={[
                        styles.sliderFill,
                        {
                          backgroundColor: tokens.colors.blue,
                          width: `${((radiusKm - RADIUS_MIN_KM) / (RADIUS_MAX_KM - RADIUS_MIN_KM)) * 100}%`,
                        },
                      ]}
                    />
                  </View>
                  <RoundStepper
                    icon="add"
                    onPress={() => {
                      selectionHaptic();
                      setRadiusKm((v) => Math.min(RADIUS_MAX_KM, Math.round((v + 0.5) * 10) / 10));
                    }}
                    tokens={tokens}
                  />
                </View>
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                  {tt(
                    "business.polygonHint",
                    "Tap the map to add zone corners. Use at least 3 points to form an area.",
                  )}
                </Text>
                <View style={styles.stepperRow}>
                  <Text style={{ color: tokens.colors.text, fontWeight: "600" }}>
                    {tt("business.vertices", "Corners")}
                  </Text>
                  <Text style={{ color: tokens.colors.textMuted, fontWeight: "700" }}>
                    {polygon?.[0] ? Math.max(0, polygon[0].length - 1) : 0}
                  </Text>
                  <TouchableOpacity onPress={undoLastVertex} accessibilityRole="button">
                    <Text style={{ color: tokens.colors.danger, fontWeight: "600" }}>
                      {tt("business.undoVertex", "Undo")}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <View style={{ gap: 8 }}>
              <View style={styles.stepperRow}>
                <Text style={{ color: tokens.colors.text, fontWeight: "600" }}>
                  {tt("business.feeTiers", "Distance fee tiers")}
                </Text>
                <TouchableOpacity onPress={addTier} accessibilityRole="button">
                  <Text style={{ color: tokens.colors.textMuted, fontWeight: "600" }}>
                    {tt("business.addTier", "+ Add")}
                  </Text>
                </TouchableOpacity>
              </View>
              {tiers.length === 0 ? (
                <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                  {tt("business.noTiers", "Optional. Add 0–3 km, 3–6 km, 6–10 km bands.")}
                </Text>
              ) : (
                tiers.map((tier, index) => (
                  <View key={index} style={styles.tierRow}>
                    <TierEditor
                      maxKm={tier.maxKm}
                      feeAmd={tier.feeAmd}
                      tokens={tokens}
                      onChangeKm={(km) =>
                        setTiers((current) =>
                          current.map((t, i) => (i === index ? { ...t, maxKm: km } : t)),
                        )
                      }
                      onChangeFee={(fee) =>
                        setTiers((current) =>
                          current.map((t, i) => (i === index ? { ...t, feeAmd: fee } : t)),
                        )
                      }
                      onRemove={() =>
                        setTiers((current) => current.filter((_, i) => i !== index))
                      }
                    />
                  </View>
                ))
              )}
            </View>

            {error ? (
              <Text style={{ color: tokens.colors.danger, fontSize: 13 }}>{error}</Text>
            ) : null}
            {savedFlash ? (
              <View style={styles.savedPill}>
                <Ionicons name="checkmark-circle" size={16} color={tokens.colors.success} />
                <Text style={{ color: tokens.colors.success, fontWeight: "600", fontSize: 13 }}>
                  {tt("business.zoneSaved", "Delivery zone saved")}
                </Text>
              </View>
            ) : null}

            <PrimaryButton
              label={saving ? tt("business.saving", "Saving…") : tt("business.saveZone", "Save delivery zone")}
              loading={saving}
              onPress={() => void save()}
            />
          </ScrollView>
        </View>
      )}
    </SafeAreaView>
  );
}

function RoundStepper({
  icon,
  onPress,
  tokens,
}: {
  icon: "add" | "remove";
  onPress: () => void;
  tokens: ReturnType<typeof useTokens>;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={onPress}
      style={[styles_static.stepper, { backgroundColor: tokens.colors.surfaceMuted }]}
    >
      <Ionicons name={icon} size={18} color={tokens.colors.text} />
    </TouchableOpacity>
  );
}

function TierEditor({
  maxKm,
  feeAmd,
  tokens,
  onChangeKm,
  onChangeFee,
  onRemove,
}: {
  maxKm: number;
  feeAmd: number;
  tokens: ReturnType<typeof useTokens>;
  onChangeKm: (km: number) => void;
  onChangeFee: (fee: number) => void;
  onRemove: () => void;
}) {
  return (
    <View style={[stylesRow.tier, { borderColor: tokens.colors.border }]}>
      <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>≤</Text>
      <MiniStepper
        value={`${maxKm} km`}
        tokens={tokens}
        onDecrement={() => onChangeKm(Math.max(1, maxKm - 1))}
        onIncrement={() => onChangeKm(Math.min(50, maxKm + 1))}
      />
      <View style={{ flex: 1 }} />
      <MiniStepper
        value={`${feeAmd.toLocaleString()} ֏`}
        tokens={tokens}
        onDecrement={() => onChangeFee(Math.max(0, feeAmd - 100))}
        onIncrement={() => onChangeFee(Math.min(100_000, feeAmd + 100))}
      />
      <TouchableOpacity onPress={onRemove} accessibilityRole="button">
        <Ionicons name="close-circle" size={20} color={tokens.colors.textMuted} />
      </TouchableOpacity>
    </View>
  );
}

function MiniStepper({
  value,
  tokens,
  onDecrement,
  onIncrement,
}: {
  value: string;
  tokens: ReturnType<typeof useTokens>;
  onDecrement: () => void;
  onIncrement: () => void;
}) {
  return (
    <View style={stylesRow.miniStepper}>
      <TouchableOpacity onPress={onDecrement} accessibilityRole="button" hitSlop={6}>
        <Ionicons name="remove" size={14} color={tokens.colors.textMuted} />
      </TouchableOpacity>
      <Text
        style={{
          color: tokens.colors.text,
          fontWeight: "600",
          fontVariant: ["tabular-nums"],
          minWidth: 56,
          textAlign: "center",
        }}
      >
        {value}
      </Text>
      <TouchableOpacity onPress={onIncrement} accessibilityRole="button" hitSlop={6}>
        <Ionicons name="add" size={14} color={tokens.colors.textMuted} />
      </TouchableOpacity>
    </View>
  );
}

const styles_static = StyleSheet.create({
  stepper: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
});

const stylesRow = StyleSheet.create({
  tier: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  miniStepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
});

const createStyles = (tokens: ReturnType<typeof useTokens>) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: tokens.colors.background },
    center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 },
    mapWrap: { height: 300 },
    panel: {
      flex: 1,
      marginTop: -20,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
    },
    storePin: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 2,
      borderColor: "#FFFFFF",
    },
    title: { fontSize: 18, fontWeight: "700" },
    chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    modeRow: { flexDirection: "row", gap: 8 },
    modeBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      flex: 1,
      paddingVertical: 10,
      borderRadius: 12,
    },
    stepperRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    stepperControls: { flexDirection: "row", alignItems: "center", gap: 10 },
    sliderTrack: { flex: 1, height: 6, borderRadius: 3, overflow: "hidden" },
    sliderFill: { height: 6, borderRadius: 3 },
    tierRow: {},
    savedPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
  });
