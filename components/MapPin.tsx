import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Image, StyleSheet, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { useAppTheme } from "@/services/theme";
import type { ServiceType } from "@/type";

const pinAssets = {
  cargoPickup: require("../assets/3d/pickup_box.png"),
  destination: require("../assets/3d/destination_flag.png"),
};

function PassengerHailingIcon() {
  return (
    <Svg width={30} height={30} viewBox="0 0 24 24">
      <Circle cx="12" cy="4.4" r="2.7" fill={Theme.brand.white} />
      <Path
        d="M12 7.4c-2.9 0-4.7 1.6-5.1 4l-.5 5.4c-.1.8.5 1.4 1.3 1.4h8.6c.8 0 1.4-.6 1.3-1.4l-.5-5.4c-.4-2.4-2.2-4-5.1-4Z"
        fill={Theme.brand.white}
      />
      <Path
        d="M15.7 10.6l4-3.9"
        stroke={Theme.brand.white}
        strokeWidth={1.9}
        strokeLinecap="round"
      />
      <Circle cx="20.1" cy="6.3" r="1.15" fill={Theme.brand.white} />
      <Path
        d="M8.3 10.9l-2.1 3.7"
        stroke={Theme.brand.white}
        strokeWidth={1.9}
        strokeLinecap="round"
      />
      <Circle cx="6" cy="15.1" r="1.15" fill={Theme.brand.white} />
      <Rect x="3.1" y="15.9" width="5.4" height="5.4" rx="1.4" fill={Theme.brand.white} />
      <Path
        d="M4.7 15.7q1.3-1.9 2.6 0"
        stroke="#0A0A0A"
        strokeWidth={1.3}
        fill="none"
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function MapPin({
  kind,
  service = "taxi",
}: {
  kind: "pickup" | "destination" | "merchant" | "home" | "stop";
  service?: ServiceType;
}) {
  const { darkMode } = useAppTheme();
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
  const pickup = kind === "pickup" || kind === "home";
  const merchant = kind === "merchant";
  const pickupIcon =
    kind === "home"
      ? "home"
      : merchant
        ? "restaurant"
        : service === "moped"
          ? "bicycle"
          : service === "cargo"
            ? "cube"
            : "car";
  if (kind === "pickup" || kind === "destination") {
    if (kind === "pickup" && service !== "cargo") {
      return (
        <View
          accessible
          accessibilityLabel="Pickup location"
          style={styles.pin}
        >
          <View
            style={[
              styles.pickupBadge,
              darkMode && styles.darkMarkerOutline,
            ]}
          >
            <PassengerHailingIcon />
          </View>
          <View style={[styles.tip, styles.pickupTip]} />
          <View style={styles.anchor} />
        </View>
      );
    }
    const source =
      kind === "destination"
        ? pinAssets.destination
        : pinAssets.cargoPickup;
    return (
      <View
        accessible
        accessibilityLabel={pickup ? "Pickup location" : "Destination"}
        style={styles.pin}
      >
        <Image
          source={source}
          resizeMode="contain"
          style={styles.pinImage}
        />
        <View style={styles.anchor} />
      </View>
    );
  }
  if (kind === "stop") {
    return (
      <View
        accessible
        accessibilityLabel="Intermediate stop"
        style={styles.pin}
      >
        <View
          style={[
            styles.stopBadge,
            darkMode && styles.darkMarkerOutline,
          ]}
        />
        <View style={styles.anchor} />
      </View>
    );
  }
  return (
    <View
      accessible
      accessibilityLabel={pickup ? "Pickup location" : "Destination"}
      style={styles.pin}
    >
      {pickup || merchant ? (
        <>
          <View
            style={[
              styles.pickupBadge,
              darkMode && styles.darkMarkerOutline,
              merchant && styles.merchantBadge,
              !merchant && service === "cargo" && styles.cargoBadge,
            ]}
          >
            <Ionicons name={pickupIcon} size={22} color={Theme.brand.white} />
          </View>
          <View style={[styles.tip, styles.pickupTip]} />
          <View style={styles.anchor} />
        </>
      ) : (
        <View style={styles.arrivalFlag}>
          <View style={styles.flagPole} />
          <View style={[styles.flag, darkMode && styles.darkMarkerOutline]}>
            {Array.from({ length: 12 }, (_, index) => (
              <View
                key={index}
                style={[
                  styles.checker,
                  Math.floor(index / 4) % 2 === index % 2
                    ? styles.checkerLight
                    : styles.checkerDark,
                ]}
              />
            ))}
          </View>
          <View style={styles.flagBase} />
        </View>
      )}
    </View>
  );
}

const createStyles = (colors: ThemePalette) => StyleSheet.create({
  pin: {
    position: "relative",
    width: 54,
    height: 62,
    alignItems: "center",
    justifyContent: "flex-start",
  },
  pinImage: {
    width: 46,
    height: 46,
    marginTop: 8,
  },
  stopBadge: {
    width: 18,
    height: 18,
    marginTop: 12,
    borderRadius: Theme.radii.pill,
    borderWidth: 2,
    borderColor: Theme.brand.white,
    backgroundColor: colors.blue,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
    elevation: 4,
  },
  pickupBadge: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.pill,
    borderWidth: 2,
    borderColor: Theme.brand.white,
    backgroundColor: colors.blue,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 5,
    elevation: 5,
  },
  darkMarkerOutline: { borderColor: "#FFFFFF" },
  cargoBadge: { backgroundColor: colors.burgundy },
  merchantBadge: { backgroundColor: Theme.brand.blue },
  arrivalFlag: {
    position: "absolute",
    top: 1,
    left: 8,
    width: 38,
    height: 58,
  },
  flagPole: {
    position: "absolute",
    top: 0,
    left: 3,
    width: 3,
    height: 53,
    borderRadius: 2,
    backgroundColor: Theme.brand.white,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.45,
    shadowRadius: 2,
    elevation: 3,
  },
  flag: {
    position: "absolute",
    top: 3,
    left: 5,
    width: 30,
    height: 24,
    flexDirection: "row",
    flexWrap: "wrap",
    overflow: "hidden",
    borderTopRightRadius: 4,
    borderBottomRightRadius: 4,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.9)",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 3,
    elevation: 3,
  },
  checker: { width: "25%", height: "33.333%" },
  checkerLight: { backgroundColor: Theme.brand.white },
  checkerDark: { backgroundColor: "#0A0A0A" },
  tip: {
    width: 0,
    height: 0,
    marginTop: -1,
    borderLeftWidth: 5,
    borderRightWidth: 5,
    borderTopWidth: 7,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
  },
  pickupTip: { borderTopColor: colors.blue },
  anchor: {
    width: 4,
    height: 4,
    marginTop: -2,
    borderRadius: Theme.radii.pill,
    backgroundColor: Theme.brand.white,
  },
  flagBase: {
    position: "absolute",
    bottom: 1,
    left: 0,
    width: 10,
    height: 3,
    borderRadius: 2,
    backgroundColor: Theme.brand.white,
  },
});
