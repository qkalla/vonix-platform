import { useRouter } from "expo-router";
import { AppText as Text, Dialog } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, ScrollView, StyleSheet, Switch, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FoodCategoryArtwork } from "@/components/FoodCategoryArtwork";
import { FOOD_FLUENT_CATEGORIES, MARKET_FLUENT_CATEGORIES, type FluentCategory } from "@/constants/fluentCategories";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useAppTheme } from "@/services/theme";
import { PartnerAccessGate } from "@/components/PartnerAccessGate";
import { ScreenHeader } from "@/components/ScreenHeader";
import { enhanceMenuPhoto } from "@/services/photoEnhancer";
import { BranchLocationPicker, type PickedBranchLocation } from "@/components/BranchLocationPicker";
import {
  createMenuSection,
  deleteMenuItem,
  deleteMenuSection,
  fetchCatalogTemplates,
  createMerchantBranch,
  fetchMerchantBranches,
  fetchMerchantCatalogCategory,
  fetchRestaurantMenu,
  saveMenuItem,
  setMerchantBranchActive,
  setMenuItemAvailability,
  setMenuItemPrescriptionRequirement,
  updateMenuSection,
  type MerchantBranch,
  type CatalogTemplateSection,
  type MenuItem,
  type MenuSection,
} from "@/services/restaurant";
import { API_BASE_URL } from "@/config";
import { getPartnerRole, type PartnerRole } from "@/services/partnerOnboarding";
import { useSaveAction } from "@/hooks/useSaveAction";

const CATALOG_ROLES: readonly PartnerRole[] = [
  "restaurant",
  "grocery_store",
  "retail_shop",
];

export function RestaurantMenuManager() {
  const { themeColors, tokens, styles } = useMenuManagerTheme();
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
  const [pickedLocation, setPickedLocation] = useState<PickedBranchLocation | null>(null);
  const [branchPickerOpen, setBranchPickerOpen] = useState(false);
  const [selectedSection, setSelectedSection] = useState("");
  const [dishName, setDishName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [sizeLabels, setSizeLabels] = useState("");
  const [optionLabels, setOptionLabels] = useState("");
  const [spiceLevel, setSpiceLevel] = useState<0 | 1 | 2 | 3>(0);
  const [requiresPrescription, setRequiresPrescription] = useState(false);
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [weightGrams, setWeightGrams] = useState("");
  const [inStock, setInStock] = useState(true);
  const [photoUrl, setPhotoUrl] = useState("");
  const [photoPreviewUri, setPhotoPreviewUri] = useState("");
  const [enhancedPreviewUrl, setEnhancedPreviewUrl] = useState("");
  const [error, setError] = useState("");
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const saveAction = useSaveAction<MenuItem>();
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [renamingSectionId, setRenamingSectionId] = useState<string | null>(null);
  const [renamingSectionName, setRenamingSectionName] = useState("");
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
  const quickCategories: readonly FluentCategory[] =
    isGrocery || isRetail ? MARKET_FLUENT_CATEGORIES : FOOD_FLUENT_CATEGORIES;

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
        setSavedMessage("Category created.");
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
      setSavedMessage("Category created.");
    } catch (cause) {
      console.error("Could not add restaurant menu section.", cause);
      setError(cause instanceof Error ? cause.message : "Could not add menu section.");
    } finally {
      setSaving(false);
    }
  };

  const renameSection = async (section: MenuSection) => {
    const name = renamingSectionName.trim();
    if (name.length < 2 || name.length > 48) {
      setError("Category names must contain between 2 and 48 characters.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const updated = await updateMenuSection(section.id, { name });
      setSections((current) =>
        current
          .map((entry) =>
            entry.id === updated.id
              ? { ...entry, name: updated.name, sortOrder: updated.sortOrder }
              : entry,
          )
          .sort((a, b) => a.sortOrder - b.sortOrder),
      );
      setRenamingSectionId(null);
      setRenamingSectionName("");
      setSavedMessage("Category updated.");
    } catch (cause) {
      console.error("Could not rename catalog category.", cause);
      setError(cause instanceof Error ? cause.message : "Could not update category.");
    } finally {
      setSaving(false);
    }
  };

  const moveSection = async (sectionId: string, direction: -1 | 1) => {
    const index = sections.findIndex((section) => section.id === sectionId);
    const target = sections[index + direction];
    const selected = sections[index];
    if (!selected || !target) return;
    setSaving(true);
    setError("");
    try {
      const [updatedSelected, updatedTarget] = await Promise.all([
        updateMenuSection(selected.id, { sortOrder: target.sortOrder }),
        updateMenuSection(target.id, { sortOrder: selected.sortOrder }),
      ]);
      setSections((current) =>
        current
          .map((section) => {
            const updated =
              section.id === updatedSelected.id
                ? updatedSelected
                : section.id === updatedTarget.id
                  ? updatedTarget
                  : null;
            return updated
              ? {
                  ...section,
                  name: updated.name,
                  sortOrder: updated.sortOrder,
                }
              : section;
          })
          .sort((a, b) => a.sortOrder - b.sortOrder),
      );
      setSavedMessage("Category order saved.");
    } catch (cause) {
      console.error("Could not reorder catalog categories.", cause);
      setError(cause instanceof Error ? cause.message : "Could not reorder categories.");
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteSection = (section: MenuSection) => {
    Alert.alert(
      "Delete category?",
      section.items.length
        ? "Move or delete its products before deleting this category."
        : `Delete “${section.name}”?`,
      section.items.length
        ? [{ text: "Done" }]
        : [
            { text: "Cancel", style: "cancel" },
            {
              text: "Delete",
              style: "destructive",
              onPress: () => void deleteSection(section),
            },
          ],
    );
  };

  const deleteSection = async (section: MenuSection) => {
    setSaving(true);
    setError("");
    try {
      await deleteMenuSection(section.id);
      const remaining = sections.filter((entry) => entry.id !== section.id);
      setSections(remaining);
      if (selectedSection === section.id) {
        setSelectedSection(remaining[0]?.id ?? "");
      }
      setSavedMessage("Category deleted.");
    } catch (cause) {
      console.error("Could not delete catalog category.", cause);
      setError(cause instanceof Error ? cause.message : "Could not delete category.");
    } finally {
      setSaving(false);
    }
  };

  const addBranch = async () => {
    if (
      branchName.trim().length < 2 ||
      !pickedLocation ||
      pickedLocation.address.trim().length < 2
    ) {
      setError("Enter a branch name and pick its location on the map.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const branch = await createMerchantBranch({
        name: branchName.trim(),
        address: pickedLocation.address.trim(),
        latitude: pickedLocation.latitude,
        longitude: pickedLocation.longitude,
      });
      setBranches((current) => [...current, branch]);
      setBranchName("");
      setPickedLocation(null);
      setSavedMessage("Branch location saved.");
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
      setSavedMessage("Branch availability saved.");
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
      setEnhancedPreviewUrl(enhanced.imageUrl);
    } catch (cause) {
      console.error("Could not capture or enhance restaurant menu photo.", cause);
      setError(cause instanceof Error ? cause.message : "Could not process menu photo.");
    } finally {
      setSaving(false);
    }
  };

  const beginEditItem = (item: MenuItem) => {
    const formatOptions = (groups: MenuItem["optionGroups"]) =>
      groups
        .flatMap((group) =>
          group.options.map((option) =>
            option.priceAmd > 0
              ? `${option.label}:${option.priceAmd}`
              : option.label,
          ),
        )
        .join(", ");
    const sizeGroup = item.optionGroups.filter((group) =>
      group.label.toLocaleLowerCase().includes("size"),
    );
    const otherGroups = item.optionGroups.filter(
      (group) => !group.label.toLocaleLowerCase().includes("size"),
    );
    setEditingItemId(item.id);
    setSelectedSection(item.sectionId);
    setDishName(item.name);
    setDescription(item.description);
    setPrice(String(item.priceAmd));
    setSizeLabels(formatOptions(sizeGroup));
    setOptionLabels(formatOptions(otherGroups));
    setSpiceLevel(item.spiceLevel);
    setRequiresPrescription(item.requiresPrescription);
    setSku(item.sku ?? "");
    setBarcode(item.barcode ?? "");
    setWeightGrams(item.weightGrams ? String(item.weightGrams) : "");
    setInStock(item.available);
    setPhotoUrl(item.photoUrl ?? "");
    setPhotoPreviewUri("");
    setEnhancedPreviewUrl(item.photoUrl ?? "");
    setError("");
  };

  const deleteItem = async (item: MenuItem) => {
    setSaving(true);
    setError("");
    try {
      await deleteMenuItem(item.id);
      setSections((current) =>
        current.map((section) => ({
          ...section,
          items: section.items.filter((entry) => entry.id !== item.id),
        })),
      );
      if (editingItemId === item.id) setEditingItemId(null);
      setSavedMessage("Product deleted.");
    } catch (cause) {
      console.error("Could not delete catalog item.", cause);
      setError(cause instanceof Error ? cause.message : "Could not delete product.");
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteItem = (item: MenuItem) => {
    Alert.alert(
      "Delete product?",
      `Delete “${item.name}” from the catalog?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => void deleteItem(item),
        },
      ],
    );
  };

  const cancelEditItem = () => {
    setEditingItemId(null);
    setDishName("");
    setDescription("");
    setPrice("");
    setSizeLabels("");
    setOptionLabels("");
    setSpiceLevel(0);
    setRequiresPrescription(false);
    setSku("");
    setBarcode("");
    setWeightGrams("");
    setInStock(true);
    setPhotoUrl("");
    setPhotoPreviewUri("");
    setEnhancedPreviewUrl("");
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
      const item = await saveAction.run(() => saveMenuItem({
        sectionId: selectedSection,
        catalogCategory,
        name: dishName.trim(),
        description: description.trim(),
        priceAmd: numericPrice,
        requiresPrescription:
          catalogCategory === "PHARMACY" && requiresPrescription,
        ...(isGrocery || isRetail
          ? {
              ...(sku.trim() ? { sku: sku.trim() } : {}),
              ...(barcode.trim() ? { barcode: barcode.trim() } : {}),
              ...(weightGrams.trim()
                ? { weightGrams: Math.round(Number(weightGrams)) }
                : {}),
              isInStock: inStock,
            }
          : {}),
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
      }, editingItemId ?? undefined));
      if (!item) {
        setError(saveAction.error ?? "Could not save this product.");
        return;
      }
      setSections((current) => current.map((section) => {
        if (section.id !== item.sectionId) return section;
        const alreadyExists = section.items.some((entry) => entry.id === item.id);
        return {
          ...section,
          items: alreadyExists
            ? section.items.map((entry) => (entry.id === item.id ? item : entry))
            : [...section.items, item],
        };
      }));
      setSavedMessage(editingItemId ? "Product updated." : "Product created.");
      setEditingItemId(null);
      setDishName("");
      setDescription("");
      setPrice("");
      setSizeLabels("");
      setOptionLabels("");
      setSpiceLevel(0);
      setRequiresPrescription(false);
      setSku("");
      setBarcode("");
      setWeightGrams("");
      setInStock(true);
      setPhotoUrl("");
      setPhotoPreviewUri("");
      setEnhancedPreviewUrl("");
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
    setSavedMessage("Availability saved.");
    try {
      const updated = await setMenuItemAvailability(item.id, available);
      setSections((current) => current.map((section) => ({
        ...section,
        items: section.items.map((entry) => entry.id === updated.id ? updated : entry),
      })));
      setSavedMessage("Prescription requirement saved.");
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
          title={isRetail || isGrocery ? "Catalog manager" : "Menu manager"}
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
                  trackColor={{ false: tokens.colors.disabled, true: tokens.colors.monochrome }}
                  thumbColor={tokens.colors.onPrimary}
                />
              </View>
            ))}
            <TextInput
              onChangeText={setBranchName}
              placeholder="Branch name"
              placeholderTextColor={tokens.colors.textSubtle}
              style={styles.input}
              value={branchName}
            />
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => setBranchPickerOpen(true)}
              style={styles.mapPickButton}
            >
              <Ionicons
                name={pickedLocation ? "location" : "map-outline"}
                size={18}
                color={tokens.colors.textMuted}
              />
              <View style={styles.mapPickCopy}>
                <Text style={styles.mapPickTitle}>
                  {pickedLocation ? "Location pinned" : "Pick location on map"}
                </Text>
                <Text numberOfLines={2} style={styles.muted}>
                  {pickedLocation?.address ??
                    "Search an address, drop a pin, or use your GPS location."}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={tokens.colors.muted} />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              disabled={saving}
              onPress={() => void addBranch()}
              style={styles.secondaryAction}
            >
              <Ionicons name="add" size={16} color={tokens.colors.textMuted} />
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
                    (section) =>
                      section.name.toLocaleLowerCase() === category.label.toLocaleLowerCase(),
                  );
                  return (
                    <TouchableOpacity
                      key={category.id}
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
                        void createMenuSection(category.label)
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
                      <Image
                        source={category.icon}
                        resizeMode="contain"
                        style={styles.categoryChipIconSmall}
                      />
                      <Text
                        style={[
                          styles.categoryChipText,
                          existing && selectedSection === existing.id && styles.categoryChipTextActive,
                        ]}
                      >
                        {category.label}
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
                placeholderTextColor={tokens.colors.textSubtle}
                style={styles.input}
                value={sectionName}
              />
              <TouchableOpacity
                accessibilityRole="button"
                disabled={saving}
                onPress={() => void addSection()}
                style={styles.iconAction}
              >
                {saving ? <ActivityIndicator color={tokens.colors.onPrimary} /> : <Ionicons name="add" size={22} color={tokens.colors.onPrimary} />}
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.formCard}>
            <Text style={styles.sectionHeading}>
              {isGrocery || isRetail ? "Add Product" : "Add a dish or drink"}
            </Text>
            <TextInput onChangeText={setDishName} placeholder={isGrocery || isRetail ? "Product name" : "Dish name"} placeholderTextColor={tokens.colors.textSubtle} style={styles.input} value={dishName} />
            <TextInput onChangeText={setDescription} placeholder={isGrocery || isRetail ? "Product details" : "Description and ingredients"} placeholderTextColor={tokens.colors.textSubtle} style={[styles.input, styles.multiline]} multiline value={description} />
            <TextInput
              keyboardType="number-pad"
              onChangeText={setPrice}
              placeholder="Price in Armenian Dram (AMD)"
              placeholderTextColor={tokens.colors.textSubtle}
              style={styles.input}
              value={price}
            />
            {isGrocery || isRetail ? (
              <>
                <TextInput
                  onChangeText={setSku}
                  placeholder="SKU (optional)"
                  placeholderTextColor={tokens.colors.textSubtle}
                  autoCapitalize="characters"
                  style={styles.input}
                  value={sku}
                />
                <TextInput
                  onChangeText={setBarcode}
                  placeholder="Barcode (optional)"
                  placeholderTextColor={tokens.colors.textSubtle}
                  keyboardType="number-pad"
                  style={styles.input}
                  value={barcode}
                />
                <TextInput
                  onChangeText={setWeightGrams}
                  placeholder="Unit / weight in grams (optional)"
                  placeholderTextColor={tokens.colors.textSubtle}
                  keyboardType="number-pad"
                  style={styles.input}
                  value={weightGrams}
                />
                <View style={styles.prescriptionToggle}>
                  <View style={styles.prescriptionCopy}>
                    <Text style={styles.prescriptionTitle}>In stock</Text>
                    <Text style={styles.muted}>
                      Turn off to mark this product sold out.
                    </Text>
                  </View>
                  <Switch
                    accessibilityLabel="In stock"
                    value={inStock}
                    onValueChange={setInStock}
                    trackColor={{ false: tokens.colors.disabled, true: tokens.colors.monochrome }}
                    thumbColor={tokens.colors.onPrimary}
                  />
                </View>
              </>
            ) : null}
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
                  trackColor={{ false: tokens.colors.disabled, true: tokens.colors.monochrome }}
                  thumbColor={tokens.colors.onPrimary}
                />
              </View>
            ) : null}
            {!isGrocery && !isRetail ? (
              <>
                <TextInput
                  onChangeText={setSizeLabels}
                  placeholder="Sizes: Small, Large:500"
                  placeholderTextColor={tokens.colors.textSubtle}
                  style={styles.input}
                  value={sizeLabels}
                />
                <TextInput
                  onChangeText={setOptionLabels}
                  placeholder="Extras: No garlic, Extra cheese:300"
                  placeholderTextColor={tokens.colors.textSubtle}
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
                    {level === 0 ? "None" : `${level} / 3`}
                  </Text>
                </TouchableOpacity>
                  ))}
                </View>
              </>
            ) : null}
            <View style={styles.photoRow}>
              {photoPreviewUri ? (
                <Image source={{ uri: photoPreviewUri }} style={styles.photoPreview} />
              ) : enhancedPreviewUrl ? (
                <Image source={{ uri: enhancedPreviewUrl }} style={styles.photoPreview} />
              ) : (
                <View style={styles.photoPlaceholder}>
                  <FoodCategoryArtwork category="nearby" style={styles.artwork} />
                </View>
              )}
              <View style={styles.photoCopy}>
                <Text style={styles.itemName}>
                  {isGrocery || isRetail ? "Studio product photo" : "Studio dish photo"}
                </Text>
                <Text style={styles.muted}>
                  Capture, then send to Vonix image processing for background removal and menu-ready lighting.
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={saving}
                  onPress={() => void captureDishPhoto()}
                  style={styles.secondaryAction}
                >
                  <Ionicons name="camera-outline" size={16} color={tokens.colors.textMuted} />
                  <Text style={styles.accentText}>Capture photo</Text>
                </TouchableOpacity>
              </View>
            </View>
            {photoUrl && enhancedPreviewUrl ? (
              <View style={styles.compareRow}>
                <View style={styles.compareCell}>
                  <Text style={styles.compareLabel}>Before</Text>
                  <Image source={{ uri: photoPreviewUri }} style={styles.compareImage} />
                </View>
                <View style={styles.compareCell}>
                  <Text style={[styles.compareLabel, styles.accentText]}>After</Text>
                  <Image source={{ uri: enhancedPreviewUrl }} style={styles.compareImage} />
                </View>
              </View>
            ) : null}
            {photoUrl ? <Text style={styles.success}>Enhanced image ready for menu</Text> : null}
            <AnimatedAddButton
              busy={saving || !catalogCategoryReady}
              retail={isGrocery || isRetail}
              onPress={() => void addDish()}
            />
          </View>

          <View style={styles.sectionCard}>
            <View style={styles.listHeader}>
              <Text style={styles.sectionHeading}>Availability</Text>
              <TouchableOpacity accessibilityRole="button" onPress={() => void loadMenu()}>
                <Ionicons name="refresh-outline" size={19} color={tokens.colors.textMuted} />
              </TouchableOpacity>
            </View>
            {loading ? <ActivityIndicator color={tokens.colors.textMuted} /> : null}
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
              <Text style={styles.muted}>{isGrocery || isRetail ? "Your catalog is empty. Add your first product above." : "Your menu is empty. Add your first dish above."}</Text>
            ) : null}
          </View>
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        </ScrollView>
        <Dialog
          visible={saveAction.saved}
          title="Saved"
          description={editingItemId ? "The catalog changes are saved." : "The catalog item is saved."}
          onClose={saveAction.clearSaved}
          primaryAction={{
            label: "Done",
            onPress: saveAction.clearSaved,
          }}
        />
        {cameraOpen ? (
          <View style={styles.cameraOverlay}>
            <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" mode="picture" />
            <View style={styles.cameraControls}>
              <TouchableOpacity accessibilityRole="button" onPress={() => setCameraOpen(false)} style={styles.cancelCamera}>
                <Ionicons name="close" size={22} color={tokens.colors.onPrimary} />
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" disabled={saving} onPress={() => void takeAndEnhancePhoto()} style={styles.capture}>
                {saving ? <ActivityIndicator color={tokens.colors.onPrimary} /> : <Ionicons name="camera" size={22} color={tokens.colors.onPrimary} />}
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
        <BranchLocationPicker
          visible={branchPickerOpen}
          onCancel={() => setBranchPickerOpen(false)}
          onConfirm={(location) => {
            setPickedLocation(location);
            setBranchPickerOpen(false);
          }}
        />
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
  const { themeColors, tokens, styles } = useMenuManagerTheme();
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
        <Text style={styles.muted}>
          {new Intl.NumberFormat("hy-AM").format(item.priceAmd)} ֏
          {item.spiceLevel > 0 ? ` · spice ${item.spiceLevel}/3` : ""}
        </Text>
        <Text style={[styles.stock, item.available ? styles.available : styles.soldOut]}>
          {item.available ? "In stock" : "Sold out"}
        </Text>
      </View>
      <Switch
        accessibilityLabel={`${item.name} availability`}
        value={item.available}
        onValueChange={onToggle}
        trackColor={{ false: tokens.colors.disabled, true: tokens.colors.monochrome }}
      />
      {showPrescription ? (
        <Switch
          accessibilityLabel={`${item.name} prescription required`}
          value={item.requiresPrescription}
          onValueChange={onPrescriptionToggle}
          trackColor={{ false: tokens.colors.disabled, true: tokens.colors.monochrome }}
        />
      ) : null}
    </Animated.View>
  );
}

function AnimatedAddButton({ busy, retail, onPress }: { busy: boolean; retail?: boolean; onPress: () => void }) {
  const { themeColors, tokens, styles } = useMenuManagerTheme();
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
        {busy ? <ActivityIndicator color={tokens.colors.onPrimary} /> : <Text style={styles.primaryText}>{retail ? "Add product" : "Add dish to menu"}</Text>}
      </TouchableOpacity>
    </Animated.View>
  );
}

export default function RestaurantMenuManagerRoute() {
  return <RestaurantMenuManager />;
}

function useMenuManagerTheme() {
  const tokens = useTokens();
  return { themeColors: tokens.colors, tokens, styles: createStyles(tokens) };
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: { gap: tokens.spacing.md, padding: tokens.spacing.lg, paddingBottom: 40 },
  sectionCard: { gap: tokens.spacing.md, padding: tokens.spacing.lg, borderRadius: tokens.radii.card, borderCurve: "continuous", borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface },
  formCard: { gap: tokens.spacing.md, padding: tokens.spacing.lg, borderRadius: tokens.radii.card, borderCurve: "continuous", borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface },
  prescriptionToggle: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.md, padding: tokens.spacing.md, borderRadius: tokens.radii.button, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surfaceMuted },
  branchRow: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: tokens.spacing.md, padding: tokens.spacing.sm, borderRadius: tokens.radii.button, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surfaceMuted },
  prescriptionCopy: { flex: 1, gap: 3 },
  prescriptionTitle: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  categoryRow: { gap: tokens.spacing.sm, paddingVertical: tokens.spacing.xxs, paddingRight: tokens.spacing.xs },
  templateGrid: { flexDirection: "row", flexWrap: "wrap", gap: tokens.spacing.sm },
  templateCard: { width: "31%", flexGrow: 1, alignItems: "center", gap: tokens.spacing.xs, padding: tokens.spacing.sm, borderRadius: tokens.radii.inner, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface },
  templateCardActive: { borderColor: tokens.colors.monochrome, backgroundColor: tokens.colors.surfaceMuted },
  templateIcon: { width: 44, height: 44, borderRadius: 12 },
  templateName: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600", textAlign: "center" },
  categoryChip: { minHeight: tokens.sizes.touchTarget, flexDirection: "row", alignItems: "center", gap: tokens.spacing.xs, paddingHorizontal: tokens.spacing.md, borderRadius: tokens.radii.pill, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface },
  categoryChipActive: { borderColor: tokens.colors.monochrome, backgroundColor: tokens.colors.surfaceMuted },
  categoryChipText: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  categoryChipTextActive: { color: tokens.colors.textMuted },
  categoryChipIcon: { width: 64, height: 64 },
  categoryChipIconSmall: { width: 32, height: 32 },
  categoryCount: { color: tokens.colors.muted, fontSize: 10, fontWeight: "700" },
  sectionHeading: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, fontWeight: "700" },
  sectionChoice: { minHeight: tokens.sizes.touchTarget, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: tokens.spacing.md, borderRadius: tokens.radii.button, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface },
  sectionSelected: { borderWidth: 1, borderColor: tokens.colors.monochrome, backgroundColor: tokens.colors.surfaceMuted },
  sectionName: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  muted: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  inlineForm: { flexDirection: "row", gap: tokens.spacing.sm },
  input: { minHeight: 52, flex: 1, paddingHorizontal: tokens.spacing.md, borderWidth: 1, borderColor: tokens.colors.border, borderRadius: tokens.radii.button, color: tokens.colors.text, backgroundColor: tokens.colors.surface, fontSize: tokens.typography.caption.fontSize },
  multiline: { minHeight: 64, paddingTop: 12, textAlignVertical: "top" },
  iconAction: { width: 52, minHeight: 52, alignItems: "center", justifyContent: "center", borderRadius: tokens.radii.button, backgroundColor: tokens.colors.monochrome },
  fieldLabel: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600", letterSpacing: 0.4 },
  levels: { flexDirection: "row", gap: 7 },
  level: { flex: 1, minHeight: 38, alignItems: "center", justifyContent: "center", borderRadius: 13, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface },
  levelActive: { borderColor: tokens.colors.monochrome, backgroundColor: tokens.colors.surfaceMuted },
  levelText: { color: tokens.colors.muted, fontSize: 10, fontWeight: "700" },
  accentText: { color: tokens.colors.textMuted, fontSize: 11, fontWeight: "700" },
  photoRow: { flexDirection: "row", gap: 12, alignItems: "center", padding: 10, borderRadius: 18, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface },
  photoPreview: { width: 86, height: 86, borderRadius: 22 },
  photoPlaceholder: { width: 86, height: 86, overflow: "hidden", borderRadius: 22, backgroundColor: tokens.colors.surfaceMuted },
  artwork: { width: 86, height: 86 },
  photoCopy: { flex: 1, gap: 6 },
  secondaryAction: { minHeight: 34, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 9, borderRadius: 12, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surfaceMuted },
  mapPickButton: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, padding: tokens.spacing.md, borderRadius: tokens.radii.button, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surfaceMuted },
  mapPickCopy: { flex: 1, gap: 3 },
  mapPickTitle: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "700" },
  compareRow: { flexDirection: "row", gap: tokens.spacing.sm },
  compareCell: { flex: 1, gap: 6, alignItems: "center" },
  compareLabel: { color: tokens.colors.muted, fontSize: 10, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase" },
  compareImage: { width: "100%", aspectRatio: 1, borderRadius: 14, backgroundColor: tokens.colors.surfaceMuted },
  success: { color: tokens.colors.success, fontSize: 11, fontWeight: "700" },
  primaryAction: { minHeight: 52, alignItems: "center", justifyContent: "center", borderRadius: tokens.radii.button, backgroundColor: tokens.colors.monochrome },
  primaryText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  listHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  menuItem: { minHeight: 76, flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm, padding: tokens.spacing.sm, borderRadius: tokens.radii.inner, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface },
  itemPhoto: { width: 52, height: 52, borderRadius: 15 },
  itemCopy: { flex: 1, gap: 3 },
  itemName: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  stock: { fontSize: 10, fontWeight: "700" },
  available: { color: tokens.colors.success },
  soldOut: { color: tokens.colors.danger },
  error: { color: tokens.colors.danger, fontSize: 12, lineHeight: 18 },
  cameraOverlay: { ...StyleSheet.absoluteFill, backgroundColor: "#000000" },
  cameraControls: { position: "absolute", left: 22, right: 22, bottom: 35, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cancelCamera: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 24, backgroundColor: "#202020" },
  capture: { width: 64, height: 64, alignItems: "center", justifyContent: "center", borderRadius: 22, backgroundColor: tokens.colors.monochrome },
});
