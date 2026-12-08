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
  ? "./assets/images/business-splash-light.png"
  : "./assets/images/vonix-splash-light.png";
const darkSplashImage = isBusiness
  ? "./assets/images/business-splash-dark.png"
  : "./assets/images/vonix-splash-dark.png";

// EAS projects are per-app: the customer and business apps have different
// bundle identifiers and must not share an update channel.
const VONIX_EAS_PROJECT_ID = "822e5f1f-7088-4e3d-b4c3-ec46bfdcbdec";
const BUSINESS_EAS_PROJECT_ID = "77bda8d4-e749-4ea1-aab9-946d903b0dbe";

module.exports = {
  ...baseConfig,
  owner: "vonixllc",
  name: isBusiness ? "Vonix Business" : "Vonix",
  // Bare workflow (ios/ + android/ checked in) does not support runtime
  // version policies — expo-updates throws at launch otherwise. Keep it a
  // static string matching the app version.
  runtimeVersion: "1.0.0",
  updates: {
    url: `https://u.expo.dev/${isBusiness ? BUSINESS_EAS_PROJECT_ID : VONIX_EAS_PROJECT_ID}`,
    fallbackToCacheTimeout: 0,
  },
  slug: isBusiness ? "vonix-business" : baseConfig.slug,
  icon: isBusiness
    ? "./assets/images/business-app-icon.png"
    : "./assets/images/logo.jpg",
  splash: {
    ...baseConfig.splash,
    image: splashImage,
    backgroundColor: isBusiness ? "#DEEDFA" : "#FFFFFF",
    dark: {
      ...baseConfig.splash.dark,
      image: darkSplashImage,
      backgroundColor: isBusiness ? "#0C305C" : "#0B0F17",
    },
  },
  scheme: isBusiness ? "vonix-business" : "vonix",
  ios: {
    ...baseConfig.ios,
    infoPlist: {
      ...baseConfig.ios?.infoPlist,
      NSPhotoLibraryUsageDescription: isBusiness
        ? "Vonix Business accesses your photo library so you can upload business, menu, product, and verification photos."
        : "Vonix accesses your photo library so you can attach support and verification photos.",
      NSPhotoLibraryAddUsageDescription: isBusiness
        ? "Vonix Business can save photos to your photo library when you choose to export them."
        : "Vonix can save photos to your photo library when you choose to export them.",
    },
    ...(isBusiness
      ? {
          googleServicesFile: "./firebase/GoogleService-Info.plist",
        }
      : {}),
    bundleIdentifier: isBusiness ? "live.vonixride.business" : "live.vonixride.app",
  },
  android: {
    ...baseConfig.android,
    package: isBusiness ? "live.vonixride.business" : "live.vonixride.app",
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
        backgroundColor: isBusiness ? "#DEEDFA" : "#FFFFFF",
        dark: {
          image: darkSplashImage,
          backgroundColor: isBusiness ? "#0C305C" : "#0B0F17",
        },
      },
    ],
    ["expo-audio", { recordAudioAndroid: false, microphonePermission: false, enableBackgroundPlayback: false }],
    "expo-video",
    "expo-web-browser",
  ],
  extra: {
    ...baseConfig.extra,
    appVariant: variant,
    google: {
      iosClientId:
        process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim() ?? "",
    },
    eas: isBusiness
      ? BUSINESS_EAS_PROJECT_ID
        ? { projectId: BUSINESS_EAS_PROJECT_ID }
        : {}
      : baseConfig.extra?.eas,
  },
};
