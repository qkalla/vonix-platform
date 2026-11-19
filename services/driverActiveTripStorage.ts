import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  parseDriverDashboardSnapshot,
  type DriverDashboardData,
} from "@/services/driverApi";

const STORAGE_KEY = "vonix.driver.activeTrip";

export type DriverActiveTripSnapshot = {
  version: 1;
  startedAt: string;
  dashboard: DriverDashboardData & {
    activeJob: NonNullable<DriverDashboardData["activeJob"]>;
  };
};

function isSnapshot(value: unknown): value is DriverActiveTripSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const snapshot = value as Partial<DriverActiveTripSnapshot>;
  return (
    snapshot.version === 1 &&
    typeof snapshot.startedAt === "string" &&
    Number.isFinite(Date.parse(snapshot.startedAt)) &&
    snapshot.dashboard !== undefined &&
    snapshot.dashboard.activeJob !== null
  );
}

export async function loadDriverActiveTripSnapshot(): Promise<DriverActiveTripSnapshot | null> {
  const serialized = await AsyncStorage.getItem(STORAGE_KEY);
  if (!serialized) return null;
  const value: unknown = JSON.parse(serialized);
  if (!isSnapshot(value)) {
    throw new Error("Stored driver trip has an invalid format.");
  }
  const dashboard = parseDriverDashboardSnapshot(value.dashboard);
  if (!dashboard.activeJob) {
    throw new Error("Stored driver trip does not contain an active job.");
  }
  return { version: 1, startedAt: value.startedAt, dashboard: { ...dashboard, activeJob: dashboard.activeJob } };
}

export async function saveDriverActiveTripSnapshot(
  dashboard: DriverDashboardData,
): Promise<void> {
  const activeJob = dashboard.activeJob;
  if (!activeJob) {
    await AsyncStorage.removeItem(STORAGE_KEY);
    return;
  }
  let previous: DriverActiveTripSnapshot | null;
  try {
    previous = await loadDriverActiveTripSnapshot();
  } catch (cause) {
    console.error("Replacing an invalid cached driver trip.", cause);
    await AsyncStorage.removeItem(STORAGE_KEY);
    previous = null;
  }
  const startedAt =
    previous?.dashboard.activeJob.requestId === activeJob.requestId
      ? previous.startedAt
      : new Date().toISOString();
  const snapshot = {
    version: 1,
    startedAt,
    dashboard: { ...dashboard, activeJob },
  } satisfies DriverActiveTripSnapshot;
  await AsyncStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(snapshot),
  );
}
