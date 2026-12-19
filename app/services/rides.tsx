import React, { useCallback, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { BookingScreen } from "@/components/booking/BookingScreen";
import { RideBookingMap } from "@/components/booking/RideBookingMap";
import { RIDE_CONFIG } from "@/components/booking/serviceConfigs";
import { AppText as Text, PrimaryButton } from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import {
  loadActiveRides,
  MAX_ACTIVE_RIDES,
  type ActiveRideEntry,
} from "@/services/activeRides";

function ActiveRidesSheet({
  rides,
  onBookAnother,
  onClose,
}: {
  rides: ActiveRideEntry[];
  onBookAnother: () => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const tokens = useTokens();
  const router = useRouter();
  const atCap = rides.length >= MAX_ACTIVE_RIDES;

  const openRide = (ride: ActiveRideEntry) => {
    selectionHaptic();
    onClose();
    router.push(`/map?orderId=${encodeURIComponent(ride.requestId)}` as never);
  };

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            { backgroundColor: tokens.colors.surface },
          ]}
        >
          <Text variant="sectionTitle" weight="bold">
            {t("ride.activeTitle")}
          </Text>
          <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            {rides.map((ride, index) => (
              <Pressable
                key={ride.requestId}
                onPress={() => openRide(ride)}
                style={({ pressed }) => [
                  styles.rideRow,
                  {
                    backgroundColor: tokens.colors.surfaceMuted,
                    borderColor: tokens.colors.border,
                    opacity: pressed ? 0.85 : 1,
                    transform: [{ scale: pressed ? 0.98 : 1 }],
                  },
                ]}
              >
                <View style={styles.rideBadge}>
                  <Text variant="label" weight="bold" style={{ color: tokens.colors.onPrimary }}>
                    {index + 1}
                  </Text>
                </View>
                <View style={styles.rideInfo}>
                  <Text variant="body" weight="semibold" numberOfLines={1}>
                    {ride.destination.description}
                  </Text>
                  <Text variant="caption" style={{ color: tokens.colors.textMuted }}>
                    {ride.origin.description}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={tokens.colors.textMuted} />
              </Pressable>
            ))}
          </ScrollView>
          {atCap ? (
            <Text variant="caption" style={{ color: tokens.colors.textMuted, textAlign: "center" }}>
              {t("ride.maxReached")}
            </Text>
          ) : (
            <PrimaryButton label={t("ride.bookAnother")} onPress={onBookAnother} />
          )}
        </View>
      </View>
    </Modal>
  );
}

export default function RidesScreen() {
  const { t } = useLanguage();
  const [rides, setRides] = useState<ActiveRideEntry[]>([]);
  const [resumeOpen, setResumeOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void loadActiveRides()
        .then((loaded) => {
          if (!active) return;
          setRides(loaded);
          if (loaded.length > 0 && !dismissed) setResumeOpen(true);
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, [dismissed]),
  );

  const bookAnother = () => {
    setResumeOpen(false);
    setDismissed(true);
  };

  return (
    <>
      <BookingScreen
        serviceConfig={RIDE_CONFIG}
        mapContent={
          <RideBookingMap
            initialCenter={{ lat: 40.1792, lng: 44.5151 }}
            lifted={false}
          />
        }
      />
      {resumeOpen && rides.length > 0 ? (
        <ActiveRidesSheet
          rides={rides}
          onBookAnother={bookAnother}
          onClose={() => {
            setResumeOpen(false);
            setDismissed(true);
          }}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 32,
    maxHeight: "70%",
    gap: 14,
  },
  list: { flexGrow: 0 },
  rideRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 10,
  },
  rideBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#2563EB",
  },
  rideInfo: { flex: 1, gap: 2 },
});
