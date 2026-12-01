import { Skeleton } from "@/components/ui";
import { InlineOfflineBanner } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import { useConnectivity } from "@/services/connectivity";
import { useLanguage } from "@/services/language";
import React from "react";
import { StyleSheet, View } from "react-native";

export function CommerceOfflineBanner() {
  const { state, retry } = useConnectivity();
  const { t } = useLanguage();
  const isOffline = state === "offline";

  if (!isOffline) return null;

  return (
    <View style={{ marginBottom: 12 }}>
      <InlineOfflineBanner
        visible={isOffline}
        message={t("connectivity.offline")}
        actionLabel={t("connectivity.retry")}
        onAction={retry}
      />
    </View>
  );
}

export function StoreListSkeleton({ count = 3 }: { count?: number }) {
  return (
    <View style={styles.stack}>
      {Array.from({ length: count }).map((_, idx) => (
        <View key={idx} style={styles.storeCard}>
          <Skeleton width="100%" height={180} radius={16} />
          <View style={styles.storeBody}>
            <Skeleton width="55%" height={18} radius={6} />
            <Skeleton width="38%" height={14} radius={6} />
            <Skeleton width="46%" height={14} radius={6} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function ProductGridSkeleton({ count = 4 }: { count?: number }) {
  const tokens = useTokens();
  const rows = Math.ceil(count / 2);
  return (
    <View style={styles.stack}>
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <View key={rowIdx} style={styles.gridRow}>
          {[0, 1].map((colIdx) => (
            <View
              key={colIdx}
              style={[
                styles.gridCard,
                {
                  borderColor: tokens.colors.border,
                  backgroundColor: tokens.colors.surface,
                },
              ]}
            >
              <Skeleton width="100%" height={120} radius={12} />
              <Skeleton
                width="45%"
                height={15}
                radius={6}
                style={{ marginTop: 10 }}
              />
              <Skeleton
                width="80%"
                height={14}
                radius={6}
                style={{ marginTop: 6 }}
              />
              <Skeleton
                width="35%"
                height={12}
                radius={6}
                style={{ marginTop: 6 }}
              />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

export function StorefrontSkeleton() {
  return (
    <View style={{ flex: 1 }}>
      <Skeleton width="100%" height={220} radius={0} />
      <View style={{ paddingHorizontal: 20, paddingTop: 40, gap: 10 }}>
        <Skeleton width="60%" height={24} radius={8} />
        <Skeleton width="42%" height={14} radius={6} />
        <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
          <Skeleton width={88} height={30} radius={9999} />
          <Skeleton width={104} height={30} radius={9999} />
          <Skeleton width={96} height={30} radius={9999} />
        </View>
        <Skeleton width="100%" height={46} radius={12} style={{ marginTop: 8 }} />
        <View style={{ marginTop: 12, gap: 14 }}>
          {[0, 1, 2, 3].map((i) => (
            <View
              key={i}
              style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}
            >
              <View style={{ flex: 1, gap: 6 }}>
                <Skeleton width="65%" height={16} radius={6} />
                <Skeleton width="90%" height={13} radius={6} />
                <Skeleton width="30%" height={15} radius={6} />
              </View>
              <Skeleton width={96} height={96} radius={12} />
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 16,
  },
  storeCard: {
    marginBottom: 4,
  },
  storeBody: {
    paddingTop: 14,
    gap: 8,
  },
  gridRow: {
    flexDirection: "row",
    gap: 12,
  },
  gridCard: {
    flex: 1,
    padding: 10,
    borderRadius: 16,
    borderWidth: 1,
  },
});
