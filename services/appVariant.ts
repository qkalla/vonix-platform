import Constants from "expo-constants";

export type AppVariant = "vonix" | "business";

const configuredVariant: unknown = Constants.expoConfig?.extra?.appVariant;

export const APP_VARIANT: AppVariant =
  configuredVariant === "business" ? "business" : "vonix";

export const IS_BUSINESS_APP = APP_VARIANT === "business";
