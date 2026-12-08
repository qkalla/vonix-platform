import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, Share, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import {
  createLivenessChallenge,
  fetchVerificationStatus,
  requestOfficeReview,
  submitIdentityEvidence,
  type IdentityDocument,
  type LivenessGesture,
  type BusinessRegistration,
  type VerificationChallenge,
  type VerificationResult,
} from "@/services/biometrics";
import {
  getPartnerApplicationId,
  getPartnerAccountId,
  getPartnerRole,
  persistPartnerVerificationStatus,
  type PartnerRole,
} from "@/services/partnerOnboarding";
import { PartnerSessionExpiredError } from "@/services/partnerAuth";

const documentsByRole: Record<
  PartnerRole,
  { kind: IdentityDocument["kind"]; title: string }[]
> = {
  ride_driver: [
    { kind: "identity_front", title: "Government ID · front" },
    { kind: "identity_back", title: "Government ID · back" },
    { kind: "license_front", title: "Driver licence · front" },
    { kind: "license_back", title: "Driver licence · back" },
    { kind: "vehicle_registration", title: "Vehicle registration" },
    { kind: "owner_authorization", title: "Vehicle ownership / authorization" },
  ],
  cargo_driver: [
    { kind: "identity_front", title: "Government ID · front" },
    { kind: "identity_back", title: "Government ID · back" },
    { kind: "license_front", title: "Driver licence · front" },
    { kind: "license_back", title: "Driver licence · back" },
    { kind: "vehicle_registration", title: "Cargo vehicle registration" },
    { kind: "owner_authorization", title: "Vehicle ownership / authorization" },
  ],
  moped_courier: [
    { kind: "identity_front", title: "Government ID · front" },
    { kind: "identity_back", title: "Government ID · back" },
    { kind: "license_front", title: "Motorcycle licence · front" },
    { kind: "license_back", title: "Motorcycle licence · back" },
  ],
  restaurant: [
    { kind: "identity_front", title: "Owner ID · front" },
    { kind: "identity_back", title: "Owner ID · back" },
    {
      kind: "business_registration",
      title: "Restaurant business registration",
    },
    { kind: "tax_registration", title: "Tax registration certificate" },
    { kind: "health_permit", title: "Health / food safety permit" },
  ],
  retail_shop: [
    { kind: "identity_front", title: "Business owner ID · front" },
    { kind: "identity_back", title: "Business owner ID · back" },
    {
      kind: "business_registration",
      title: "Shop / pharmacy / beauty business registration",
    },
    { kind: "tax_registration", title: "Tax registration certificate" },
    { kind: "health_permit", title: "Health permit (if applicable)" },
  ],
  grocery_store: [
    { kind: "identity_front", title: "Business owner ID · front" },
    { kind: "identity_back", title: "Business owner ID · back" },
    {
      kind: "business_registration",
      title: "Grocery / supermarket business registration",
    },
    { kind: "tax_registration", title: "Tax registration certificate" },
    { kind: "health_permit", title: "Health / food safety permit" },
  ],
  fleet: [],
};

const officeChecklistByRole: Record<PartnerRole, string[]> = {
  ride_driver: [
    "Passport or national ID",
    "Driving licence",
    "Vehicle registration",
  ],
  cargo_driver: [
    "Passport or national ID",
    "Driving licence",
    "Cargo vehicle registration",
  ],
  moped_courier: [
    "Passport or national ID",
    "Moped / motorcycle licence",
    "Vehicle registration",
  ],
  restaurant: [
    "Business licence",
    "Tax registration",
    "Health permit",
    "Owner ID",
    "Corporate bank document",
  ],
  retail_shop: [
    "Business licence",
    "Tax registration",
    "Health permit (if applicable)",
    "Owner ID",
    "Corporate bank document",
  ],
  grocery_store: [
    "Business licence",
    "Tax registration",
    "Health permit",
    "Owner ID",
    "Corporate bank document",
  ],
  fleet: [],
};

const gestureText: Record<LivenessGesture, string> = {
  blink: "Blink both eyes",
  smile: "Smile naturally",
  look_left: "Turn your head to the left",
  look_right: "Turn your head to the right",
  tilt_head: "Tilt your head to one side",
};

function dashboardPath(role: PartnerRole) {
  if (role === "fleet") return "/fleet" as const;
  if (role === "restaurant") return "/restaurant" as const;
  if (role === "moped_courier") return "/moped" as const;
  if (role === "retail_shop" || role === "grocery_store") {
    return "/dashboard" as const;
  }
  return "/driver/dashboard" as const;
}

export function IdentityVerification() {
  const { tokens, styles } = useIdentityVerificationTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{
    applicationId?: string;
    role?: string;
    pathway?: string;
  }>();
  const cameraRef = useRef<CameraView>(null);
  const recordingRef = useRef(false);
  const autoStartRequested = useRef(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [applicationId, setApplicationId] = useState(
    typeof params.applicationId === "string" ? params.applicationId : ""
  );
  const [role, setRole] = useState<PartnerRole | null>(
    params.role === "ride_driver" ||
      params.role === "cargo_driver" ||
      params.role === "moped_courier" ||
      params.role === "restaurant" ||
      params.role === "retail_shop" ||
      params.role === "grocery_store"
      ? params.role
      : null
  );
  const [challenge, setChallenge] = useState<VerificationChallenge | null>(
    null
  );
  const [documents, setDocuments] = useState<IdentityDocument[]>([]);
  const [videoUri, setVideoUri] = useState("");
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [accountId, setAccountId] = useState("");
  const [officeMode, setOfficeMode] = useState(false);
  const [officeRequestState, setOfficeRequestState] = useState<
    "idle" | "sending" | "sent"
  >("idle");
  const [copiedAccountId, setCopiedAccountId] = useState(false);
  const [stage, setStage] = useState<
    "loading" | "intro" | "business" | "documents" | "liveness" | "review"
  >("loading");
  const [business, setBusiness] = useState<{
    legalEntityType: BusinessRegistration["legalEntityType"] | "";
    tin: string;
    iban: string;
    idramPhone: string;
  }>({ legalEntityType: "", tin: "", iban: "", idramPhone: "" });
  const [documentIndex, setDocumentIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [challengeExpired, setChallengeExpired] = useState(false);
  const [error, setError] = useState("");
  const documentList = useMemo(
    () => {
      if (!role) return [];
      const allDocuments = documentsByRole[role];
      if (result?.status !== "on_hold" || !result.holdChecklist?.length) {
        return allDocuments;
      }
      const requested = new Set(result.holdChecklist);
      const targeted = allDocuments.filter((document) =>
        requested.has(document.kind),
      );
      return targeted.length ? targeted : allDocuments;
    },
    [role, result]
  );
  const isMerchantRole =
    role !== null &&
    (role === "restaurant" ||
      role === "retail_shop" ||
      role === "grocery_store");

  useEffect(() => {
    let active = true;
    void Promise.all([
      getPartnerApplicationId(),
      getPartnerRole(),
      getPartnerAccountId(),
    ])
      .then(async ([storedApplicationId, storedRole, storedAccountId]) => {
        if (active && storedAccountId) setAccountId(storedAccountId);
        const id =
          typeof params.applicationId === "string"
            ? params.applicationId
            : storedApplicationId;
        const partnerRole =
          params.role === "ride_driver" ||
          params.role === "cargo_driver" ||
          params.role === "moped_courier" ||
          params.role === "restaurant" ||
          params.role === "retail_shop" ||
          params.role === "grocery_store"
            ? params.role
            : storedRole;
        if (!id || !partnerRole) {
          if (active) {
            setError(
              "Your partner application could not be loaded. Sign in again."
            );
            setStage("intro");
          }
          return;
        }
        if (active) {
          setApplicationId(id);
          setRole(partnerRole);
        }
        const status = await fetchVerificationStatus();
        if (!active) return;
        setApplicationId(status.applicationId);
        setResult(status);
        if (status.accountId) setAccountId(status.accountId);
        await persistPartnerVerificationStatus(status.status);
        const requestedPathway =
          params.pathway === "office" || params.pathway === "online"
            ? params.pathway
            : null;
        if (requestedPathway) {
          setOfficeMode(requestedPathway === "office");
          setStage("intro");
        } else {
          setStage(
            status.status === "not_started" ||
            status.status === "rejected" ||
            status.status === "on_hold"
              ? "intro"
              : "review"
          );
        }
        if (status.status === "approved") {
          router.replace(dashboardPath(partnerRole));
        }
      })
      .catch((cause: unknown) => {
        if (!active) return;
        console.error("Could not load partner verification status.", cause);
        setError(
          cause instanceof PartnerSessionExpiredError
            ? "Your sign-in has expired. Sign in again to continue verification."
            : cause instanceof Error && cause.message.includes("(404)")
              ? "We could not find a verification record. Your Account ID is saved; sign in again if this continues."
              : cause instanceof Error
                ? cause.message
                : "Could not load verification."
        );
        setStage("intro");
      });
    return () => {
      active = false;
    };
  }, [params.applicationId, params.pathway, params.role, router]);

  useEffect(() => {
    if (!challenge) return;
    const timeout = setTimeout(
      () => setChallengeExpired(true),
      Math.max(0, Date.parse(challenge.expiresAt) - Date.now())
    );
    return () => clearTimeout(timeout);
  }, [challenge]);

  const begin = useCallback(async () => {
    if (!role || !applicationId) {
      setError("A valid partner application is required.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const permission = cameraPermission?.granted
        ? cameraPermission
        : await requestCameraPermission();
      if (!permission.granted) {
        throw new Error(
          "Camera access is required to capture identity evidence."
        );
      }
      const nextChallenge = await createLivenessChallenge(applicationId, role);
      setChallenge(nextChallenge);
      setChallengeExpired(false);
      setDocuments([]);
      setDocumentIndex(0);
      setVideoUri("");
      setResult(null);
      setStage(isMerchantRole ? "business" : "documents");
    } catch (cause) {
      console.error("Could not start identity verification.", cause);
      setError(
        cause instanceof Error ? cause.message : "Could not start verification."
      );
    } finally {
      setBusy(false);
    }
  }, [applicationId, cameraPermission, isMerchantRole, requestCameraPermission, role]);

  useEffect(() => {
    if (
      params.pathway !== "online" ||
      stage !== "intro" ||
      !role ||
      !applicationId ||
      autoStartRequested.current
    ) {
      return;
    }
    autoStartRequested.current = true;
    void begin();
  }, [applicationId, begin, params.pathway, role, stage]);

  const captureDocument = async () => {
    const camera = cameraRef.current;
    const document = documentList[documentIndex];
    if (!camera || !document || !challenge) {
      setError("Camera is not ready. Please retry.");
      return;
    }
    if (Date.parse(challenge.expiresAt) <= Date.now()) {
      setError(
        "This verification session expired. Start again for a new challenge."
      );
      setStage("intro");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const photo = await camera.takePictureAsync({
        quality: 0.9,
        exif: false,
        shutterSound: true,
      });
      if (!photo?.uri) throw new Error("The camera did not return an image.");
      const nextDocuments = [
        ...documents,
        { kind: document.kind, uri: photo.uri },
      ];
      setDocuments(nextDocuments);
      if (documentIndex + 1 >= documentList.length) {
        setStage("liveness");
      } else {
        setDocumentIndex((current) => current + 1);
      }
    } catch (cause) {
      console.error("Could not capture identity document.", cause);
      setError(
        cause instanceof Error ? cause.message : "Document capture failed."
      );
    } finally {
      setBusy(false);
    }
  };

  const startVideo = async () => {
    const camera = cameraRef.current;
    if (!camera || !challenge) {
      setError("Camera is not ready. Please retry.");
      return;
    }
    if (Date.parse(challenge.expiresAt) <= Date.now()) {
      setError(
        "This verification session expired. Start again for a new challenge."
      );
      setStage("intro");
      return;
    }
    setBusy(true);
    setError("");
    recordingRef.current = true;
    setIsRecording(true);
    setBusy(false);
    void camera
      .recordAsync({ maxDuration: 25, maxFileSize: 20 * 1024 * 1024 })
      .then(async (recording) => {
        if (recording?.uri && recordingRef.current) {
          setVideoUri(recording.uri);
          const selfie = await cameraRef.current?.takePictureAsync({
            quality: 0.85,
            shutterSound: false,
          });
          if (!selfie?.uri) {
            throw new Error(
              "Could not capture the liveness verification photo."
            );
          }
          setDocuments((current) => [
            ...current,
            { kind: "selfie", uri: selfie.uri },
          ]);
          setError("");
        }
      })
      .catch((cause: unknown) => {
        console.error("Liveness video capture failed.", cause);
        setError(
          cause instanceof Error ? cause.message : "Video capture failed."
        );
      })
      .finally(() => {
        recordingRef.current = false;
        setIsRecording(false);
        setBusy(false);
      });
  };

  const stopVideo = () => {
    cameraRef.current?.stopRecording();
  };

  const submit = async () => {
    if (!challenge || !applicationId || !videoUri || !role) {
      setError("Complete the liveness recording before submitting.");
      return;
    }
    if (Date.parse(challenge.expiresAt) <= Date.now()) {
      setError(
        "This verification session expired. Start again for a new challenge."
      );
      setStage("intro");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const review = await submitIdentityEvidence({
        applicationId,
        sessionId: challenge.sessionId,
        videoUri,
        documents,
        role,
        ...(isMerchantRole && business.legalEntityType && business.tin
          ? {
              business: {
                legalEntityType: business.legalEntityType,
                tin: business.tin,
                ...(business.iban ? { iban: business.iban } : {}),
                ...(business.idramPhone
                  ? { idramPhone: business.idramPhone }
                  : {}),
              } satisfies BusinessRegistration,
            }
          : {}),
      });
      setResult(review);
      await persistPartnerVerificationStatus(review.status);
      if (review.status === "approved") {
        router.replace(dashboardPath(role));
      } else if (review.status === "rejected") {
        setStage("intro");
        setError(
          "The verification service could not approve the evidence. Review your documents and try again."
        );
      } else {
        setStage("review");
      }
    } catch (cause) {
      console.error("Identity evidence submission failed.", cause);
      setError(
        cause instanceof Error ? cause.message : "Could not submit evidence."
      );
    } finally {
      setBusy(false);
    }
  };

  const refreshStatus = async () => {
    if (!applicationId) return;
    setBusy(true);
    setError("");
    try {
      const latest = await fetchVerificationStatus();
      setResult(latest);
      await persistPartnerVerificationStatus(latest.status);
      if (latest.accountId) setAccountId(latest.accountId);
      if (latest.status === "approved" && role) {
        router.replace(dashboardPath(role));
      } else if (latest.status === "rejected") {
        setStage("intro");
      }
    } catch (cause) {
      console.error("Could not refresh identity verification status.", cause);
      setError(
        cause instanceof Error ? cause.message : "Could not refresh status."
      );
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (
      result?.status !== "pending" ||
      !applicationId
    ) {
      return;
    }
    let active = true;
    const timer = setInterval(() => {
      void fetchVerificationStatus()
        .then(async (latest) => {
          if (!active) return;
          setResult(latest);
          await persistPartnerVerificationStatus(latest.status);
          if (latest.accountId) setAccountId(latest.accountId);
          if (latest.status === "approved" && role) {
            router.replace(dashboardPath(role));
          } else if (latest.status === "rejected") {
            setStage("intro");
          }
        })
        .catch((cause: unknown) => {
          console.warn("Could not refresh the pending identity review.", cause);
        });
    }, 15_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [applicationId, result?.status, role, router]);

  const currentDocument = documentList[documentIndex];

  const copyAccountId = async () => {
    if (!accountId) {
      setError("Your Vonix Account ID is not available yet.");
      return;
    }
    try {
      const Clipboard = await import("expo-clipboard");
      await Clipboard.setStringAsync(accountId);
      setCopiedAccountId(true);
    } catch (clipboardError) {
      console.warn(
        "Expo Clipboard is unavailable in this app build; opening the share sheet.",
        clipboardError
      );
      try {
        setError("Choose Copy in the share menu to copy your Account ID.");
        await Share.share({
          title: "Vonix Account ID",
          message: accountId,
        });
      } catch (shareError) {
        console.error("Could not open the Account ID share menu.", shareError);
        setError(
          "Could not open the share menu. Select the Account ID text and copy it manually."
        );
      }
    }
  };

  const requestOfficeVerification = async () => {
    if (officeRequestState === "sending" || officeRequestState === "sent") return;
    setOfficeRequestState("sending");
    setError("");
    try {
      await requestOfficeReview();
      setOfficeRequestState("sent");
    } catch (cause) {
      setOfficeRequestState("idle");
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not submit the office verification request.",
      );
    }
  };

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <ScreenHeader
        title="Identity verification"
        buttonMode="back"
        onClose={() =>
          router.replace(
            isMerchantRole ? "/restaurant/business-onboarding" : "/driver"
          )
        }
      />
      {stage === "loading" ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={tokens.colors.blue} />
          <Text style={styles.body}>Loading your verification options…</Text>
        </View>
      ) : null}
      {stage === "intro" ? (
        <ScrollView
          style={styles.introScroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.heroIcon}>
            <Ionicons
              name="shield-checkmark-outline"
              size={30}
              color={tokens.colors.blue}
            />
          </View>
          <Text style={styles.title}>
            {isMerchantRole ? "Verify your business" : "Verify your identity"}
          </Text>
          <Text style={styles.body}>
            {isMerchantRole
              ? "Choose in-app KYB document submission or bring your original business documents to the Vonix office."
              : "Choose the verification route that works for you. Scan your documents and complete a live camera challenge now, or bring the required originals to the Vonix office."}
          </Text>
          {!officeMode ? (
            <>
              {result?.status === "rejected" ? (
                <View style={styles.notice}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={18}
                    color={tokens.colors.danger}
                  />
                  <Text style={styles.noticeText}>
                    Your last submission needs another review. Choose a pathway
                    to submit corrected evidence.
                  </Text>
                </View>
              ) : null}
              <TouchableOpacity
                accessibilityRole="button"
                disabled={busy}
                onPress={() => void begin()}
                style={[styles.pathwayCard, busy && styles.disabled]}
              >
                <View style={styles.pathwayIcon}>
                  <Ionicons
                    name="scan-outline"
                    size={23}
                    color={tokens.colors.blue}
                  />
                </View>
                <View style={styles.pathwayCopy}>
                  <Text style={styles.pathwayTitle}>
                    Verify Instantly Online
                  </Text>
                  <Text style={styles.noticeText}>
                    {isMerchantRole
                      ? "Scan and submit your owner and business documents for KYB review."
                      : "Scan your documents and complete the live face challenge in the app."}
                  </Text>
                </View>
                {busy ? (
                  <ActivityIndicator color={tokens.colors.blue} />
                ) : (
                  <Ionicons
                    name="chevron-forward"
                    size={20}
                    color={tokens.colors.muted}
                  />
                )}
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => {
                  setError("");
                  setOfficeMode(true);
                }}
                style={styles.pathwayCard}
              >
                <View style={styles.pathwayIcon}>
                  <Ionicons
                    name="business-outline"
                    size={23}
                    color={tokens.colors.blue}
                  />
                </View>
                <View style={styles.pathwayCopy}>
                  <Text style={styles.pathwayTitle}>
                    Verify at Office / In-Person
                  </Text>
                  <Text style={styles.noticeText}>
                    See your reference ID, document checklist, and directions.
                  </Text>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={20}
                  color={tokens.colors.muted}
                />
              </TouchableOpacity>
              {error ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {error}
                </Text>
              ) : null}
            </>
          ) : (
            <>
              <View style={styles.accountCard}>
                <Text style={styles.accountLabel}>YOUR VONIX ACCOUNT ID</Text>
                <Text selectable style={styles.accountValue}>
                  {accountId || "Account ID is loading"}
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={!accountId}
                  onPress={() => void copyAccountId()}
                  style={styles.officeButton}
                >
                  <Ionicons
                    name={
                      copiedAccountId
                        ? "checkmark-circle-outline"
                        : "copy-outline"
                    }
                    size={17}
                    color={tokens.colors.blue}
                  />
                  <Text style={styles.secondaryLabel}>
                    {copiedAccountId ? "Account ID copied" : "Copy ID"}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={styles.accountCard}>
                <Text style={styles.sectionTitle}>Bring these documents</Text>
                {(role ? officeChecklistByRole[role] : []).map((document) => (
                  <View key={document} style={styles.checklistRow}>
                    <Ionicons
                      name="checkmark-circle-outline"
                      size={18}
                      color={tokens.colors.blue}
                    />
                    <Text style={styles.noticeText}>{document}</Text>
                  </View>
                ))}
              </View>
              <View style={styles.accountCard}>
                <Text style={styles.sectionTitle}>Office verification</Text>
                <Text style={styles.noticeText}>
                  Contact support to confirm the current verification location
                  and appointment details before travelling.
                </Text>
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                disabled={officeRequestState !== "idle"}
                onPress={() => void requestOfficeVerification()}
                style={[
                  styles.officeButton,
                  officeRequestState === "sent" && { opacity: 0.6 },
                ]}
              >
                <Ionicons
                  name={
                    officeRequestState === "sent"
                      ? "checkmark-circle"
                      : "business-outline"
                  }
                  size={17}
                  color={tokens.colors.blue}
                />
                <Text style={styles.secondaryLabel}>
                  {officeRequestState === "sent"
                    ? "Office review requested — bring your documents"
                    : officeRequestState === "sending"
                      ? "Submitting request…"
                      : "Request office verification review"}
                </Text>
              </TouchableOpacity>
              {officeRequestState === "sent" ? (
                <Text style={styles.noticeText}>
                  Your application is now in the Vonix office review queue.
                  Bring your Account ID and original documents to be verified
                  on the spot.
                </Text>
              ) : null}
              {error ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {error}
                </Text>
              ) : null}
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setOfficeMode(false)}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryLabel}>
                  Back to verification choices
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => {
                  setError("");
                  setOfficeMode(false);
                }}
                style={styles.primaryButton}
              >
                <Text style={styles.primaryLabel}>
                  Changed your mind? Switch to Instant In-App Verification
                </Text>
              </TouchableOpacity>
            </>
          )}
        </ScrollView>
      ) : null}
      {stage === "business" ? (
        <ScrollView style={styles.introScroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Text style={styles.title}>Armenian business registration</Text>
          <Text style={styles.body}>
            Enter your legal entity details. TIN is the 8-digit Armenian
            taxpayer number (ՀՎՀՀ).
          </Text>
          <Text style={styles.sectionTitle}>Legal entity type</Text>
          <View style={styles.chipRow}>
            {(["LLC", "IE", "SOLE_PROPRIETOR", "OTHER"] as const).map((option) => (
              <TouchableOpacity
                key={option}
                style={[styles.chip, business.legalEntityType === option && styles.chipActive]}
                onPress={() => setBusiness((b) => ({ ...b, legalEntityType: option }))}
              >
                <Text style={[styles.chipText, business.legalEntityType === option && styles.chipTextActive]}>{option.replace("_", " ")}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.sectionTitle}>Tax ID / TIN (8 digits)</Text>
          <TextInput
            style={styles.input}
            value={business.tin}
            onChangeText={(v) => setBusiness((b) => ({ ...b, tin: v.replace(/\D/g, "").slice(0, 8) }))}
            placeholder="12345678"
            placeholderTextColor={tokens.colors.muted}
            keyboardType="number-pad"
            maxLength={8}
          />
          <Text style={styles.sectionTitle}>Bank IBAN (optional)</Text>
          <TextInput
            style={styles.input}
            value={business.iban}
            onChangeText={(v) => setBusiness((b) => ({ ...b, iban: v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 34) }))}
            placeholder="AM00 0000 0000 0000 0000 0000"
            placeholderTextColor={tokens.colors.muted}
            autoCapitalize="characters"
          />
          <Text style={styles.sectionTitle}>Idram payout phone (optional)</Text>
          <TextInput
            style={styles.input}
            value={business.idramPhone}
            onChangeText={(v) => setBusiness((b) => ({ ...b, idramPhone: v }))}
            placeholder="+374XXXXXXXX"
            placeholderTextColor={tokens.colors.muted}
            keyboardType="phone-pad"
          />
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
          ) : null}
          <Button
            busy={busy}
            label="Continue to document capture"
            onPress={() => {
              if (!business.legalEntityType) { setError("Choose a legal entity type."); return; }
              if (!/^\d{8}$/.test(business.tin)) { setError("TIN must be exactly 8 digits."); return; }
              if (business.iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(business.iban)) { setError("Enter a valid IBAN or leave it empty."); return; }
              if (business.idramPhone && !/^\+374\d{8}$/.test(business.idramPhone)) { setError("Idram phone must be +374 followed by 8 digits."); return; }
              setError("");
              setStage("documents");
            }}
          />
        </ScrollView>
      ) : null}
      {stage === "documents" && currentDocument ? (
        <View style={styles.captureContent}>
          <View style={styles.progressRow}>
            <Text style={styles.progress}>{documents.length} captured</Text>
          </View>
          <Text style={styles.title}>{currentDocument.title}</Text>
          <Text style={styles.body}>
            Place the original document inside the frame. Keep all edges visible
            and avoid glare.
          </Text>
          <View style={styles.cameraFrame}>
            <CameraView
              ref={cameraRef}
              style={StyleSheet.absoluteFill}
              facing="back"
              mode="picture"
            />
            <View pointerEvents="none" style={styles.documentGuide} />
          </View>
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : null}
          <Button
            busy={busy}
            label="Capture document"
            onPress={() => void captureDocument()}
          />
          <Text style={styles.caption}>
            The secure service checks document text, dates, consistency and
            authenticity. A photo alone does not verify a document.
          </Text>
        </View>
      ) : null}
      {stage === "liveness" ? (
        <View style={styles.captureContent}>
          <Text style={styles.title}>Follow these prompts on camera</Text>
          <Text style={styles.body}>
            Keep your face centered. Perform each prompt naturally while
            recording one continuous clip.
          </Text>
          <View style={[styles.cameraFrame, styles.selfieFrame]}>
            <CameraView
              ref={cameraRef}
              style={StyleSheet.absoluteFill}
              facing="front"
              mode="video"
              mute
            />
            <View pointerEvents="none" style={styles.faceGuide} />
          </View>
          <View style={styles.challengeList}>
            {challenge?.gestures.map((gesture, index) => (
              <View key={`${gesture}-${index}`} style={styles.challengeRow}>
                <View style={styles.challengeNumber}>
                  <Text style={styles.challengeNumberText}>{index + 1}</Text>
                </View>
                <Text style={styles.challengeText}>{gestureText[gesture]}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.caption}>
            One-time server challenge · expires{" "}
            {challenge
              ? new Date(challenge.expiresAt).toLocaleTimeString()
              : ""}
          </Text>
          {challengeExpired ? (
            <Text accessibilityRole="alert" style={styles.error}>
              Challenge expired. Start a new verification session.
            </Text>
          ) : null}
          {videoUri ? (
            <View style={styles.successNotice}>
              <Ionicons
                name="checkmark-circle"
                size={20}
                color={tokens.colors.success}
              />
              <Text style={styles.noticeText}>
                Continuous liveness clip captured.
              </Text>
            </View>
          ) : null}
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : null}
          {isRecording ? (
            <Button busy={false} label="Stop recording" onPress={stopVideo} />
          ) : videoUri ? (
            <Button
              busy={busy}
              label="Submit securely for review"
              onPress={() => void submit()}
            />
          ) : (
            <Button
              busy={busy}
              label="Record liveness video"
              onPress={() => void startVideo()}
            />
          )}
        </View>
      ) : null}
      {stage === "review" ? (
        <ScrollView
          style={styles.introScroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.heroIcon}>
            <Ionicons
              name={
                result?.status === "rejected" || result?.status === "on_hold"
                  ? "alert-circle-outline"
                  : "time-outline"
              }
              size={30}
              color={
                result?.status === "rejected" || result?.status === "on_hold"
                  ? tokens.colors.danger
                  : tokens.colors.blue
              }
            />
          </View>
          <Text style={styles.title}>
            {result?.status === "approved"
              ? "Identity verified"
              : result?.status === "on_hold"
              ? "Action required"
              : result?.status === "rejected"
              ? "More information is needed"
              : result?.status === "activation_in_process"
              ? "Activation in Process"
              : "Review in progress"}
          </Text>
          <Text style={styles.body}>
            {result?.status === "approved" &&
            (role === "retail_shop" || role === "grocery_store")
              ? "Your identity verification is approved. Store registration, catalog, and order operations must be enabled by Vonix Retail before you can manage a shop here."
              : result?.status === "rejected"
              ? "The verification service could not approve this submission. Start a new review with clear, unaltered documents."
              : result?.status === "on_hold"
              ? "Your application is on hold. Re-upload only the requested items below."
              : result?.status === "activation_in_process"
              ? "All required documents were submitted successfully. The KYC Department is reviewing your account — estimated verification time: 24 to 36 hours. Online dispatch stays locked until approval."
              : "Your evidence was submitted to Vonix for review. Dispatch remains locked until the verification service confirms approval."}
          </Text>
          {result?.status === "on_hold" ? (
            <View style={[styles.notice, { borderColor: tokens.colors.blue }]}>
              <Ionicons
                name="information-circle-outline"
                size={18}
                color={tokens.colors.blue}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.noticeText}>
                  {result.holdMessage || "Please update the requested verification documents."}
                </Text>
                {result.holdChecklist?.map((item) => (
                  <Text key={item} style={styles.noticeText}>- {item}</Text>
                ))}
              </View>
            </View>
          ) : null}
          {result?.status === "rejected" && result.declineReason ? (
            <View style={[styles.notice, { borderColor: tokens.colors.danger }]}>
              <Ionicons
                name="alert-circle-outline"
                size={18}
                color={tokens.colors.danger}
              />
              <Text style={styles.noticeText}>
                Decline reason: {result.declineReason}
              </Text>
            </View>
          ) : null}
          {result?.status === "pending" || result?.status === "on_hold" ? (
            <>
              <View style={[styles.notice, styles.restrictionNotice]}>
                <Ionicons
                  name="lock-closed-outline"
                  size={18}
                  color={tokens.colors.blue}
                />
                <Text style={styles.noticeText}>
                  Active account required. Please complete your identity/business
                  verification to unlock full access to all Vonix services and
                  start receiving orders.
                </Text>
              </View>
              <Button
                busy={busy}
                label={result?.status === "on_hold" ? "Re-upload requested items" : "Start Instant In-App Verification"}
                onPress={() => {
                  setOfficeMode(false);
                  void begin();
                }}
              />
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => {
                  setOfficeMode(true);
                  setStage("intro");
                }}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryLabel}>
                  View In-Office Verification Guide & Account ID
                </Text>
              </TouchableOpacity>
            </>
          ) : null}
          {result?.referenceId ? (
            <Text style={styles.reference}>Reference {result.referenceId}</Text>
          ) : null}
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : null}
          <Button
            busy={busy}
            label="Refresh status"
            onPress={() => void refreshStatus()}
          />
          {result?.status === "activation_in_process" ? (
            <View style={[styles.notice, styles.restrictionNotice]}>
              <Ionicons
                name="time-outline"
                size={18}
                color={tokens.colors.blue}
              />
              <Text style={styles.noticeText}>
                Estimated verification time: 24 to 36 hours. You will receive a
                push notification as soon as the KYC Department approves or
                declines your account.
              </Text>
            </View>
          ) : null}
          {result?.status === "rejected" ? (
            <>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setStage("intro")}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryLabel}>Try Again — re-upload documents</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => router.push("/kyc-offices" as never)}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryLabel}>Visit Office for In-Person Verification</Text>
              </TouchableOpacity>
            </>
          ) : null}
        </ScrollView>
      ) : null}
    </SafeAreaView>
  );
}

function Button({
  busy,
  label,
  onPress,
}: {
  busy: boolean;
  label: string;
  onPress: () => void;
}) {
  const { tokens, styles } = useIdentityVerificationTheme();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={[styles.primaryButton, busy && styles.disabled]}
    >
      {busy ? (
        <ActivityIndicator color={tokens.colors.onPrimary} />
      ) : (
        <Text style={styles.primaryLabel}>{label}</Text>
      )}
    </TouchableOpacity>
  );
}

function useIdentityVerificationTheme() {
  const tokens = useTokens();
  return { tokens, styles: createStyles(tokens) };
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  introScroll: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "center", padding: tokens.spacing.screen, gap: tokens.spacing.md },
  captureContent: { flex: 1, padding: tokens.spacing.lg, gap: tokens.spacing.sm },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: tokens.spacing.md },
  heroIcon: {
    width: 72,
    height: 72,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.blueSoft,
  },
  title: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, lineHeight: tokens.typography.sectionTitle.lineHeight, fontWeight: "700" },
  body: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  notice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.blueSoft,
  },
  restrictionNotice: {
    borderWidth: 1,
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.blueTint,
  },
  successNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.successSoft,
  },
  noticeText: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
  },
  accountCard: {
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  accountLabel: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  accountValue: {
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle.fontSize,
    fontWeight: "700",
    letterSpacing: 1.2,
  },
  sectionTitle: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  checklistRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  officeButton: {
    flexDirection: "row",
    gap: 8,
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  input: {
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    marginBottom: 14,
    backgroundColor: tokens.colors.surface,
  },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 16 },
  chip: {
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipActive: { borderColor: tokens.colors.blue, backgroundColor: tokens.colors.blueSoft ?? tokens.colors.surface },
  chipText: { color: tokens.colors.muted, fontSize: tokens.typography.body.fontSize },
  chipTextActive: { color: tokens.colors.blue, fontWeight: "600" },
  primaryButton: {
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: tokens.spacing.md,
    marginTop: tokens.spacing.xxs,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  primaryLabel: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
    textAlign: "center",
  },
  disabled: { opacity: 0.65 },
  secondaryButton: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  pathwayCard: {
    minHeight: 96,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  pathwayIcon: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.blueSoft,
  },
  pathwayCopy: { flex: 1, gap: tokens.spacing.xs },
  pathwayTitle: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  secondaryLabel: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  error: { color: tokens.colors.danger, fontSize: 12, lineHeight: 17 },
  eyebrow: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  progressRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  progress: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  cameraFrame: {
    flex: 1,
    minHeight: 250,
    maxHeight: 430,
    position: "relative",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
    backgroundColor: "#101827",
  },
  documentGuide: {
    width: "82%",
    height: "64%",
    borderWidth: 2,
    borderColor: tokens.colors.onPrimary,
    borderRadius: 18,
  },
  selfieFrame: { minHeight: 260, maxHeight: 360, borderRadius: 140 },
  faceGuide: {
    width: 180,
    height: 220,
    borderWidth: 2,
    borderColor: tokens.colors.onPrimary,
    borderRadius: 100,
  },
  caption: { color: tokens.colors.muted, fontSize: 11, lineHeight: 16 },
  challengeList: { gap: 6 },
  challengeRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  challengeNumber: {
    width: 25,
    height: 25,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: tokens.colors.blueSoft,
  },
  challengeNumberText: {
    color: tokens.colors.blue,
    fontSize: 12,
    fontWeight: "700",
  },
  challengeText: { color: tokens.colors.text, fontSize: 13, fontWeight: "700" },
  reference: { color: tokens.colors.muted, fontSize: 11, fontWeight: "700" },
});
