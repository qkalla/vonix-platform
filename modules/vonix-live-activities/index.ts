import { requireOptionalNativeModule } from "expo-modules-core";
import { PermissionsAndroid, Platform } from "react-native";

export type LiveActivityOrderStatus =
  | "SEARCHING"
  | "ACCEPTED"
  | "ARRIVED"
  | "IN_TRIP"
  | "COMPLETED"
  | "CANCELLED";

export type LiveActivityServiceKind =
  | "ride"
  | "food"
  | "restaurant"
  | "grocery"
  | "pharmacy"
  | "retail"
  | "cargo"
  | "moped";

export type LiveActivityContent = {
  orderStatus: LiveActivityOrderStatus;
  serviceKind?: LiveActivityServiceKind;
  driverName?: string;
  vehicleModel?: string;
  licensePlate?: string;
  etaMinutes?: number;
  etaAt?: string;
  progressRatio: number;
  finalPrice?: string;
  distanceLeftMeters?: number;
  stageStartedAt?: string;
};

export type LiveActivityUpdate = LiveActivityContent & {
  orderId: string;
  serviceLabel: string;
};

type NativeLiveActivities = {
  isAvailable(): Promise<boolean>;
  start(
    orderId: string,
    serviceLabel: string,
    stateJson: string,
  ): Promise<boolean>;
  update(orderId: string, stateJson: string): Promise<boolean>;
  end(
    orderId: string,
    finalStatus: string,
    stateJson: string | null,
  ): Promise<void>;
  endAll(): Promise<void>;
};

const serviceKinds: readonly LiveActivityServiceKind[] = [
  "ride",
  "food",
  "restaurant",
  "grocery",
  "pharmacy",
  "retail",
  "cargo",
  "moped",
];

const orderStatuses: readonly LiveActivityOrderStatus[] = [
  "SEARCHING",
  "ACCEPTED",
  "ARRIVED",
  "IN_TRIP",
  "COMPLETED",
  "CANCELLED",
];

function nativeModule(): NativeLiveActivities | null {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return null;
  return requireOptionalNativeModule<NativeLiveActivities>("VonixLiveActivities");
}

function optionalText(value: string | undefined, maxLength: number): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLength);
}

function optionalNonNegativeInteger(
  value: number | undefined,
): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error("Live Activity update data is invalid.");
  }
  return value;
}

function validate(content: LiveActivityContent): void {
  if (
    !orderStatuses.includes(content.orderStatus) ||
    (content.serviceKind !== undefined &&
      !serviceKinds.includes(content.serviceKind)) ||
    !Number.isFinite(content.progressRatio) ||
    content.progressRatio < 0 ||
    content.progressRatio > 1 ||
    (content.etaMinutes !== undefined &&
      (!Number.isSafeInteger(content.etaMinutes) || content.etaMinutes < 0)) ||
    (content.distanceLeftMeters !== undefined &&
      (!Number.isFinite(content.distanceLeftMeters) ||
        content.distanceLeftMeters < 0)) ||
    (content.stageStartedAt !== undefined &&
      !Number.isFinite(Date.parse(content.stageStartedAt))) ||
    (content.etaAt !== undefined &&
      !Number.isFinite(Date.parse(content.etaAt)))
  ) {
    throw new Error("Live Activity update data is invalid.");
  }
}

function stateJson(content: LiveActivityContent): string {
  validate(content);
  const payload: LiveActivityContent = {
    orderStatus: content.orderStatus,
    ...(content.serviceKind ? { serviceKind: content.serviceKind } : {}),
    progressRatio: Math.min(1, Math.max(0, content.progressRatio)),
    ...(optionalText(content.driverName, 80)
      ? { driverName: optionalText(content.driverName, 80) }
      : {}),
    ...(optionalText(content.vehicleModel, 120)
      ? { vehicleModel: optionalText(content.vehicleModel, 120) }
      : {}),
    ...(optionalText(content.licensePlate, 24)
      ? { licensePlate: optionalText(content.licensePlate, 24) }
      : {}),
    ...(optionalNonNegativeInteger(content.etaMinutes) !== undefined
      ? { etaMinutes: optionalNonNegativeInteger(content.etaMinutes) }
      : {}),
    ...(optionalText(content.finalPrice, 32)
      ? { finalPrice: optionalText(content.finalPrice, 32) }
      : {}),
    ...(content.distanceLeftMeters !== undefined
      ? { distanceLeftMeters: Math.round(content.distanceLeftMeters) }
      : {}),
    ...(content.stageStartedAt ? { stageStartedAt: content.stageStartedAt } : {}),
    ...(content.etaAt && Number.isFinite(Date.parse(content.etaAt))
      ? { etaAt: content.etaAt }
      : {}),
  };
  return JSON.stringify(payload);
}

export async function isLiveActivityAvailable(): Promise<boolean> {
  const module = nativeModule();
  if (!module) return false;
  try {
    return await module.isAvailable();
  } catch (cause) {
    warnLiveActivityFailure("isAvailable", cause);
    return false;
  }
}

export async function requestLiveActivityPermission(): Promise<boolean> {
  const module = nativeModule();
  if (!module) return false;
  if (Platform.OS === "android" && Number(Platform.Version) >= 33) {
    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    const result = await PermissionsAndroid.request(permission);
    if (result !== PermissionsAndroid.RESULTS.GRANTED) return false;
  }
  return module.isAvailable();
}

function warnLiveActivityFailure(
  operation: string,
  cause: unknown,
): void {
  console.warn(
    `Vonix Live Activity ${operation} failed.`,
    cause instanceof Error ? cause.message : cause,
  );
}

export async function startLiveActivity(
  update: LiveActivityUpdate,
): Promise<boolean> {
  if (!update.orderId.trim() || !update.serviceLabel.trim()) {
    throw new Error("Live Activity update data is invalid.");
  }
  const module = nativeModule();
  if (!module) return false;
  try {
    return await module.start(
      update.orderId,
      update.serviceLabel,
      stateJson(update),
    );
  } catch (cause) {
    warnLiveActivityFailure("start", cause);
    return false;
  }
}

export async function updateLiveActivity(
  update: LiveActivityUpdate,
): Promise<boolean> {
  if (!update.orderId.trim()) {
    throw new Error("Live Activity update data is invalid.");
  }
  const module = nativeModule();
  if (!module) return false;
  try {
    return await module.update(update.orderId, stateJson(update));
  } catch (cause) {
    warnLiveActivityFailure("update", cause);
    return false;
  }
}

export async function endLiveActivity(
  orderId: string,
  finalStatus: string,
  finalState?: LiveActivityContent,
): Promise<void> {
  if (!orderId.trim() || !finalStatus.trim()) {
    throw new Error("Live Activity end data is invalid.");
  }
  const module = nativeModule();
  if (!module) return;
  try {
    await module.end(
      orderId,
      finalStatus,
      finalState ? stateJson(finalState) : null,
    );
  } catch (cause) {
    warnLiveActivityFailure("end", cause);
  }
}

export async function endAllLiveActivities(): Promise<void> {
  const module = nativeModule();
  if (!module || typeof module.endAll !== "function") return;
  try {
    await module.endAll();
  } catch (cause) {
    warnLiveActivityFailure("endAll", cause);
  }
}
