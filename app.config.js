const { expo: baseConfig } = require("./app.json");

const variant = process.env.APP_VARIANT ?? process.env.VONIX_APP_VARIANT ?? "vonix";
if (variant !== "vonix" && variant !== "business") {
  throw new Error(
    `Unsupported app variant "${variant}". Use "vonix" or "business".`,
  );
}

const isBusiness = variant === "business";
const isDevelopmentBuild = ["business-development", "vonix-development"].includes(
  process.env.EAS_BUILD_PROFILE ?? "",
);
const isBusinessStandaloneBuild =
  isBusiness && process.env.VONIX_STANDALONE_BUILD === "1";
if (isBusinessStandaloneBuild) {
  const apiValue = process.env.EXPO_PUBLIC_API_BASE_URL?.trim();
  let apiUrl;
  try {
    apiUrl = new URL(apiValue);
  } catch {
    throw new Error(
      "Business Release requires EXPO_PUBLIC_API_BASE_URL to be a valid public HTTPS API origin.",
    );
  }
  if (
    apiUrl.protocol !== "https:" ||
    apiUrl.username ||
    apiUrl.password ||
    apiUrl.search ||
    apiUrl.hash ||
    ["localhost", "127.0.0.1", "0.0.0.0"].includes(apiUrl.hostname)
  ) {
    throw new Error(
      "Business Release requires EXPO_PUBLIC_API_BASE_URL to use HTTPS and be reachable from the iPhone; local HTTP addresses cannot deliver OTPs in a standalone iOS app.",
    );
  }
}
const omitDevClientPlugin =
  isBusinessStandaloneBuild ||
  (Boolean(process.env.EAS_BUILD_PROFILE) && !isDevelopmentBuild);
const plugins = (baseConfig.plugins ?? []).filter((plugin) => {
  const pluginName = Array.isArray(plugin) ? plugin[0] : plugin;
  return !(
    typeof pluginName === "string" &&
    (omitDevClientPlugin && pluginName === "expo-dev-client")
  );
});
const splashImage = isBusiness
  ? "./assets/images/logobuss.jpg"
  : "./assets/images/vonix-splash-light.png";
const darkSplashImage = isBusiness
  ? "./assets/images/logobuss.jpg"
  : "./assets/images/vonix-splash-dark.png";

module.exports = {
  ...baseConfig,
  name: isBusiness ? "Vonix Business" : "Vonix",
  slug: isBusiness ? "vonix-business" : baseConfig.slug,
  icon: isBusiness
    ? "./assets/images/logobuss.jpg"
    : "./assets/images/logo.jpg",
  splash: {
    ...baseConfig.splash,
    image: splashImage,
    backgroundColor: "#F8F9FA",
    dark: {
      ...baseConfig.splash.dark,
      image: darkSplashImage,
      backgroundColor: "#0A0A0C",
    },
  },
  scheme: isBusiness ? "vonix-business" : "vonix",
  ...(isBusiness
    ? {
        updates: {
          ...(baseConfig.updates ?? {}),
          fallbackToCacheTimeout: 0,
        },
      }
    : {}),
  ios: {
    ...baseConfig.ios,
    ...(isBusiness
      ? {
          googleServicesFile: "./firebase/GoogleService-Info.plist",
        }
      : {}),
    bundleIdentifier: isBusiness ? "com.vonix.business" : "com.vonix.app",
  },
  android: {
    ...baseConfig.android,
    package: isBusiness ? "com.vonix.business" : "com.vonix.app",
  },
  plugins: [
    ...plugins,
    "@react-native-community/datetimepicker",
    [
      "expo-splash-screen",
      {
        image: splashImage,
        imageWidth: 240,
        resizeMode: "contain",
        backgroundColor: "#F8F9FA",
        dark: {
          image: darkSplashImage,
          backgroundColor: "#0A0A0C",
        },
      },
    ],
    ["expo-audio", { recordAudioAndroid: false, microphonePermission: false, enableBackgroundPlayback: false }],
  ],
  extra: {
    ...baseConfig.extra,
    appVariant: variant,
  },
};
