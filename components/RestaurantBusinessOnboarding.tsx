import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import { ActivityIndicator, Linking, ScrollView, Share, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PartnerAccessGate } from "@/components/PartnerAccessGate";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { useAppTheme } from "@/services/theme";
import {
  getRestaurantBusinessStatus,
  submitRestaurantRegistration,
} from "@/services/restaurant";
import {
  searchPlaces,
  type PlaceSearchResult,
} from "@/services/locationSearch";
import { getPartnerRole, type PartnerRole } from "@/services/partnerOnboarding";

const MERCHANT_ROLES: readonly PartnerRole[] = [
  "restaurant",
  "retail_shop",
  "grocery_store",
];
const OFFICE_DOCUMENTS: Record<PartnerRole, string[]> = {
  restaurant: [
    "Business license",
    "Tax registration",
    "Health permit",
    "Owner ID",
    "Corporate bank document",
  ],
  retail_shop: [
    "Business license",
    "Tax registration",
    "Health permit (if applicable)",
    "Owner ID",
    "Corporate bank document",
  ],
  grocery_store: [
    "Business license",
    "Tax registration",
    "Health permit",
    "Owner ID",
    "Corporate bank document",
  ],
  ride_driver: [],
  cargo_driver: [],
  moped_courier: [],
};
type DocumentKind =
  | "foodSafety"
  | "businessRegistration"
  | "taxRegistration"
  | "ownerId";

export function RestaurantBusinessOnboarding() {
  const { themeColors, styles } = useMerchantOnboardingTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ pathway?: string }>();
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [legalName, setLegalName] = useState("");
  const [taxId, setTaxId] = useState("");
  const [bankIban, setBankIban] = useState("");
  const [businessAddress, setBusinessAddress] = useState("");
  const [selectedBusinessLocation, setSelectedBusinessLocation] =
    useState<PlaceSearchResult | null>(null);
  const [addressSuggestions, setAddressSuggestions] = useState<
    PlaceSearchResult[]
  >([]);
  const [searchingAddress, setSearchingAddress] = useState(false);
  const addressSearchController = useRef<AbortController | null>(null);
  const [foodSafetyUri, setFoodSafetyUri] = useState("");
  const [businessRegistrationUri, setBusinessRegistrationUri] = useState("");
  const [taxRegistrationUri, setTaxRegistrationUri] = useState("");
  const [ownerIdUri, setOwnerIdUri] = useState("");
  const [accountId, setAccountId] = useState("");
  const [copiedAccountId, setCopiedAccountId] = useState(false);
  const [verificationReason, setVerificationReason] = useState("");
  const [verificationStatus, setVerificationStatus] = useState<
    "not_started" | "pending" | "approved" | "rejected"
  >("not_started");
  const [partnerRole, setPartnerRole] = useState<PartnerRole>("restaurant");
  const [cameraDocument, setCameraDocument] = useState<DocumentKind | null>(
    null
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [pathway, setPathway] = useState<
    "loading" | "choice" | "office" | "online" | "review"
  >("loading");

  React.useEffect(() => {
    addressSearchController.current?.abort();
    if (
      businessAddress.trim().length < 2 ||
      selectedBusinessLocation?.label === businessAddress
    ) {
      return;
    }

    const controller = new AbortController();
    addressSearchController.current = controller;
    const timeout = setTimeout(() => {
      setSearchingAddress(true);
      void searchPlaces(businessAddress, controller.signal)
        .then((results) => {
          if (!controller.signal.aborted) setAddressSuggestions(results);
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted) return;
          console.error("Merchant address search failed.", cause);
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not search for this address."
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearchingAddress(false);
        });
    }, 350);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [businessAddress, selectedBusinessLocation]);

  React.useEffect(() => {
    let active = true;
    Promise.all([getRestaurantBusinessStatus(), getPartnerRole()])
      .then(([status, role]) => {
        if (!active) return;
        if (role) setPartnerRole(role);
        setAccountId(status.accountId);
        setVerificationReason(status.reason ?? "");
        setVerificationStatus(status.status);
        setPending(status.status === "pending");
        setPathway(
          params.pathway === "office" || params.pathway === "online"
            ? params.pathway
            : status.status === "pending"
              ? "review"
              : "choice"
        );
        if (status.status === "approved") {
          router.replace(role === "restaurant" ? "/restaurant" : "/dashboard");
        }
      })
      .catch((cause: unknown) => {
        if (!active) return;
        console.error(
          "Could not load restaurant business review status.",
          cause
        );
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not load business review status."
        );
        setPathway("choice");
      });
    return () => {
      active = false;
    };
  }, [params.pathway, router]);

  React.useEffect(() => {
    if (!pending) return;
    let active = true;
    const timer = setInterval(() => {
      void getRestaurantBusinessStatus()
        .then((status) => {
          if (!active) return;
          setAccountId(status.accountId);
          setVerificationStatus(status.status);
          setVerificationReason(status.reason ?? "");
          if (status.status === "approved") {
            setPending(false);
            router.replace(partnerRole === "restaurant" ? "/restaurant" : "/dashboard");
          } else if (status.status === "rejected") {
            setPending(false);
            setPathway("choice");
          }
        })
        .catch((cause: unknown) => {
          console.warn("Could not refresh merchant business verification.", cause);
        });
    }, 15_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [partnerRole, pending, router]);

  const captureDocument = async (kind: DocumentKind) => {
    try {
      if (!permission?.granted) {
        const granted = await requestPermission();
        if (!granted.granted)
          throw new Error(
            "Camera access is required to scan business documents."
          );
      }
      setCameraDocument(kind);
    } catch (cause) {
      console.error("Could not open business document camera.", cause);
      setError(
        cause instanceof Error ? cause.message : "Could not open the camera."
      );
    }
  };

  const takeDocumentPhoto = async () => {
    if (!cameraDocument || !cameraRef.current) {
      setError("Camera is not ready.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.9,
        exif: false,
      });
      if (!photo?.uri) throw new Error("The camera did not return an image.");
      if (cameraDocument === "foodSafety") setFoodSafetyUri(photo.uri);
      else if (cameraDocument === "businessRegistration")
        setBusinessRegistrationUri(photo.uri);
      else if (cameraDocument === "taxRegistration")
        setTaxRegistrationUri(photo.uri);
      else setOwnerIdUri(photo.uri);
      setCameraDocument(null);
    } catch (cause) {
      console.error("Business document capture failed.", cause);
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not capture the document."
      );
    } finally {
      setSaving(false);
    }
  };

  const submit = async () => {
    setSaving(true);
    setError("");
    try {
      const result = await submitRestaurantRegistration({
        legalName,
        taxId,
        bankIban,
        address: selectedBusinessLocation?.label ?? "",
        latitude: selectedBusinessLocation?.location.lat ?? Number.NaN,
        longitude: selectedBusinessLocation?.location.lng ?? Number.NaN,
        foodSafetyCertificateUri: foodSafetyUri,
        businessRegistrationUri,
        taxRegistrationUri,
        ownerIdUri,
      });
      setPending(result.status === "pending");
      setAccountId(result.accountId);
      setVerificationStatus(result.status);
      setPathway(result.status === "pending" ? "review" : "choice");
      if (result.status === "approved") router.replace("/restaurant");
    } catch (cause) {
      console.error("Restaurant business onboarding failed.", cause);
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not submit restaurant onboarding."
      );
    } finally {
      setSaving(false);
    }
  };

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
        setError("Choose Copy in the share menu to copy your business Account ID.");
        await Share.share({
          title: "Vonix Business Account ID",
          message: accountId,
        });
      } catch (shareError) {
        console.error("Could not open the business Account ID share menu.", shareError);
        setError(
          "Could not open the share menu. Select the Account ID text and copy it manually."
        );
      }
    }
  };

  const openOfficeMap = async () => {
    try {
      await Linking.openURL(
        "https://maps.apple.com/?q=Vonix%20Yerevan%20Headquarters"
      );
    } catch (cause) {
      console.error("Could not open the merchant office map.", cause);
      setError("Maps could not be opened on this device.");
    }
  };

  return (
    <PartnerAccessGate
      allowedRoles={MERCHANT_ROLES}
      requireBusinessApproval={false}
    >
      <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
        <ScreenHeader
          title={
            partnerRole === "restaurant"
              ? "Restaurant business setup"
              : "Merchant business verification"
          }
          buttonMode="back"
          onClose={() =>
            router.replace(
              partnerRole === "restaurant" ? "/restaurant" : "/dashboard"
            )
          }
        />
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {pathway === "loading" ? (
            <View style={styles.pending}>
              <ActivityIndicator size="large" color={themeColors.blue} />
              <Text style={styles.body}>
                Loading your business verification options…
              </Text>
            </View>
          ) : pathway === "choice" ? (
            <>
              <View style={styles.heroIcon}>
                <Ionicons
                  name="business-outline"
                  size={27}
                  color={themeColors.blue}
                />
              </View>
              <Text style={styles.title}>Verify your business</Text>
              <Text style={styles.intro}>
                Choose an in-app document submission or an in-person office
                review. Your account is not marked under review until a complete
                application is submitted.
              </Text>
              <AccountIdCard
                accountId={accountId}
                copied={copiedAccountId}
                onCopy={() => void copyAccountId()}
              />
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setPathway("online")}
                style={styles.pathwayCard}
              >
                <View style={styles.pathwayIcon}>
                  <Ionicons
                    name="scan-outline"
                    size={22}
                    color={themeColors.blue}
                  />
                </View>
                <View style={styles.pathwayCopy}>
                  <Text style={styles.pathwayTitle}>
                    Verify Instantly Online
                  </Text>
                  <Text style={styles.body}>
                    Scan your business and owner documents, then submit securely
                    for Ballerine KYB review.
                  </Text>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={20}
                  color={themeColors.muted}
                />
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setPathway("office")}
                style={styles.pathwayCard}
              >
                <View style={styles.pathwayIcon}>
                  <Ionicons
                    name="business-outline"
                    size={22}
                    color={themeColors.blue}
                  />
                </View>
                <View style={styles.pathwayCopy}>
                  <Text style={styles.pathwayTitle}>
                    Verify at Office / In-Person
                  </Text>
                  <Text style={styles.body}>
                    Bring original business documents and show your Account ID.
                  </Text>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={20}
                  color={themeColors.muted}
                />
              </TouchableOpacity>
              {error ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {error}
                </Text>
              ) : null}
            </>
          ) : pathway === "office" ? (
            <>
              <AccountIdCard
                accountId={accountId}
                copied={copiedAccountId}
                onCopy={() => void copyAccountId()}
              />
              <View style={styles.officeCard}>
                <Text style={styles.sectionTitle}>
                  Bring these original documents
                </Text>
                {(OFFICE_DOCUMENTS[partnerRole] ?? []).map((document) => (
                  <View key={document} style={styles.officeChecklistRow}>
                    <Ionicons
                      name="checkmark-circle-outline"
                      size={18}
                      color={themeColors.blue}
                    />
                    <Text style={styles.body}>{document}</Text>
                  </View>
                ))}
              </View>
              <View style={styles.officeCard}>
                <Text style={styles.sectionTitle}>Vonix Yerevan office</Text>
                <Text style={styles.body}>
                  The confirmed street address and office phone number are not
                  listed in the app yet. Please confirm the address, phone, and
                  working hours before travelling.
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => void openOfficeMap()}
                  style={styles.officeMapButton}
                >
                  <Ionicons
                    name="map-outline"
                    size={18}
                    color={themeColors.blue}
                  />
                  <Text style={styles.officeMapLabel}>
                    Search Vonix Yerevan in Apple Maps
                  </Text>
                </TouchableOpacity>
                <Text style={styles.caption}>
                  This is an approximate search, not a confirmed office
                  location.
                </Text>
              </View>
              {error ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {error}
                </Text>
              ) : null}
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setPathway("choice")}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryLabel}>
                  Back to verification choices
                </Text>
              </TouchableOpacity>
              <ActionButton
                label="Changed your mind? Switch to Instant In-App Verification"
                busy={false}
                onPress={() => setPathway("online")}
              />
            </>
          ) : pathway === "review" ? (
            <View style={styles.pending}>
              <Ionicons name="lock-closed-outline" size={30} color={themeColors.blue} />
              <Text style={styles.title}>Active account required</Text>
              <Text accessibilityRole="alert" style={styles.restrictionNotice}>
                Active account required. Please complete your identity/business
                verification to unlock full access to all Vonix services and
                start receiving orders.
              </Text>
              <Text style={styles.body}>
                Your business information is being reviewed. Shop and order
                operations remain locked until approval.
              </Text>
              <AccountIdCard
                accountId={accountId}
                copied={copiedAccountId}
                onCopy={() => void copyAccountId()}
              />
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setPathway("online")}
                style={styles.pathwayCard}
              >
                <Ionicons name="scan-outline" size={21} color={themeColors.blue} />
                <View style={styles.pathwayCopy}>
                  <Text style={styles.pathwayTitle}>
                    Start Instant In-App Verification
                  </Text>
                  <Text style={styles.body}>
                    Continue the secure business document review.
                  </Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setPathway("office")}
                style={styles.pathwayCard}
              >
                <Ionicons name="business-outline" size={21} color={themeColors.blue} />
                <View style={styles.pathwayCopy}>
                  <Text style={styles.pathwayTitle}>
                    View In-Office Verification Guide & Account ID
                  </Text>
                  <Text style={styles.body}>
                    See the document checklist and office directions.
                  </Text>
                </View>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setPathway("choice")}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryLabel}>
                  Back to verification choices
                </Text>
              </TouchableOpacity>
              <AccountIdCard
                accountId={accountId}
                copied={copiedAccountId}
                onCopy={() => void copyAccountId()}
              />
              <Text style={styles.intro}>
                Submit your legal details, settlement IBAN, business
                registration, tax registration, health permit, and owner ID.
                Bank details are encrypted before persistence.
              </Text>
              <Text style={styles.fieldLabel}>BUSINESS LOCATION</Text>
              <TextInput
                autoCapitalize="words"
                onChangeText={(value) => {
                  setBusinessAddress(value);
                  setSelectedBusinessLocation(null);
                  setAddressSuggestions([]);
                  setSearchingAddress(false);
                  setError("");
                }}
                placeholder="Search the business address in Yerevan"
                placeholderTextColor="#8D98A8"
                style={styles.input}
                value={businessAddress}
              />
              {searchingAddress ? (
                <ActivityIndicator color={themeColors.blue} />
              ) : null}
              {addressSuggestions.length > 0 ? (
                <View style={styles.suggestions}>
                  {addressSuggestions.slice(0, 5).map((suggestion) => (
                    <TouchableOpacity
                      accessibilityRole="button"
                      key={suggestion.id}
                      onPress={() => {
                        setBusinessAddress(suggestion.label);
                        setSelectedBusinessLocation(suggestion);
                        setAddressSuggestions([]);
                        setSearchingAddress(false);
                        setError("");
                      }}
                      style={styles.suggestion}
                    >
                      <Ionicons
                        name="location-outline"
                        size={17}
                        color={themeColors.blue}
                      />
                      <View style={styles.suggestionCopy}>
                        <Text style={styles.suggestionTitle}>
                          {suggestion.label}
                        </Text>
                        {suggestion.subtitle ? (
                          <Text style={styles.suggestionSubtitle}>
                            {suggestion.subtitle}
                          </Text>
                        ) : null}
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
              {selectedBusinessLocation ? (
                <Text style={styles.locationConfirmed}>
                  Location selected · {selectedBusinessLocation.label}
                </Text>
              ) : null}
              <Text style={styles.fieldLabel}>LEGAL BUSINESS NAME</Text>
              <TextInput
                autoCapitalize="words"
                onChangeText={setLegalName}
                placeholder="Restaurant legal name"
                placeholderTextColor="#8D98A8"
                style={styles.input}
                value={legalName}
              />
              <Text style={styles.fieldLabel}>TAX IDENTIFICATION</Text>
              <TextInput
                keyboardType="number-pad"
                onChangeText={setTaxId}
                placeholder="Tax ID"
                placeholderTextColor="#8D98A8"
                style={styles.input}
                value={taxId}
              />
              <Text style={styles.fieldLabel}>SETTLEMENT ACCOUNT</Text>
              <TextInput
                autoComplete="off"
                autoCapitalize="characters"
                onChangeText={setBankIban}
                placeholder="Settlement account number"
                placeholderTextColor="#8D98A8"
                style={styles.input}
                value={bankIban}
              />
              <DocumentButton
                label="Food safety certificate"
                captured={Boolean(foodSafetyUri)}
                onPress={() => void captureDocument("foodSafety")}
              />
              <DocumentButton
                label="Business license / registration"
                captured={Boolean(businessRegistrationUri)}
                onPress={() => void captureDocument("businessRegistration")}
              />
              <DocumentButton
                label="Tax registration certificate"
                captured={Boolean(taxRegistrationUri)}
                onPress={() => void captureDocument("taxRegistration")}
              />
              <DocumentButton
                label="Business owner identity document"
                captured={Boolean(ownerIdUri)}
                onPress={() => void captureDocument("ownerId")}
              />
              {verificationStatus === "rejected" && verificationReason ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  Review feedback: {verificationReason}
                </Text>
              ) : null}
              {error ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {error}
                </Text>
              ) : null}
              <ActionButton
                label="Submit for business review"
                busy={saving}
                onPress={() => void submit()}
              />
            </>
          )}
        </ScrollView>
        {cameraDocument ? (
          <View style={styles.camera}>
            <CameraView
              ref={cameraRef}
              style={StyleSheet.absoluteFill}
              facing="back"
              mode="picture"
            />
            <View style={styles.cameraButtons}>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setCameraDocument(null)}
                style={styles.cameraCancel}
              >
                <Ionicons name="close" size={22} color={Theme.brand.white} />
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => void takeDocumentPhoto()}
                style={styles.cameraCapture}
              >
                {saving ? (
                    <ActivityIndicator color={Theme.brand.white} />
                ) : (
                    <Ionicons name="camera" size={22} color={Theme.brand.white} />
                )}
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </SafeAreaView>
    </PartnerAccessGate>
  );
}

function DocumentButton({
  label,
  captured,
  onPress,
}: {
  label: string;
  captured: boolean;
  onPress: () => void;
}) {
  const { themeColors, styles } = useMerchantOnboardingTheme();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={onPress}
      style={styles.documentButton}
    >
      <Ionicons
        name={captured ? "checkmark-circle" : "camera-outline"}
        size={20}
        color={captured ? "#39D98A" : Theme.brand.blue}
      />
      <Text style={styles.documentText}>{label}</Text>
      <Text style={captured ? styles.captured : styles.capture}>
        {captured ? "Captured" : "Scan"}
      </Text>
    </TouchableOpacity>
  );
}

function ActionButton({
  label,
  busy,
  onPress,
}: {
  label: string;
  busy: boolean;
  onPress: () => void;
}) {
  const { styles } = useMerchantOnboardingTheme();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={styles.action}
    >
      {busy ? (
        <ActivityIndicator color={Theme.brand.white} />
      ) : (
        <Text style={styles.actionText}>{label}</Text>
      )}
    </TouchableOpacity>
  );
}

function AccountIdCard({
  accountId,
  copied,
  onCopy,
}: {
  accountId: string;
  copied: boolean;
  onCopy: () => void;
}) {
  const { themeColors, styles } = useMerchantOnboardingTheme();
  return (
    <View style={styles.accountCard}>
      <Text style={styles.accountLabel}>MERCHANT ACCOUNT ID</Text>
      <Text selectable style={styles.accountValue}>
        {accountId || "Loading Account ID…"}
      </Text>
      <TouchableOpacity
        accessibilityRole="button"
        disabled={!accountId}
        onPress={onCopy}
        style={styles.officeMapButton}
      >
        <Ionicons
          name={copied ? "checkmark-circle-outline" : "copy-outline"}
          size={17}
          color={themeColors.blue}
        />
        <Text style={styles.officeMapLabel}>
          {copied ? "Account ID copied" : "Copy ID"}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

export default function RestaurantBusinessOnboardingRoute() {
  return <RestaurantBusinessOnboarding />;
}

function useMerchantOnboardingTheme() {
  const { darkMode } = useAppTheme();
  const themeColors = darkMode ? Theme.palette.dark : Theme.palette.light;
  return { themeColors, styles: createStyles(themeColors) };
}

const createStyles = (themeColors: ThemePalette) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: themeColors.background },
  content: { flex: 1, gap: Theme.spacing.md, padding: Theme.spacing.lg },
  intro: {
    color: themeColors.muted,
    fontSize: Theme.typography.bodySmall.fontSize,
    lineHeight: Theme.typography.bodySmall.lineHeight,
    marginBottom: Theme.spacing.xs,
  },
  fieldLabel: {
    color: themeColors.muted,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
    letterSpacing: 0.3,
    marginBottom: -Theme.spacing.xs,
  },
  input: {
    minHeight: 52,
    paddingHorizontal: Theme.spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themeColors.border,
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.white,
    color: themeColors.text,
    fontSize: Theme.typography.bodySmall.fontSize,
  },
  suggestions: {
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themeColors.border,
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.white,
  },
  suggestion: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.sm,
    paddingHorizontal: Theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: themeColors.border,
  },
  suggestionCopy: { flex: 1, gap: 3 },
  suggestionTitle: {
    color: themeColors.text,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
  },
  suggestionSubtitle: { color: themeColors.muted, fontSize: Theme.typography.bodySmall.fontSize },
  locationConfirmed: { color: themeColors.success, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  documentButton: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.sm,
    paddingHorizontal: Theme.spacing.md,
    borderRadius: Theme.radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themeColors.border,
    backgroundColor: themeColors.white,
  },
  documentText: {
    flex: 1,
    color: themeColors.text,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
  },
  captured: { color: themeColors.success, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  capture: { color: themeColors.blue, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  error: { color: themeColors.danger, fontSize: 12, lineHeight: 18 },
  action: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    marginTop: Theme.spacing.xs,
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.blue,
  },
  actionText: { color: Theme.brand.white, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
  pending: {
    flex: 1,
    justifyContent: "center",
    alignItems: "flex-start",
    gap: Theme.spacing.md,
  },
  restrictionNotice: {
    padding: 14,
    borderRadius: Theme.radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themeColors.blue,
    backgroundColor: themeColors.blueTint,
    color: themeColors.text,
    fontSize: 13,
    fontWeight: "700",
    lineHeight: 20,
  },
  accountCard: {
    gap: Theme.spacing.xs,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themeColors.border,
    backgroundColor: themeColors.white,
  },
  accountLabel: {
    color: themeColors.muted,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  accountValue: {
    color: themeColors.text,
    fontSize: Theme.typography.heading.fontSize,
    fontWeight: "700",
    letterSpacing: 1,
  },
  heroIcon: {
    width: 58,
    height: 58,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.card,
    backgroundColor: themeColors.blueSoft,
  },
  sectionTitle: { color: themeColors.text, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
  pathwayCard: {
    minHeight: 96,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.md,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.white,
  },
  pathwayIcon: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.inner,
    backgroundColor: themeColors.blueSoft,
  },
  pathwayCopy: { flex: 1, gap: Theme.spacing.xs },
  pathwayTitle: { color: themeColors.text, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
  officeCard: {
    gap: Theme.spacing.sm,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.white,
  },
  officeChecklistRow: { flexDirection: "row", alignItems: "center", gap: Theme.spacing.sm },
  officeMapButton: {
    minHeight: Theme.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Theme.spacing.sm,
    paddingHorizontal: Theme.spacing.md,
    borderRadius: Theme.radii.button,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.white,
  },
  officeMapLabel: { color: themeColors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  secondaryButton: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.button,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.white,
  },
  secondaryLabel: { color: themeColors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  caption: { color: themeColors.muted, fontSize: Theme.typography.bodySmall.fontSize, lineHeight: Theme.typography.bodySmall.lineHeight },
  title: { color: themeColors.text, fontSize: Theme.typography.heading.fontSize, lineHeight: Theme.typography.heading.lineHeight, fontWeight: "700" },
  body: { color: themeColors.muted, fontSize: Theme.typography.bodySmall.fontSize, lineHeight: Theme.typography.bodySmall.lineHeight },
  camera: { ...StyleSheet.absoluteFill, backgroundColor: "#000000" },
  cameraButtons: {
    position: "absolute",
    left: 22,
    right: 22,
    bottom: 36,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cameraCancel: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
    backgroundColor: "#202020",
  },
  cameraCapture: {
    width: 64,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    backgroundColor: themeColors.blue,
  },
});
