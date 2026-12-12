import { api, getApiAccessToken } from "@/services/api";

/**
 * Active Devices / sessions client. Single owner for the /v1/auth/sessions API
 * used by both Vonix and Vonix Business so the Active Devices screen never
 * duplicates request logic.
 */

export type ActiveSession = {
  id: string;
  isCurrent: boolean;
  deviceName: string | null;
  deviceModel: string | null;
  platform: string | null;
  osVersion: string | null;
  appVersion: string | null;
  ipAddress: string | null;
  locationLabel: string | null;
  createdAt: string;
  lastActiveAt: string;
};

export async function listActiveSessions(
  signal?: AbortSignal,
): Promise<ActiveSession[]> {
  if (!(await getApiAccessToken())) return [];
  const result = await api.get<{ sessions?: ActiveSession[] }>("/auth/sessions", {
    ...(signal ? { signal } : {}),
  });
  return Array.isArray(result.sessions) ? result.sessions : [];
}

export async function revokeSession(sessionId: string): Promise<void> {
  await api.delete(`/auth/sessions/${encodeURIComponent(sessionId)}`);
}

export async function revokeOtherSessions(): Promise<number> {
  const result = await api.delete<{ revoked?: number }>("/auth/sessions");
  return typeof result?.revoked === "number" ? result.revoked : 0;
}
