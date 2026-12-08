import { File } from "expo-file-system";
import {
  getPartnerAccessToken,
  partnerAuthenticatedFetch,
  persistPartnerApplicationId,
  persistPartnerAccountId,
  persistPartnerVerificationStatus,
  type PartnerRole,
  type VerificationStatus,
} from "@/services/partnerOnboarding";
import { getApiBaseUrl } from "@/config";

export type LivenessGesture =
  | "blink"
  | "smile"
  | "look_left"
  | "look_right"
  | "tilt_head";

export type VerificationChallenge = {
  sessionId: string;
  expiresAt: string;
  gestures: LivenessGesture[];
};

export type VerificationResult = {
  applicationId: string;
  accountId?: string;
  status: VerificationStatus;
  referenceId: string;
  declineReason?: string | null;
  declinedAt?: string | null;
  activationInProcess?: boolean;
  holdChecklist?: string[];
  holdMessage?: string | null;
};

export type IdentityDocument = {
  kind:
    | "identity_front"
    | "identity_back"
    | "license_front"
    | "license_back"
    | "vehicle_registration"
    | "owner_authorization"
    | "business_registration"
    | "tax_registration"
    | "health_permit"
    | "selfie";
  uri: string;
};

function apiUrl(): string {
  return getApiBaseUrl("Identity verification");
}

function object(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Verification service returned an invalid ${name}.`);
  }
  return value as Record<string, unknown>;
}

async function authorizedHeaders(): Promise<HeadersInit> {
  const token = await getPartnerAccessToken();
  if (!token) throw new Error("Sign in before starting identity verification.");
  return { Authorization: `Bearer ${token}` };
}

export async function createLivenessChallenge(
  applicationId: string,
  role: PartnerRole
): Promise<VerificationChallenge> {
  const response = await partnerAuthenticatedFetch(`${apiUrl()}/v1/verification/start`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(await authorizedHeaders()),
    },
    body: JSON.stringify({ applicationId, role }),
  });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    if (
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof body.error === "object" &&
      body.error !== null &&
      "message" in body.error &&
      typeof body.error.message === "string"
    ) {
      throw new Error(body.error.message);
    }
    throw new Error(`Could not start verification (${response.status}).`);
  }

  const data = object(await response.json(), "liveness challenge");
  const allowed: LivenessGesture[] = [
    "blink",
    "smile",
    "look_left",
    "look_right",
    "tilt_head",
  ];
  if (
    typeof data.sessionId !== "string" ||
    data.sessionId.length < 8 ||
    typeof data.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(data.expiresAt)) ||
    !Array.isArray(data.gestures) ||
    data.gestures.length < 2 ||
    data.gestures.length > 5 ||
    data.gestures.some(
      (gesture) =>
        typeof gesture !== "string" ||
        !allowed.includes(gesture as LivenessGesture)
    )
  ) {
    throw new Error(
      "Verification service returned an invalid liveness challenge."
    );
  }
  return {
    sessionId: data.sessionId,
    expiresAt: data.expiresAt,
    gestures: data.gestures as LivenessGesture[],
  };
}

export type BusinessRegistration = {
  legalEntityType: "LLC" | "IE" | "SOLE_PROPRIETOR" | "OTHER";
  tin: string;
  iban?: string;
  idramPhone?: string;
};

export async function submitIdentityEvidence(input: {
  sessionId: string;
  applicationId: string;
  videoUri: string;
  documents: IdentityDocument[];
  role: PartnerRole;
  business?: BusinessRegistration;
}): Promise<VerificationResult> {
  if (!input.videoUri || input.documents.length < 2) {
    throw new Error("Capture the liveness video and all requested documents.");
  }
  const driverTypeByKind: Partial<Record<IdentityDocument["kind"], string>> = {
    identity_front: "GOVERNMENT_ID_FRONT",
    identity_back: "GOVERNMENT_ID_BACK",
    license_front: "DRIVER_LICENSE",
    license_back: "DRIVER_LICENSE",
    vehicle_registration: "VEHICLE_REGISTRATION",
    owner_authorization: "VEHICLE_REGISTRATION",
    selfie: "SELFIE",
  };
  const merchantTypeByKind: Partial<Record<IdentityDocument["kind"], string>> =
    {
      identity_front: "OWNER_ID",
      identity_back: "OWNER_ID",
      business_registration: "BUSINESS_LICENSE",
      tax_registration: "TAX_REGISTRATION",
      health_permit: "HEALTH_PERMIT",
      owner_authorization: "OWNER_ID",
    };
  const isMerchant = ["restaurant", "retail_shop", "grocery_store"].includes(
    input.role
  );
  const basePath = isMerchant ? "merchant-applications" : "applications";
  const targetPath = `${apiUrl()}/v1/identity/${basePath}/${encodeURIComponent(
    input.applicationId
  )}/documents`;
  const documentTypeMap = isMerchant ? merchantTypeByKind : driverTypeByKind;

  let registrationSent = false;
  for (const document of input.documents) {
    if (isMerchant && document.kind === "selfie") continue;
    const type = documentTypeMap[document.kind];
    if (!type) {
      throw new Error(`Unsupported verification document: ${document.kind}.`);
    }
    const form = new FormData();
    form.append("type", type);
    form.append("document", new File(document.uri));
    if (isMerchant && input.business && !registrationSent) {
      form.append("legalEntityType", input.business.legalEntityType);
      form.append("tin", input.business.tin);
      if (input.business.iban) form.append("iban", input.business.iban);
      if (input.business.idramPhone) {
        form.append("idramPhone", input.business.idramPhone);
      }
      registrationSent = true;
    }
    if (!isMerchant && type === "SELFIE") {
      form.append("biometricSessionId", input.sessionId);
    }
    const response = await partnerAuthenticatedFetch(targetPath, {
      method: "POST",
      headers: await authorizedHeaders(),
      body: form,
    });
    if (response.ok) continue;
    let reason = `Verification document upload failed (${response.status}).`;
    const body: unknown = await response.json().catch(() => null);
    if (
      typeof body === "object" &&
      body !== null &&
      "message" in body &&
      typeof body.message === "string"
    ) {
      reason = body.message;
    }
    throw new Error(reason);
  }

  const statusResponse = await partnerAuthenticatedFetch(
    `${apiUrl()}/v1/verification/status`,
    { headers: await authorizedHeaders() }
  );
  if (!statusResponse.ok) {
    throw new Error(
      `Could not load verification status (${statusResponse.status}).`
    );
  }
  const status = object(await statusResponse.json(), "verification status");
  if (
    typeof status.applicationId !== "string" ||
    typeof status.accountId !== "string" ||
    !/^VNX-(?:BIZ-)?[A-Z0-9]{5}$/.test(status.accountId) ||
    typeof status.referenceId !== "string" ||
    (status.status !== "pending" &&
      status.status !== "approved" &&
      status.status !== "rejected")
  ) {
    throw new Error("Verification service returned an invalid review status.");
  }
  await persistPartnerApplicationId(status.applicationId);
  if (typeof status.accountId === "string") {
    await persistPartnerAccountId(status.accountId);
  }
  return {
    applicationId: status.applicationId,
    accountId: status.accountId,
    status: status.status,
    referenceId: status.referenceId,
  };
}

export async function requestOfficeReview(): Promise<{
  status: "pending" | "approved";
  accountId?: string;
}> {
  const response = await partnerAuthenticatedFetch(
    `${apiUrl()}/v1/verification/request-office-review`,
    {
      method: "POST",
      headers: await authorizedHeaders(),
    }
  );
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message =
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof body.error === "object" &&
      body.error !== null &&
      "message" in body.error &&
      typeof body.error.message === "string"
        ? body.error.message
        : `Could not request office verification (${response.status}).`;
    throw new Error(message);
  }
  const data = object(await response.json(), "office review response");
  if (data.status !== "pending" && data.status !== "approved") {
    throw new Error("Verification service returned an invalid office review status.");
  }
  if (typeof data.accountId === "string") {
    await persistPartnerAccountId(data.accountId);
  }
  if (data.status === "pending") {
    await persistPartnerVerificationStatus("pending");
  }
  return {
    status: data.status,
    ...(typeof data.accountId === "string" ? { accountId: data.accountId } : {}),
  };
}

export async function fetchVerificationStatus(): Promise<VerificationResult> {
  const response = await partnerAuthenticatedFetch(
    `${apiUrl()}/v1/verification/status`,
    { headers: await authorizedHeaders() }
  );
  if (!response.ok) {
    throw new Error(`Could not load verification status (${response.status}).`);
  }
  const data = object(await response.json(), "verification status");
  const checks = object(data.checks, "verification checks");
  if (
    typeof data.applicationId !== "string" ||
    typeof data.accountId !== "string" ||
    !/^VNX-(?:BIZ-)?[A-Z0-9]{5}$/.test(data.accountId) ||
    typeof data.referenceId !== "string" ||
    (data.status !== "not_started" &&
      data.status !== "pending" &&
      data.status !== "activation_in_process" &&
      data.status !== "on_hold" &&
      data.status !== "approved" &&
      data.status !== "rejected")
  ) {
    throw new Error("Verification service returned an invalid review status.");
  }
  if (
    typeof checks.livenessPassed !== "boolean" ||
    typeof checks.documentsAuthentic !== "boolean" ||
    (checks.faceMatchScore !== null &&
      (typeof checks.faceMatchScore !== "number" ||
        !Number.isFinite(checks.faceMatchScore) ||
        checks.faceMatchScore < 0 ||
        checks.faceMatchScore > 1))
  ) {
    throw new Error("Verification service returned invalid status details.");
  }
  await persistPartnerApplicationId(data.applicationId);
  await persistPartnerAccountId(data.accountId);
  return {
    applicationId: data.applicationId,
    accountId: data.accountId,
    status: data.status,
    referenceId: data.referenceId,
    ...(typeof data.declineReason === "string"
      ? { declineReason: data.declineReason }
      : {}),
    ...(typeof data.declinedAt === "string" ? { declinedAt: data.declinedAt } : {}),
    ...(data.activationInProcess === true ? { activationInProcess: true } : {}),
    ...(Array.isArray(data.holdChecklist) &&
    data.holdChecklist.every((item) => typeof item === "string")
      ? { holdChecklist: data.holdChecklist }
      : {}),
    ...(typeof data.holdMessage === "string"
      ? { holdMessage: data.holdMessage }
      : {}),
  };
}
