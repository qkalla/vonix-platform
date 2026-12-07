import { requireOptionalNativeModule } from "expo-modules-core";
import { api, getApiAccessToken, getApiInstallId } from "@/services/api";

type LocalAuthModule = {
  hasHardwareAsync?: () => Promise<boolean>;
  isEnrolledAsync?: () => Promise<boolean>;
  authenticateAsync?: (options: {
    promptMessage: string;
    cancelLabel?: string;
    disableDeviceFallback?: boolean;
  }) => Promise<{ success: boolean; error?: string; warning?: string }>;
};

// Optional native module — probed at runtime so JS bundles built before the
// module shipped simply no-op instead of crashing (AGENTS.md rule).
const LocalAuth = requireOptionalNativeModule<LocalAuthModule>(
  "ExpoLocalAuthentication",
);

export type SecurityChallengeMode = "biometric" | "turnstile";

export type SecurityChallengeState = {
  visible: boolean;
  mode: SecurityChallengeMode;
  turnstileSiteKey: string | null;
  turnstileReady: boolean;
};

type Listener = (state: SecurityChallengeState | null) => void;

const IDLE: SecurityChallengeState = {
  visible: false,
  mode: "biometric",
  turnstileSiteKey: null,
  turnstileReady: false,
};

let state: SecurityChallengeState = IDLE;
const listeners = new Set<Listener>();
let challengeInFlight: Promise<boolean> | null = null;
let turnstileResolver: ((token: string) => void) | null = null;
let configPromise: Promise<{ siteKey: string | null; enabled: boolean }> | null =
  null;

function emit(next: SecurityChallengeState | null) {
  state = next ?? IDLE;
  for (const listener of listeners) listener(state.visible ? state : null);
}

export function subscribeSecurityChallenge(listener: Listener): () => void {
  listeners.add(listener);
  listener(state.visible ? state : null);
  return () => listeners.delete(listener);
}

export function getSecurityChallengeState(): SecurityChallengeState {
  return state;
}

async function fetchChallengeConfig(): Promise<{
  siteKey: string | null;
  enabled: boolean;
}> {
  if (!configPromise) {
    configPromise = api
      .get<{
        turnstileSiteKey?: string | null;
        turnstileEnabled?: boolean;
      }>("/security/challenge/config", { authenticated: false })
      .then((payload) => ({
        siteKey: payload.turnstileSiteKey ?? null,
        enabled: payload.turnstileEnabled === true,
      }))
      .catch(() => ({ siteKey: null, enabled: false }));
  }
  return configPromise;
}

export function resetSecurityChallengeConfig(): void {
  configPromise = null;
}

async function biometricAvailable(): Promise<boolean> {
  try {
    if (!LocalAuth?.hasHardwareAsync || !LocalAuth?.isEnrolledAsync) return false;
    const [hardware, enrolled] = await Promise.all([
      LocalAuth.hasHardwareAsync(),
      LocalAuth.isEnrolledAsync(),
    ]);
    return Boolean(hardware && enrolled);
  } catch {
    return false;
  }
}

async function hasActiveSession(): Promise<boolean> {
  try {
    return Boolean(await getApiAccessToken());
  } catch {
    return false;
  }
}

async function verifyChallenge(payload: {
  method: SecurityChallengeMode;
  installId?: string;
  turnstileToken?: string;
}): Promise<boolean> {
  try {
    const installId = await getApiInstallId();
    await api.post(
      "/security/challenge/verify",
      { ...payload, installId },
      { authenticated: false, retryOnUnauthorized: false, skipAccessChallenge: true },
    );
    return true;
  } catch {
    return false;
  }
}

async function promptBiometric(): Promise<boolean> {
  try {
    if (!LocalAuth?.authenticateAsync) return false;
    const result = await LocalAuth.authenticateAsync({
      promptMessage: "Verify it's you to continue",
      cancelLabel: "Cancel",
      disableDeviceFallback: true,
    });
    return result?.success === true;
  } catch {
    return false;
  }
}

function showTurnstileGate(siteKey: string | null): Promise<string | null> {
  return new Promise((resolve) => {
    turnstileResolver = resolve;
    emit({ visible: true, mode: "turnstile", turnstileSiteKey: siteKey, turnstileReady: false });
  });
}

/** Called by the WebView host when Turnstile produces a token. */
export async function submitTurnstileToken(token: string): Promise<boolean> {
  const resolver = turnstileResolver;
  turnstileResolver = null;
  emit(IDLE);
  if (!resolver) return false;
  resolver(token);
  return true;
}

export function cancelSecurityChallenge(): void {
  const resolver = turnstileResolver;
  turnstileResolver = null;
  emit(IDLE);
  resolver?.("");
}

/**
 * Called by api.ts when a request is rejected with 429 IP_BLOCKED.
 * Shows the biometric prompt first (active session + enrolled device), then
 * falls back to the embedded Turnstile gate. Resolves true when the backend
 * cleared the flag and the blocked request should be retried.
 */
export async function requestSecurityClearance(): Promise<boolean> {
  if (challengeInFlight) return challengeInFlight;
  challengeInFlight = (async () => {
    const sessionActive = await hasActiveSession();
    if (sessionActive && (await biometricAvailable())) {
      const passed = await promptBiometric();
      if (passed && (await verifyChallenge({ method: "biometric" }))) {
        return true;
      }
    }

    const config = await fetchChallengeConfig();
    if (!config.siteKey || !config.enabled) {
      // No Turnstile configured — nothing the user can do in-app.
      return false;
    }
    const token = await showTurnstileGate(config.siteKey);
    if (!token) return false;
    return verifyChallenge({ method: "turnstile", turnstileToken: token });
  })().finally(() => {
    challengeInFlight = null;
    emit(IDLE);
  });
  return challengeInFlight;
}
