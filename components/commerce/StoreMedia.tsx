import { AppText as Text } from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import React from "react";
import {
  Image,
  StyleSheet,
  View,
  type ImageSourcePropType,
  type StyleProp,
  type ViewStyle,
} from "react-native";

export function getStoreInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (words.length === 0) return "V";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

/**
 * Strict rating rule: display "4.6 (120)" ONLY when ratingCount >= 5 and rating > 0.
 * Never render "0.0 ★" anywhere in the app.
 */
export function formatRatingDisplay(
  rating?: number | null,
  ratingCount?: number | null,
): string | null {
  if (
    typeof rating !== "number" ||
    !Number.isFinite(rating) ||
    rating <= 0 ||
    typeof ratingCount !== "number" ||
    !Number.isFinite(ratingCount) ||
    ratingCount < 5
  ) {
    return null;
  }
  return `${rating.toFixed(1)} (${Math.round(ratingCount)})`;
}

export function MonogramTile({
  name,
  size = 48,
  radius = 12,
  fontSize,
  style,
}: {
  name: string;
  size?: number;
  radius?: number;
  fontSize?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const tokens = useTokens();
  const initials = getStoreInitials(name);
  const resolvedFontSize = fontSize ?? Math.max(13, Math.round(size * 0.34));

  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: tokens.colors.surfaceMuted,
          borderWidth: 1,
          borderColor: tokens.colors.border,
          alignItems: "center",
          justifyContent: "center",
        },
        style,
      ]}
    >
      <Text
        weight="semibold"
        style={{
          fontSize: resolvedFontSize,
          lineHeight: resolvedFontSize + 4,
          color: tokens.colors.textMuted,
          letterSpacing: 0.4,
        }}
      >
        {initials}
      </Text>
    </View>
  );
}

export function StoreLogo({
  name,
  photoUrl,
  photoAsset,
  size = 48,
  style,
}: {
  name: string;
  photoUrl?: string;
  photoAsset?: ImageSourcePropType;
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const tokens = useTokens();
  const source: ImageSourcePropType | undefined = photoAsset
    ? photoAsset
    : photoUrl
      ? { uri: photoUrl }
      : undefined;

  if (!source) {
    return (
      <MonogramTile
        name={name}
        size={size}
        radius={size / 2}
        style={[
          {
            backgroundColor: tokens.colors.surface,
            borderWidth: 2,
            borderColor: tokens.colors.surface,
          },
          style,
        ]}
      />
    );
  }

  return (
    <View
      style={[
        styles.logoFrame,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: tokens.colors.surface,
          borderColor: tokens.colors.surface,
        },
        style,
      ]}
    >
      <Image
        source={source}
        resizeMode="contain"
        style={{
          width: size - 4,
          height: size - 4,
          borderRadius: (size - 4) / 2,
        }}
      />
    </View>
  );
}

export function StoreCover({
  name,
  photoUrl,
  photoAsset,
  height,
  aspectRatio,
  radius = 16,
  isOpen = true,
  opensAt,
  opensAtLabel,
  style,
}: {
  name: string;
  photoUrl?: string;
  photoAsset?: ImageSourcePropType;
  height?: number;
  aspectRatio?: number;
  radius?: number;
  isOpen?: boolean;
  opensAt?: string;
  /** Pre-formatted local label ("Opens today at 09:00"); preferred over raw ISO. */
  opensAtLabel?: string | null;
  style?: StyleProp<ViewStyle>;
}) {
  const tokens = useTokens();
  const source: ImageSourcePropType | undefined = photoAsset
    ? photoAsset
    : photoUrl
      ? { uri: photoUrl }
      : undefined;

  return (
    <View
      style={[
        styles.coverWrap,
        {
          borderRadius: radius,
          backgroundColor: tokens.colors.surfaceMuted,
          ...(height !== undefined ? { height } : {}),
          ...(aspectRatio !== undefined ? { aspectRatio } : {}),
        },
        style,
      ]}
    >
      {source ? (
        <Image
          source={source}
          resizeMode="cover"
          style={[
            StyleSheet.absoluteFill,
            !isOpen ? { opacity: 0.6 } : undefined,
          ]}
        />
      ) : (
        <View
          style={[
            styles.monogramCover,
            !isOpen ? { opacity: 0.6 } : undefined,
          ]}
        >
          <Text
            weight="bold"
            style={{
              fontSize: 32,
              lineHeight: 38,
              color: tokens.colors.textMuted,
              letterSpacing: 1,
            }}
          >
            {getStoreInitials(name)}
          </Text>
        </View>
      )}
      {!isOpen && (opensAtLabel || opensAt) ? (
        <View
          style={[
            styles.closedBadge,
            { backgroundColor: "rgba(15, 23, 42, 0.82)" },
          ]}
        >
          <Text variant="captionSmall" weight="semibold" style={{ color: "#FFFFFF" }}>
            {opensAtLabel ?? (opensAt ? `Opens at ${opensAt}` : "Closed")}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  logoFrame: {
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  coverWrap: {
    width: "100%",
    overflow: "hidden",
    justifyContent: "center",
    alignItems: "center",
  },
  monogramCover: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
  },
  closedBadge: {
    position: "absolute",
    bottom: 40,
    left: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 9999,
  },
});
