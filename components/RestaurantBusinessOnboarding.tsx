import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, Share, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PartnerAccessGate } from "@/components/PartnerAccessGate";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useAppTheme } from "@/services/theme";
import {
  getRestaurantBusinessStatus,
  saveMerchantOrganization,
  submitRestaurantRegistration,
  type MerchantOrganizationCategory,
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
  fleet: [],
};
type DocumentKind =
  | "foodSafety"
  | "businessRegistration"
  | "taxRegistration"
  | "ownerId";

const ORGANIZATION_CATEGORIES: {
  value: MerchantOrganizationCategory;
  label: string;
}[] = [
  { value: "FOOD", label: "Restaurant" },
  { value: "GROCERY", label: "Grocery / Market" },
  { value: "PHARMACY", label: "Pharmacy" },
  { value: "SHOP", label: "Shop" },
  { value: "BEAUTY", label: "Beauty" },
];
const SHOP_ACTIVITIES = [
  "Clothing & Shoes",
  "Electronics & Smartphones",
  "Flowers & Bouquets",
  "Gifts, Souvenirs & Party",
  "Home Decor & Kitchenware",
  "Kids, Toys & Baby Gear",
  "Books, Stationery & Office",
  "Sports & Fitness",
  "Auto Parts & Accessories",
  "Jewelry, Watches & Optics",
  "Pet Shop",
  "Other / Else",
];

export function RestaurantBusinessOnboarding() {
  const { tokens, styles } = useMerchantOnboardingTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ pathway?: string }>();
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [legalName, setLegalName] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [organizationCategory, setOrganizationCategory] =
    useState<MerchantOrganizationCategory>("FOOD");
  const [shopActivity, setShopActivity] = useState("");
  const [merchantProfileExists, setMerchantProfileExists] = useState(false);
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
  const [verificationPath, setVerificationPath] = useState<"office" | "online">("online");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [pathway, setPathway] = useState<
    "loading" | "choice" | "organization" | "office" | "online" | "review"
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
        if (role) {
          setPartnerRole(role);
          if (!status.organization) {
            setOrganizationCategory(
              role === "grocery_store"
                ? "GROCERY"
                : role === "retail_shop"
                  ? "SHOP"
                  : "FOOD",
            );
          }
        }
        setAccountId(status.accountId);
        setVerificationReason(status.reason ?? "");
        setVerificationStatus(status.status);
        setPending(status.status === "pending");
        if (status.organization) {
          setMerchantProfileExists(true);
          setOrganizationName(status.organization.businessName);
          setLegalName(status.organization.businessName);
          setOrganizationCategory(status.organization.category);
          setShopActivity(status.organization.shopActivity ?? "");
          setBusinessAddress(status.organization.address);
          setSelectedBusinessLocation({
            id: status.organization.id,
            label: status.organization.address,
            subtitle: "",
            placeId: status.organization.id,
            location: {
              lat: status.organization.latitude,
              lng: status.organization.longitude,
            },
          });
        }
        if (params.pathway === "office" || params.pathway === "online") {
          setVerificationPath(params.pathway);
        }
        setPathway(
          status.status === "pending"
            ? "review"
            : params.pathway === "office" || params.pathway === "online"
              ? "organization"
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

  const startVerification = (method: "office" | "online") => {
    setVerificationPath(method);
    setPathway("organization");
    setError("");
  };

  const saveOrganization = async () => {
    if (!selectedBusinessLocation) {
      setError("Choose a geocoded main address before saving the organization.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const saved = await saveMerchantOrganization(
        {
          businessName: organizationName.trim(),
          category: organizationCategory,
          address: selectedBusinessLocation.label,
          latitude: selectedBusinessLocation.location.lat,
          longitude: selectedBusinessLocation.location.lng,
          ...(organizationCategory === "SHOP"
            ? { shopActivity: shopActivity.trim() }
            : {}),
        },
        merchantProfileExists,
      );
      setMerchantProfileExists(true);
      setOrganizationName(saved.businessName);
      setLegalName(saved.businessName);
      setOrganizationCategory(saved.category);
      setShopActivity(saved.shopActivity ?? "");
      setBusinessAddress(saved.address);
      setSelectedBusinessLocation({
        id: saved.id,
        label: saved.address,
        subtitle: "",
        placeId: saved.id,
        location: { lat: saved.latitude, lng: saved.longitude },
      });
      Alert.alert("Saved", "Your organization profile is saved.", [
        { text: "Done", onPress: () => setPathway(verificationPath) },
      ]);
    } catch (cause) {
      console.error("Could not save merchant organization profile.", cause);
      const message =
        cause instanceof Error ? cause.message : "Could not save organization details.";
      setError(message);
      Alert.alert("Could not save", message, [{ text: "Done" }]);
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
              <ActivityIndicator size="large" color={tokens.colors.textMuted} />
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
                  color={tokens.colors.textMuted}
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
                onPress={() => startVerification("online")}
                style={styles.pathwayCard}
              >
                <View style={styles.pathwayIcon}>
                  <Ionicons
                    name="scan-outline"
                    size={22}
                    color={tokens.colors.textMuted}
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
                  color={tokens.colors.muted}
                />
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => startVerification("office")}
                style={styles.pathwayCard}
              >
                <View style={styles.pathwayIcon}>
                  <Ionicons
                    name="business-outline"
                    size={22}
                    color={tokens.colors.textMuted}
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
                  color={tokens.colors.muted}
                />
              </TouchableOpacity>
              {error ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {error}
                </Text>
              ) : null}
            </>
          ) : pathway === "organization" ? (
            <>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setPathway("choice")}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryLabel}>Back to verification choices</Text>
              </TouchableOpacity>
              <Text style={styles.title}>Set up your organization</Text>
              <Text style={styles.intro}>
                Save your organization profile before submitting verification documents.
              </Text>
              <Text style={styles.fieldLabel}>ORGANIZATION / STORE NAME</Text>
              <TextInput
                autoCapitalize="words"
                onChangeText={setOrganizationName}
                placeholder="Organization name"
                placeholderTextColor={tokens.colors.muted}
                style={styles.input}
                value={organizationName}
              />
              <Text style={styles.fieldLabel}>CATEGORY / VERTICAL</Text>
              <View style={styles.categoryRow}>
                {ORGANIZATION_CATEGORIES.map((category) => (
                  <TouchableOpacity
                    accessibilityRole="radio"
                    accessibilityState={{ selected: organizationCategory === category.value }}
                    key={category.value}
                    onPress={() => setOrganizationCategory(category.value)}
                    style={[
                      styles.categoryChip,
                      organizationCategory === category.value && styles.categoryChipSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.categoryChipText,
                        organizationCategory === category.value && styles.categoryChipTextSelected,
                      ]}
                    >
                      {category.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              {organizationCategory === "SHOP" ? (
                <>
                  <Text style={styles.fieldLabel}>SHOP ACTIVITY</Text>
                  <View style={styles.suggestions}>
                    {SHOP_ACTIVITIES.map((activity) => (
                      <TouchableOpacity
                        accessibilityRole="radio"
                        accessibilityState={{ selected: shopActivity === activity }}
                        key={activity}
                        onPress={() => setShopActivity(activity)}
                        style={styles.suggestion}
                      >
                        <Text style={styles.suggestionTitle}>{activity}</Text>
                        {shopActivity === activity ? (
                          <Ionicons name="checkmark-circle" size={18} color={tokens.colors.textMuted} />
                        ) : null}
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              ) : null}
              <Text style={styles.fieldLabel}>MAIN ADDRESS</Text>
              <TextInput
                autoCapitalize="words"
                onChangeText={(value) => {
                  setBusinessAddress(value);
                  setSelectedBusinessLocation(null);
                  setAddressSuggestions([]);
                  setSearchingAddress(false);
                  setError("");
                }}
                placeholder="Search the main address"
                placeholderTextColor={tokens.colors.muted}
                style={styles.input}
                value={businessAddress}
              />
              {searchingAddress ? (
                <ActivityIndicator color={tokens.colors.textMuted} />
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
                      <Ionicons name="location-outline" size={17} color={tokens.colors.textMuted} />
                      <View style={styles.suggestionCopy}>
                        <Text style={styles.suggestionTitle}>{suggestion.label}</Text>
                        {suggestion.subtitle ? (
                          <Text style={styles.suggestionSubtitle}>{suggestion.subtitle}</Text>
                        ) : null}
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
              {selectedBusinessLocation ? (
                <Text style={styles.locationConfirmed}>
                  Geocoded address · {selectedBusinessLocation.label}
                </Text>
              ) : null}
              {error ? (
                <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
              ) : null}
              <ActionButton
                label="Save organization and continue"
                busy={saving}
                onPress={() => void saveOrganization()}
              />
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
                      color={tokens.colors.textMuted}
                    />
                    <Text style={styles.body}>{document}</Text>
                  </View>
                ))}
              </View>
              <View style={styles.officeCard}>
                <Text style={styles.sectionTitle}>Office verification</Text>
                <Text style={styles.body}>
                  Contact support to confirm the current verification location
                  and appointment details before travelling.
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
                onPress={() => startVerification("online")}
              />
            </>
          ) : pathway === "review" ? (
            <View style={styles.pending}>
              <Ionicons name="lock-closed-outline" size={30} color={tokens.colors.textMuted} />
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
                onPress={() => startVerification("online")}
                style={styles.pathwayCard}
              >
                <Ionicons name="scan-outline" size={21} color={tokens.colors.textMuted} />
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
                onPress={() => startVerification("office")}
                style={styles.pathwayCard}
              >
                <Ionicons name="business-outline" size={21} color={tokens.colors.textMuted} />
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
              <View style={styles.officeCard}>
                <Text style={styles.fieldLabel}>SAVED ORGANIZATION</Text>
                <Text style={styles.sectionTitle}>{organizationName || legalName}</Text>
                <Text style={styles.body}>
                  {selectedBusinessLocation?.label ?? "Organization address is not available."}
                </Text>
              </View>
              <Text style={styles.fieldLabel}>TAX IDENTIFICATION</Text>
              <TextInput
                keyboardType="number-pad"
                onChangeText={setTaxId}
                placeholder="Tax ID"
                placeholderTextColor={tokens.colors.muted}
                style={styles.input}
                value={taxId}
              />
              <Text style={styles.fieldLabel}>SETTLEMENT ACCOUNT</Text>
              <TextInput
                autoComplete="off"
                autoCapitalize="characters"
                onChangeText={setBankIban}
                placeholder="Settlement account number"
                placeholderTextColor={tokens.colors.muted}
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
                <Ionicons name="close" size={22} color={tokens.colors.onPrimary} />
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => void takeDocumentPhoto()}
                style={styles.cameraCapture}
              >
                {saving ? (
                    <ActivityIndicator color={tokens.colors.onPrimary} />
                ) : (
                    <Ionicons name="camera" size={22} color={tokens.colors.onPrimary} />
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
  const { tokens, styles } = useMerchantOnboardingTheme();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={onPress}
      style={styles.documentButton}
    >
      <Ionicons
        name={captured ? "checkmark-circle" : "camera-outline"}
        size={20}
        color={captured ? tokens.colors.success : tokens.colors.textMuted}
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
  const { tokens, styles } = useMerchantOnboardingTheme();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={styles.action}
    >
      {busy ? (
        <ActivityIndicator color={tokens.colors.onPrimary} />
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
  const { tokens, styles } = useMerchantOnboardingTheme();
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
          color={tokens.colors.textMuted}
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
  const tokens = useTokens();
  return { tokens, styles: createStyles(tokens) };
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.surface },
  content: { flex: 1, gap: tokens.spacing.md, padding: tokens.spacing.lg },
  intro: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    marginBottom: tokens.spacing.xs,
  },
  fieldLabel: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    letterSpacing: 0.3,
    marginBottom: -tokens.spacing.xs,
  },
  input: {
    minHeight: 52,
    paddingHorizontal: tokens.spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.white,
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
  },
  suggestions: {
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.white,
  },
  suggestion: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: tokens.colors.border,
  },
  suggestionCopy: { flex: 1, gap: 3 },
  suggestionTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  suggestionSubtitle: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize },
  locationConfirmed: { color: tokens.colors.success, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  categoryRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: tokens.spacing.xs,
  },
  categoryChip: {
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.pill,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  categoryChipSelected: {
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.primarySoft,
  },
  categoryChipText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  categoryChipTextSelected: { color: tokens.colors.textMuted },
  documentButton: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  documentText: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  captured: { color: tokens.colors.success, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  capture: { color: tokens.colors.textMuted, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  error: { color: tokens.colors.danger, fontSize: 12, lineHeight: 18 },
  action: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    marginTop: tokens.spacing.xs,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  actionText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  pending: {
    flex: 1,
    justifyContent: "center",
    alignItems: "flex-start",
    gap: tokens.spacing.md,
  },
  restrictionNotice: {
    padding: 14,
    borderRadius: tokens.radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.blue + "20",
    color: tokens.colors.text,
    fontSize: 13,
    fontWeight: "700",
    lineHeight: 20,
  },
  accountCard: {
    gap: tokens.spacing.xs,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    borderWidth: StyleSheet.hairlineWidth,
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
    letterSpacing: 1,
  },
  heroIcon: {
    width: 58,
    height: 58,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.primarySoft,
  },
  sectionTitle: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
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
    backgroundColor: tokens.colors.primarySoft,
  },
  pathwayCopy: { flex: 1, gap: tokens.spacing.xs },
  pathwayTitle: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  officeCard: {
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  officeChecklistRow: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm },
  officeMapButton: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  officeMapLabel: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  secondaryButton: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  secondaryLabel: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  caption: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  title: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, lineHeight: tokens.typography.sectionTitle.lineHeight, fontWeight: "700" },
  body: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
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
    backgroundColor: tokens.colors.blue,
  },
});
