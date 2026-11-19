import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useRouter } from "expo-router";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FoodCategoryArtwork } from "@/components/FoodCategoryArtwork";
import { merchantCatalogCategories } from "@/constants/merchantCatalog";
import { retailCatalogCategories } from "@/constants/retailCatalog";
import { Theme } from "@/constants/Theme";
import { PartnerAccessGate } from "@/components/PartnerAccessGate";
import { ScreenHeader } from "@/components/ScreenHeader";
import { enhanceMenuPhoto } from "@/services/photoEnhancer";
import {
  createMenuSection,
  fetchCatalogTemplates,
  createMerchantBranch,
  fetchMerchantBranches,
  fetchMerchantCatalogCategory,
  fetchRestaurantMenu,
  saveMenuItem,
  setMerchantBranchActive,
  setMenuItemAvailability,
  setMenuItemPrescriptionRequirement,
  type MerchantBranch,
  type CatalogTemplateSection,
  type MenuItem,
  type MenuSection,
} from "@/services/restaurant";
import { API_BASE_URL } from "@/config";
import { getPartnerRole, type PartnerRole } from "@/services/partnerOnboarding";

const CATALOG_ROLES: readonly PartnerRole[] = [
  "restaurant",
  "grocery_store",
  "retail_shop",
];

export function RestaurantMenuManager() {
  const router = useRouter();
  const cameraRef = useRef<CameraView>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [sections, setSections] = useState<MenuSection[]>([]);
  const [branches, setBranches] = useState<MerchantBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [sectionName, setSectionName] = useState("");
  const [branchName, setBranchName] = useState("");
  const [branchAddress, setBranchAddress] = useState("");
  const [branchLatitude, setBranchLatitude] = useState("");
  const [branchLongitude, setBranchLongitude] = useState("");
  const [selectedSection, setSelectedSection] = useState("");
  const [dishName, setDishName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [sizeLabels, setSizeLabels] = useState("");
  const [optionLabels, setOptionLabels] = useState("");
  const [spiceLevel, setSpiceLevel] = useState<0 | 1 | 2 | 3>(0);
  const [requiresPrescription, setRequiresPrescription] = useState(false);
  const [photoUrl, setPhotoUrl] = useState("");
  const [photoPreviewUri, setPhotoPreviewUri] = useState("");
  const [error, setError] = useState("");
  const [partnerRole, setPartnerRole] = useState<PartnerRole | null>(null);
  const [catalogCategory, setCatalogCategory] = useState<
    "FOOD" | "GROCERY" | "SHOP" | "PHARMACY" | "BEAUTY"
  >("FOOD");
  const [catalogCategoryReady, setCatalogCategoryReady] = useState(false);
  const [templates, setTemplates] = useState<CatalogTemplateSection[]>([]);
  const isGrocery = catalogCategory === "GROCERY";
  const isRetail = catalogCategory === "SHOP" ||
    catalogCategory === "PHARMACY" ||
    catalogCategory === "BEAUTY";
  const quickCategories = isRetail
    ? retailCatalogCategories[catalogCategory]
    : merchantCatalogCategories[isGrocery ? "grocery" : "restaurant"];

  useEffect(() => {
    let active = true;
    void getPartnerRole()
      .then((role) => {
        if (!role) throw new Error("Partner account role is unavailable.");
        if (!active) return;
        setPartnerRole(role);
        return fetchMerchantCatalogCategory().then((category) => {
          if (active) {
            setCatalogCategory(category);
            setCatalogCategoryReady(true);
          }
        });
      })
      .catch((cause: unknown) => {
        console.error("Could not load catalog partner role.", cause);
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not load partner role.");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!catalogCategoryReady) return;
    let active = true;
    void fetchCatalogTemplates(catalogCategory)
      .then((result) => {
        if (active) setTemplates(result);
      })
      .catch((cause: unknown) => {
        console.warn("Could not load catalog category templates.", cause);
      });
    return () => {
      active = false;
    };
  }, [catalogCategory, catalogCategoryReady]);

  useEffect(() => {
    let active = true;
    void fetchMerchantBranches()
      .then((result) => {
        if (active) setBranches(result);
      })
      .catch((cause: unknown) => {
        console.error("Could not load merchant branches.", cause);
        if (active) {
          setError(
            cause instanceof Error ? cause.message : "Could not load store branches.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const loadMenu = async () => {
    setLoading(true);
    setError("");
    try {
      const result = await fetchRestaurantMenu();
      setSections(result);
      setSelectedSection((current) => current || result[0]?.id || "");
    } catch (cause) {
      console.error("Could not load restaurant menu.", cause);
      setError(cause instanceof Error ? cause.message : "Could not load the menu.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetchRestaurantMenu()
      .then((result) => {
        if (!active) return;
        setSections(result);
        setSelectedSection(result[0]?.id ?? "");
      })
      .catch((cause: unknown) => {
        if (!active) return;
        console.error("Could not load restaurant menu.", cause);
        setError(cause instanceof Error ? cause.message : "Could not load the menu.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const templateIconUri = (iconUrl: string) =>
    iconUrl.startsWith("http") || !API_BASE_URL
      ? iconUrl
      : `${API_BASE_URL.replace(/\/+$/, "")}${iconUrl}`;

  const applyTemplate = (template: CatalogTemplateSection) => {
    const existing = sections.find(
      (section) =>
        section.name.toLocaleLowerCase() === template.name.toLocaleLowerCase(),
    );
    if (existing) {
      setSelectedSection(existing.id);
      return;
    }
    setSaving(true);
    setError("");
    void createMenuSection(template.name, {
      iconUrl: template.iconUrl,
      ...(template.i18n ? { i18n: template.i18n } : {}),
    })
      .then((section) => {
        setSections((current) =>
          [...current, section].sort((a, b) => a.sortOrder - b.sortOrder),
        );
        setSelectedSection(section.id);
      })
      .catch((cause: unknown) => {
        console.error("Could not create catalog category.", cause);
        setError(cause instanceof Error ? cause.message : "Could not create category.");
      })
      .finally(() => setSaving(false));
  };

  const addSection = async () => {
    setSaving(true);
    setError("");
    try {
      const section = await createMenuSection(sectionName);
      setSections((current) => [...current, section].sort((a, b) => a.sortOrder - b.sortOrder));
      setSelectedSection(section.id);
      setSectionName("");
    } catch (cause) {
      console.error("Could not add restaurant menu section.", cause);
      setError(cause instanceof Error ? cause.message : "Could not add menu section.");
    } finally {
      setSaving(false);
    }
  };

  const addBranch = async () => {
    const latitude = Number(branchLatitude);
    const longitude = Number(branchLongitude);
    if (
      branchName.trim().length < 2 ||
      branchAddress.trim().length < 2 ||
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180
    ) {
      setError("Enter a branch name, address, and valid latitude/longitude.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const branch = await createMerchantBranch({
        name: branchName.trim(),
        address: branchAddress.trim(),
        latitude,
        longitude,
      });
      setBranches((current) => [...current, branch]);
      setBranchName("");
      setBranchAddress("");
      setBranchLatitude("");
      setBranchLongitude("");
    } catch (cause) {
      console.error("Could not add merchant branch.", cause);
      setError(cause instanceof Error ? cause.message : "Could not add store branch.");
    } finally {
      setSaving(false);
    }
  };

  const toggleBranch = async (branch: MerchantBranch, isActive: boolean) => {
    setBranches((current) =>
      current.map((entry) =>
        entry.id === branch.id ? { ...entry, isActive } : entry,
      ),
    );
    try {
      const updated = await setMerchantBranchActive(branch.id, isActive);
      setBranches((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
    } catch (cause) {
      console.error("Could not update merchant branch availability.", cause);
      setBranches((current) =>
        current.map((entry) => (entry.id === branch.id ? branch : entry)),
      );
      setError(
        cause instanceof Error ? cause.message : "Could not update branch availability.",
      );
    }
  };

  const captureDishPhoto = async () => {
    try {
      if (!cameraPermission?.granted) {
        const permission = await requestCameraPermission();
        if (!permission.granted) {
          setError("Camera access is required to capture a menu photo.");
          return;
        }
      }
      setError("");
      setCameraOpen(true);
    } catch (cause) {
      console.error("Could not request menu photo camera permission.", cause);
      setError(cause instanceof Error ? cause.message : "Could not request camera access.");
    }
  };

  const takeAndEnhancePhoto = async () => {
    const camera = cameraRef.current;
    if (!camera) {
      setError("Camera is not ready.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const image = await camera.takePictureAsync({ quality: 0.9, exif: false });
      if (!image?.uri) throw new Error("Camera did not return a photo.");
      setPhotoPreviewUri(image.uri);
      setCameraOpen(false);
      const enhanced = await enhanceMenuPhoto(image.uri);
      setPhotoUrl(enhanced.imageUrl);
    } catch (cause) {
      console.error("Could not capture or enhance restaurant menu photo.", cause);
      setError(cause instanceof Error ? cause.message : "Could not process menu photo.");
    } finally {
      setSaving(false);
    }
  };

  const addDish = async () => {
    const numericPrice = Number(price);
    if (
      !partnerRole ||
      !catalogCategoryReady ||
      !selectedSection ||
      dishName.trim().length < 2 ||
      !Number.isSafeInteger(numericPrice) ||
      numericPrice < 0
    ) {
      setError(
        !partnerRole || !catalogCategoryReady
          ? "Partner catalog is still loading. Please try again."
          : "Select a section and enter a dish name with a valid AMD price.",
      );
      return;
    }
    const parseOptions = (value: string) => value
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => {
        const separator = entry.lastIndexOf(":");
        const label = (separator < 0 ? entry : entry.slice(0, separator)).trim();
        const priceText = separator < 0 ? "0" : entry.slice(separator + 1).trim();
        if (!label || !/^\d+$/.test(priceText) || !Number.isSafeInteger(Number(priceText))) {
          throw new Error("Use option format Name or Name:AMD (for example, Large:500).");
        }
        return { label, priceAmd: Number(priceText) };
      });
    let extras;
    let sizes;
    try {
      extras = parseOptions(optionLabels);
      sizes = parseOptions(sizeLabels);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Check your menu options.");
      return;
    }
    const allOptionNames = [...extras, ...sizes].map(({ label }) => label.toLowerCase());
    if (new Set(allOptionNames).size !== allOptionNames.length) {
      setError("Remove duplicate option names.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const item = await saveMenuItem({
        sectionId: selectedSection,
        catalogCategory,
        name: dishName.trim(),
        description: description.trim(),
        priceAmd: numericPrice,
        requiresPrescription:
          catalogCategory === "PHARMACY" && requiresPrescription,
        ...(photoUrl ? { photoUrl } : {}),
        spiceLevel,
        optionGroups: [
          ...(sizes.length
            ? [{
                label: "Size",
                required: false,
                minSelections: 0,
                maxSelections: 1,
                options: sizes,
              }]
            : []),
          ...(extras.length
            ? [{
              label: "Extras",
              required: false,
              minSelections: 0,
              maxSelections: extras.length,
              options: extras,
            }]
            : []),
        ],
      });
      setSections((current) => current.map((section) =>
        section.id === item.sectionId
          ? { ...section, items: [...section.items, item] }
          : section,
      ));
      setDishName("");
      setDescription("");
      setPrice("");
      setSizeLabels("");
      setOptionLabels("");
      setSpiceLevel(0);
      setRequiresPrescription(false);
      setPhotoUrl("");
      setPhotoPreviewUri("");
    } catch (cause) {
      console.error("Could not save restaurant menu item.", cause);
      setError(cause instanceof Error ? cause.message : "Could not save this dish.");
    } finally {
      setSaving(false);
    }
  };

  const toggleAvailability = async (item: MenuItem, available: boolean) => {
    setError("");
    setSections((current) => current.map((section) => ({
      ...section,
      items: section.items.map((entry) =>
        entry.id === item.id ? { ...entry, available } : entry,
      ),
    })));
    try {
      const updated = await setMenuItemAvailability(item.id, available);
      setSections((current) => current.map((section) => ({
        ...section,
        items: section.items.map((entry) => entry.id === updated.id ? updated : entry),
      })));
    } catch (cause) {
      console.error("Could not sync menu item stock status.", cause);
      setSections((current) => current.map((section) => ({
        ...section,
        items: section.items.map((entry) =>
          entry.id === item.id ? { ...entry, available: item.available } : entry,
        ),
      })));
      setError(cause instanceof Error ? cause.message : "Stock status could not sync.");
    }
  };

  const togglePrescriptionRequirement = async (
    item: MenuItem,
    requiresPrescription: boolean,
  ) => {
    setError("");
    setSections((current) => current.map((section) => ({
      ...section,
      items: section.items.map((entry) =>
        entry.id === item.id ? { ...entry, requiresPrescription } : entry,
      ),
    })));
    try {
      const updated = await setMenuItemPrescriptionRequirement(
        item.id,
        requiresPrescription,
      );
      setSections((current) => current.map((section) => ({
        ...section,
        items: section.items.map((entry) =>
          entry.id === updated.id ? updated : entry,
        ),
      })));
    } catch (cause) {
      console.error("Could not update pharmacy prescription requirement.", cause);
      setSections((current) => current.map((section) => ({
        ...section,
        items: section.items.map((entry) =>
          entry.id === item.id
            ? { ...entry, requiresPrescription: item.requiresPrescription }
            : entry,
        ),
      })));
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not update prescription requirements.",
      );
    }
  };

  return (
    <PartnerAccessGate allowedRoles={CATALOG_ROLES}>
      <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
        <ScreenHeader
          title="Menu manager"
          buttonMode="back"
          onClose={() => router.replace(isRetail ? "/dashboard" : "/restaurant")}
        />
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.sectionCard}>
            <Text style={styles.sectionHeading}>Branch locations</Text>
            <Text style={styles.muted}>
              Orders route to the active branch closest to the customer’s delivery pin.
            </Text>
            {branches.map((branch) => (
              <View key={branch.id} style={styles.branchRow}>
                <View style={styles.prescriptionCopy}>
                  <Text style={styles.prescriptionTitle}>{branch.name}</Text>
                  <Text style={styles.muted}>{branch.address}</Text>
                </View>
                <Switch
                  accessibilityLabel={`${branch.name} active`}
                  value={branch.isActive}
                  onValueChange={(value) => void toggleBranch(branch, value)}
                  trackColor={{ false: "#CBD5E1", true: "#00A8FF" }}
                  thumbColor="#FFFFFF"
                />
              </View>
            ))}
            <TextInput
              onChangeText={setBranchName}
              placeholder="Branch name"
              placeholderTextColor="#8D98A8"
              style={styles.input}
              value={branchName}
            />
            <TextInput
              onChangeText={setBranchAddress}
              placeholder="Branch address"
              placeholderTextColor="#8D98A8"
              style={styles.input}
              value={branchAddress}
            />
            <View style={styles.inlineForm}>
              <TextInput
                keyboardType="decimal-pad"
                onChangeText={setBranchLatitude}
                placeholder="Latitude"
                placeholderTextColor="#8D98A8"
                style={styles.input}
                value={branchLatitude}
              />
              <TextInput
                keyboardType="decimal-pad"
                onChangeText={setBranchLongitude}
                placeholder="Longitude"
                placeholderTextColor="#8D98A8"
                style={styles.input}
                value={branchLongitude}
              />
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              disabled={saving}
              onPress={() => void addBranch()}
              style={styles.secondaryAction}
            >
              <Ionicons name="add" size={16} color="#00A8FF" />
              <Text style={styles.accentText}>Add branch location</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.sectionCard}>
            <Text style={styles.sectionHeading}>
              {isRetail ? "Shop categories" : isGrocery ? "Grocery categories" : "Menu categories"}
            </Text>
            <Text style={styles.muted}>
              Choose a preset to create it or assign products to an existing category.
            </Text>
            {templates.length ? (
              <View style={styles.templateGrid}>
                {templates.map((template) => {
                  const existing = sections.find(
                    (section) =>
                      section.name.toLocaleLowerCase() ===
                      template.name.toLocaleLowerCase(),
                  );
                  const active = Boolean(existing && selectedSection === existing.id);
                  return (
                    <TouchableOpacity
                      key={template.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      disabled={saving}
                      onPress={() => applyTemplate(template)}
                      style={[styles.templateCard, active && styles.templateCardActive]}
                    >
                      <Image
                        source={{ uri: templateIconUri(template.iconUrl) }}
                        style={styles.templateIcon}
                      />
                      <Text
                        numberOfLines={2}
                        style={[styles.templateName, active && styles.accentText]}
                      >
                        {template.name}
                      </Text>
                      {existing ? (
                        <Text style={styles.categoryCount}>{existing.items.length}</Text>
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : (
              <ScrollView
                horizontal
                contentContainerStyle={styles.categoryRow}
                showsHorizontalScrollIndicator={false}
              >
                {quickCategories.map((category) => {
                  const existing = sections.find(
                    (section) => section.name.toLocaleLowerCase() === category.toLocaleLowerCase(),
                  );
                  return (
                    <TouchableOpacity
                      key={category}
                      accessibilityRole="button"
                      accessibilityState={{ selected: Boolean(existing && selectedSection === existing.id) }}
                      disabled={saving}
                      onPress={() => {
                        if (existing) {
                          setSelectedSection(existing.id);
                          return;
                        }
                        setSaving(true);
                        setError("");
                        void createMenuSection(category)
                          .then((section) => {
                            setSections((current) =>
                              [...current, section].sort((a, b) => a.sortOrder - b.sortOrder),
                            );
                            setSelectedSection(section.id);
                          })
                          .catch((cause: unknown) => {
                            console.error("Could not create catalog category.", cause);
                            setError(cause instanceof Error ? cause.message : "Could not create category.");
                          })
                          .finally(() => setSaving(false));
                      }}
                      style={[
                        styles.categoryChip,
                        existing && selectedSection === existing.id && styles.categoryChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.categoryChipText,
                          existing && selectedSection === existing.id && styles.categoryChipTextActive,
                        ]}
                      >
                        {category}
                      </Text>
                      {existing ? <Text style={styles.categoryCount}>{existing.items.length}</Text> : null}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
            <Text style={styles.fieldLabel}>YOUR CATEGORIES</Text>
            {sections.map((section) => (
              <TouchableOpacity
                key={section.id}
                accessibilityRole="button"
                accessibilityState={{ selected: selectedSection === section.id }}
                onPress={() => setSelectedSection(section.id)}
                style={[styles.sectionChoice, selectedSection === section.id && styles.sectionSelected]}
              >
                <Text style={[styles.sectionName, selectedSection === section.id && styles.accentText]}>
                  {section.name}
                </Text>
                <Text style={styles.muted}>{section.items.length} items</Text>
              </TouchableOpacity>
            ))}
            <View style={styles.inlineForm}>
              <TextInput
                onChangeText={setSectionName}
                placeholder="New section (e.g. Daily Specials)"
                placeholderTextColor="#8D98A8"
                style={styles.input}
                value={sectionName}
              />
              <TouchableOpacity
                accessibilityRole="button"
                disabled={saving}
                onPress={() => void addSection()}
                style={styles.iconAction}
              >
                {saving ? <ActivityIndicator color="#071018" /> : <Ionicons name="add" size={22} color="#071018" />}
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.formCard}>
            <Text style={styles.sectionHeading}>
              {isGrocery || isRetail ? "Add a product" : "Add a dish or drink"}
            </Text>
            <TextInput onChangeText={setDishName} placeholder={isGrocery || isRetail ? "Product name" : "Dish name"} placeholderTextColor="#8D98A8" style={styles.input} value={dishName} />
            <TextInput onChangeText={setDescription} placeholder={isGrocery || isRetail ? "Product details" : "Description and ingredients"} placeholderTextColor="#8D98A8" style={[styles.input, styles.multiline]} multiline value={description} />
            <TextInput
              keyboardType="number-pad"
              onChangeText={setPrice}
              placeholder="Price in Armenian Dram (AMD)"
              placeholderTextColor="#8D98A8"
              style={styles.input}
              value={price}
            />
            {catalogCategory === "PHARMACY" ? (
              <View style={styles.prescriptionToggle}>
                <View style={styles.prescriptionCopy}>
                  <Text style={styles.prescriptionTitle}>Prescription required</Text>
                  <Text style={styles.muted}>
                    Leave off for over-the-counter products.
                  </Text>
                </View>
                <Switch
                  accessibilityLabel="Prescription required"
                  value={requiresPrescription}
                  onValueChange={setRequiresPrescription}
                  trackColor={{ false: "#CBD5E1", true: "#00A8FF" }}
                  thumbColor="#FFFFFF"
                />
              </View>
            ) : null}
            {!isGrocery && !isRetail ? (
              <>
                <TextInput
                  onChangeText={setSizeLabels}
                  placeholder="Sizes: Small, Large:500"
                  placeholderTextColor="#8D98A8"
                  style={styles.input}
                  value={sizeLabels}
                />
                <TextInput
                  onChangeText={setOptionLabels}
                  placeholder="Extras: No garlic, Extra cheese:300"
                  placeholderTextColor="#8D98A8"
                  style={[styles.input, styles.multiline]}
                  multiline
                  value={optionLabels}
                />
                <Text style={styles.fieldLabel}>SPICINESS</Text>
                <View style={styles.levels}>
                  {([0, 1, 2, 3] as const).map((level) => (
                <TouchableOpacity
                  key={level}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: spiceLevel === level }}
                  onPress={() => setSpiceLevel(level)}
                  style={[styles.level, spiceLevel === level && styles.levelActive]}
                >
                  <Text style={[styles.levelText, spiceLevel === level && styles.accentText]}>
                    {level === 0 ? "None" : "🌶️".repeat(level)}
                  </Text>
                </TouchableOpacity>
                  ))}
                </View>
              </>
            ) : null}
            <View style={styles.photoRow}>
              {photoPreviewUri ? (
                <Image source={{ uri: photoPreviewUri }} style={styles.photoPreview} />
              ) : (
                <View style={styles.photoPlaceholder}>
                  <FoodCategoryArtwork category="nearby" style={styles.artwork} />
                </View>
              )}
              <View style={styles.photoCopy}>
                <Text style={styles.itemName}>Studio dish photo</Text>
                <Text style={styles.muted}>
                  Capture, then send to Vonix image processing for background removal and menu-ready lighting.
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={saving}
                  onPress={() => void captureDishPhoto()}
                  style={styles.secondaryAction}
                >
                  <Ionicons name="camera-outline" size={16} color="#00A8FF" />
                  <Text style={styles.accentText}>Capture photo</Text>
                </TouchableOpacity>
              </View>
            </View>
            {photoUrl ? <Text style={styles.success}>Enhanced image ready for menu</Text> : null}
            <AnimatedAddButton
              busy={saving || !catalogCategoryReady}
              onPress={() => void addDish()}
            />
          </View>

          <View style={styles.sectionCard}>
            <View style={styles.listHeader}>
              <Text style={styles.sectionHeading}>Availability</Text>
              <TouchableOpacity accessibilityRole="button" onPress={() => void loadMenu()}>
                <Ionicons name="refresh-outline" size={19} color="#00A8FF" />
              </TouchableOpacity>
            </View>
            {loading ? <ActivityIndicator color="#00A8FF" /> : null}
            {sections.flatMap((section) => section.items.map((item) => (
              <MenuItemRow
                key={item.id}
                item={item}
                onToggle={(value) => void toggleAvailability(item, value)}
                showPrescription={catalogCategory === "PHARMACY"}
                onPrescriptionToggle={(value) =>
                  void togglePrescriptionRequirement(item, value)
                }
              />
            )))}
            {!loading && sections.every((section) => section.items.length === 0) ? (
              <Text style={styles.muted}>Your menu is empty. Add your first dish above.</Text>
            ) : null}
          </View>
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        </ScrollView>
        {cameraOpen ? (
          <View style={styles.cameraOverlay}>
            <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" mode="picture" />
            <View style={styles.cameraControls}>
              <TouchableOpacity accessibilityRole="button" onPress={() => setCameraOpen(false)} style={styles.cancelCamera}>
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" disabled={saving} onPress={() => void takeAndEnhancePhoto()} style={styles.capture}>
                {saving ? <ActivityIndicator color="#071018" /> : <Ionicons name="camera" size={22} color="#071018" />}
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </SafeAreaView>
    </PartnerAccessGate>
  );
}

function MenuItemRow({
  item,
  onToggle,
  showPrescription,
  onPrescriptionToggle,
}: {
  item: MenuItem;
  onToggle: (available: boolean) => void;
  showPrescription: boolean;
  onPrescriptionToggle: (requiresPrescription: boolean) => void;
}) {
  const progress = useSharedValue(1);
  useEffect(() => {
    progress.value = withSpring(0.96, { damping: 15, stiffness: 240 }, () => {
      progress.value = withSpring(1, { damping: 12, stiffness: 180 });
    });
  }, [item.available, progress]);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: progress.value }] }));
  return (
    <Animated.View style={[styles.menuItem, animated]}>
      {item.photoUrl ? <Image source={{ uri: item.photoUrl }} style={styles.itemPhoto} /> : null}
      <View style={styles.itemCopy}>
        <Text style={styles.itemName}>{item.name}</Text>
        <Text style={styles.muted}>{new Intl.NumberFormat("hy-AM").format(item.priceAmd)} ֏ · spice {item.spiceLevel}/3</Text>
        <Text style={[styles.stock, item.available ? styles.available : styles.soldOut]}>
          {item.available ? "In stock" : "Sold out"}
        </Text>
      </View>
      <Switch
        accessibilityLabel={`${item.name} availability`}
        value={item.available}
        onValueChange={onToggle}
        trackColor={{ false: "#3A3A3A", true: "#00A8FF" }}
      />
      {showPrescription ? (
        <Switch
          accessibilityLabel={`${item.name} prescription required`}
          value={item.requiresPrescription}
          onValueChange={onPrescriptionToggle}
          trackColor={{ false: "#3A3A3A", true: "#2563EB" }}
        />
      ) : null}
    </Animated.View>
  );
}

function AnimatedAddButton({ busy, onPress }: { busy: boolean; onPress: () => void }) {
  const scale = useSharedValue(1);
  const [pulse, setPulse] = useState(0);
  useEffect(() => {
    if (pulse === 0) return;
    scale.value = withSpring(0.96, { damping: 12 }, () => {
      scale.value = withSpring(1);
    });
  }, [pulse, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Animated.View style={style}>
      <TouchableOpacity
        accessibilityRole="button"
        disabled={busy}
        onPress={() => {
          setPulse((current) => current + 1);
          onPress();
        }}
        style={styles.primaryAction}
      >
        {busy ? <ActivityIndicator color="#071018" /> : <Text style={styles.primaryText}>Add dish to menu</Text>}
      </TouchableOpacity>
    </Animated.View>
  );
}

export default function RestaurantMenuManagerRoute() {
  return <RestaurantMenuManager />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  content: { gap: 14, padding: 16, paddingBottom: 40 },
  sectionCard: { gap: 11, padding: 15, borderRadius: 22, borderCurve: "continuous", borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.white, ...Theme.card },
  formCard: { gap: 11, padding: 15, borderRadius: 22, borderCurve: "continuous", borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.white, ...Theme.card },
  prescriptionToggle: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.soft },
  branchRow: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 12, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.soft },
  prescriptionCopy: { flex: 1, gap: 3 },
  prescriptionTitle: { color: Theme.colors.text, fontSize: 12, fontWeight: "800" },
  categoryRow: { gap: 8, paddingVertical: 3, paddingRight: 4 },
  templateGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  templateCard: { width: "31%", flexGrow: 1, alignItems: "center", gap: 6, padding: 10, borderRadius: 16, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.white },
  templateCardActive: { borderColor: Theme.colors.blue, backgroundColor: Theme.colors.blueSoft },
  templateIcon: { width: 44, height: 44, borderRadius: 12 },
  templateName: { color: Theme.colors.text, fontSize: 11, fontWeight: "700", textAlign: "center" },
  categoryChip: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.white },
  categoryChipActive: { borderColor: "#2563EB", backgroundColor: "rgba(37,99,235,0.2)" },
  categoryChipText: { color: Theme.colors.text, fontSize: 11, fontWeight: "700" },
  categoryChipTextActive: { color: Theme.colors.blue },
  categoryCount: { color: Theme.colors.muted, fontSize: 10, fontWeight: "800" },
  sectionHeading: { color: Theme.colors.text, fontSize: 17, fontWeight: "800" },
  sectionChoice: { minHeight: 44, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.white },
  sectionSelected: { borderWidth: 1, borderColor: Theme.colors.blue, backgroundColor: Theme.colors.blueSoft },
  sectionName: { color: Theme.colors.text, fontSize: 12, fontWeight: "700" },
  muted: { color: Theme.colors.muted, fontSize: 11, lineHeight: 16 },
  inlineForm: { flexDirection: "row", gap: 8 },
  input: { minHeight: 46, flex: 1, paddingHorizontal: 12, borderWidth: 1, borderColor: Theme.colors.border, borderRadius: 14, color: Theme.colors.text, backgroundColor: Theme.colors.white, fontSize: 12 },
  multiline: { minHeight: 64, paddingTop: 12, textAlignVertical: "top" },
  iconAction: { width: 46, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: "#2563EB" },
  fieldLabel: { color: Theme.colors.muted, fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  levels: { flexDirection: "row", gap: 7 },
  level: { flex: 1, minHeight: 38, alignItems: "center", justifyContent: "center", borderRadius: 13, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.white },
  levelActive: { borderColor: Theme.colors.blue, backgroundColor: Theme.colors.blueSoft },
  levelText: { color: Theme.colors.muted, fontSize: 10, fontWeight: "800" },
  accentText: { color: "#00A8FF", fontSize: 11, fontWeight: "800" },
  photoRow: { flexDirection: "row", gap: 12, alignItems: "center", padding: 10, borderRadius: 18, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.white },
  photoPreview: { width: 86, height: 86, borderRadius: 22 },
  photoPlaceholder: { width: 86, height: 86, overflow: "hidden", borderRadius: 22, backgroundColor: Theme.colors.soft },
  artwork: { width: 86, height: 86 },
  photoCopy: { flex: 1, gap: 6 },
  secondaryAction: { minHeight: 34, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 9, borderRadius: 12, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.soft },
  success: { color: "#39D98A", fontSize: 11, fontWeight: "700" },
  primaryAction: { minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 18, backgroundColor: "#2563EB" },
  primaryText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
  listHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  menuItem: { minHeight: 72, flexDirection: "row", alignItems: "center", gap: 10, padding: 9, borderRadius: 16, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.soft },
  itemPhoto: { width: 52, height: 52, borderRadius: 15 },
  itemCopy: { flex: 1, gap: 3 },
  itemName: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
  stock: { fontSize: 10, fontWeight: "800" },
  available: { color: "#39D98A" },
  soldOut: { color: "#F27C7C" },
  error: { color: "#F87171", fontSize: 12, lineHeight: 18 },
  cameraOverlay: { ...StyleSheet.absoluteFill, backgroundColor: "#000000" },
  cameraControls: { position: "absolute", left: 22, right: 22, bottom: 35, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cancelCamera: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 24, backgroundColor: "#202020" },
  capture: { width: 64, height: 64, alignItems: "center", justifyContent: "center", borderRadius: 22, backgroundColor: "#00A8FF" },
});
