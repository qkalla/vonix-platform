import AsyncStorage from "@react-native-async-storage/async-storage";
import type { PartnerRole } from "@/services/partnerOnboarding";

const DEMO_SESSION_KEY = "vonix.business.demo.session";
const LEGACY_DEMO_STATE_KEY = "vonix.business.demo.state";

export type DemoPartnerRole = Extract<
  PartnerRole,
  | "ride_driver"
  | "cargo_driver"
  | "moped_courier"
  | "restaurant"
  | "retail_shop"
  | "grocery_store"
>;

const demoRoles: readonly DemoPartnerRole[] = [
  "ride_driver",
  "cargo_driver",
  "moped_courier",
  "restaurant",
  "retail_shop",
  "grocery_store",
];

function isDemoRole(value: string): value is DemoPartnerRole {
  return demoRoles.includes(value as DemoPartnerRole);
}

export async function activateBusinessDemo(role: DemoPartnerRole): Promise<void> {
  await Promise.all([
    AsyncStorage.removeItem(LEGACY_DEMO_STATE_KEY),
    AsyncStorage.setItem(
      DEMO_SESSION_KEY,
      JSON.stringify({ enabled: true, role }),
    ),
  ]);
}

export async function deactivateBusinessDemo(): Promise<void> {
  await Promise.all([
    AsyncStorage.removeItem(DEMO_SESSION_KEY),
    AsyncStorage.removeItem(LEGACY_DEMO_STATE_KEY),
  ]);
}

export async function isBusinessDemoMode(): Promise<boolean> {
  return (await getBusinessDemoRole()) !== null;
}

export async function getBusinessDemoRole(): Promise<DemoPartnerRole | null> {
  const saved = await AsyncStorage.getItem(DEMO_SESSION_KEY);
  if (!saved) return null;
  const value: unknown = JSON.parse(saved);
  if (
    typeof value !== "object" ||
    value === null ||
    !("enabled" in value) ||
    value.enabled !== true ||
    !("role" in value) ||
    typeof value.role !== "string" ||
    !isDemoRole(value.role)
  ) {
    throw new Error("Saved Business demo session is invalid.");
  }
  return value.role;
}
