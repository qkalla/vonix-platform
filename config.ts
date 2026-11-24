import Constants from "expo-constants";

// Vonix environment configuration.
// Expo loads .env automatically; EXPO_PUBLIC_* vars are inlined at build time.
function resolveDevelopmentHost(hostUri: string | undefined): string | undefined {
  if (!hostUri) return undefined;
  try {
    const hostname = new URL(`http://${hostUri}`).hostname;
    return hostname && hostname !== "localhost" ? hostname : undefined;
  } catch {
    return undefined;
  }
}

export function resolveDeviceLocalhost(
  value: string,
  hostUri: string | undefined,
  isDevelopment: boolean,
): string {
  if (!isDevelopment) return value;
  const developmentHost = resolveDevelopmentHost(hostUri);
  if (!developmentHost) return value;

  let endpoint: URL;
  try {
    endpoint = new URL(value);
  } catch {
    return value;
  }
  if (
    endpoint.hostname !== "localhost" &&
    endpoint.hostname !== "127.0.0.1" &&
    endpoint.hostname !== "[::1]"
  ) {
    return value;
  }
  endpoint.hostname = developmentHost;
  return endpoint.toString().replace(/\/+$/, "");
}

export function resolveReleaseEndpoint(
  configured: string | undefined,
  productionDefault: string,
  secureProtocol: "https:" | "wss:",
  service: string,
): string {
  if (!configured) return productionDefault;
  let endpoint: URL;
  try {
    endpoint = new URL(configured);
  } catch {
    return configured;
  }
  if (endpoint.protocol === secureProtocol) return configured;
  console.warn(
    `Ignoring the non-secure ${service} endpoint in a Release build; using the configured production endpoint.`,
  );
  return productionDefault;
}

const expoHostUri = Constants.expoConfig?.hostUri;
const configuredApiBase =
  process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/+$/, "") ||
  (__DEV__ ? "http://localhost:4000" : "");
const PRODUCTION_API_BASE = "https://vonix-platform.onrender.com";
const configuredWsBase = process.env.EXPO_PUBLIC_WS_BASE_URL?.trim();
const PRODUCTION_WS_BASE = "wss://vonix-platform.onrender.com";
export const API_BASE_URL = resolveDeviceLocalhost(
  __DEV__
    ? configuredApiBase
    : resolveReleaseEndpoint(
        configuredApiBase,
        PRODUCTION_API_BASE,
        "https:",
        "API",
      ),
  expoHostUri,
  __DEV__,
).replace(/\/v1$/i, "");
export const WS_BASE_URL = resolveDeviceLocalhost(
  __DEV__
    ? configuredWsBase || "ws://localhost:4000"
    : resolveReleaseEndpoint(
        configuredWsBase,
        PRODUCTION_WS_BASE,
        "wss:",
        "WebSocket",
      ),
  expoHostUri,
  __DEV__,
);

export function getApiBaseUrl(service: string): string {
  if (!API_BASE_URL) {
    throw new Error(`${service} requires EXPO_PUBLIC_API_BASE_URL.`);
  }
  let endpoint: URL;
  try {
    endpoint = new URL(API_BASE_URL);
  } catch {
    throw new Error(`${service} API URL must be a valid URL.`);
  }
  if (
    (endpoint.protocol !== "https:" &&
      !(endpoint.protocol === "http:" && __DEV__)) ||
    endpoint.username ||
    endpoint.password
  ) {
    throw new Error(`${service} API must use HTTPS and must not include credentials.`);
  }
  if (endpoint.search || endpoint.hash) {
    throw new Error(`${service} API URL must not include a query or fragment.`);
  }
  return endpoint.toString().replace(/\/+$/, "");
}

export type MapRoutingService = "taxi" | "moped" | "cargo";

const DEFAULT_OSRM_ENDPOINT = "https://router.project-osrm.org/route/v1/driving";
const ROUTING_ENDPOINTS: Record<MapRoutingService, string> = {
  taxi:
    process.env.EXPO_PUBLIC_OSRM_TAXI_URL?.trim() || DEFAULT_OSRM_ENDPOINT,
  moped:
    process.env.EXPO_PUBLIC_OSRM_MOPED_URL?.trim() || DEFAULT_OSRM_ENDPOINT,
  cargo:
    process.env.EXPO_PUBLIC_OSRM_CARGO_URL?.trim() || DEFAULT_OSRM_ENDPOINT,
};

export function getOSRMEndpoint(service: MapRoutingService): string | null {
  const value = ROUTING_ENDPOINTS[service];
  if (!value) return null;

  let endpoint: URL;
  try {
    endpoint = new URL(value);
  } catch {
    throw new Error(`The ${service} OSRM endpoint must be a valid URL.`);
  }

  if (
    endpoint.protocol !== "https:" &&
    !(endpoint.protocol === "http:" && __DEV__)
  ) {
    throw new Error(`The ${service} OSRM endpoint must use HTTPS.`);
  }

  if (endpoint.search || endpoint.hash) {
    throw new Error(
      `The ${service} OSRM endpoint must not include a query or fragment.`,
    );
  }
  if (!/\/route\/v1\/[a-z0-9_-]+\/?$/i.test(endpoint.pathname)) {
    throw new Error(
      `The ${service} OSRM endpoint must end with /route/v1/<profile>.`,
    );
  }
  return endpoint.toString().replace(/\/$/, "");
}