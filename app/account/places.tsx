import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useDispatch } from "react-redux";
import {
  AppText,
  BottomSheet,
  Chip,
  Dialog,
  Divider,
  EmptyState,
  ErrorState,
  IconButton,
  ListRow,
  PrimaryButton,
  SearchBar,
  Skeleton,
  TextButton,
  TextField,
  TopBar,
  useLockedNavigation,
} from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import type { DesignTokens } from "@/constants/tokens";
import { selectionHaptic } from "@/services/haptics";
import { searchPlaces, type PlaceSearchResult } from "@/services/locationSearch";
import {
  getSavedPlaces,
  removeSavedPlace,
  renameSavedPlace,
  savePlace,
  type SavedPlace,
} from "@/services/savedPlaces";
import { useAppTheme } from "@/services/theme";
import type { AppDispatch } from "@/store/store";
import { setDestination } from "@/store/vonixSlices";
import type { VonixPlace } from "@/type";
import { AuthRequiredError } from "@/services/authGuard";

export default function SavedPlacesScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { language, tt } = useUiText();
  const { push } = useLockedNavigation();
  const dispatch = useDispatch<AppDispatch>();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [places, setPlaces] = useState<SavedPlace[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<SavedPlace | null>(null);
  const [pendingPlace, setPendingPlace] = useState<VonixPlace | null>(null);
  const [labelDraft, setLabelDraft] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [placeToDelete, setPlaceToDelete] = useState<SavedPlace | null>(null);
  const [formError, setFormError] = useState<string | undefined>(undefined);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      setPlaces(await getSavedPlaces());
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void getSavedPlaces()
      .then((list) => {
        if (active) setPlaces(list);
      })
      .catch(() => {
        if (active) setLoadError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const clean = searchQuery.trim();
    if (!sheetOpen || editing || pendingPlace || clean.length < 2) {
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearching(true);
      setSearchError(false);
      void searchPlaces(clean, controller.signal, language)
        .then(setSearchResults)
        .catch(() => {
          if (!controller.signal.aborted) setSearchError(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [editing, language, pendingPlace, searchQuery, sheetOpen]);

  const openAddSheet = (presetLabel?: string) => {
    setEditing(null);
    setPendingPlace(null);
    setLabelDraft(presetLabel ?? "");
    setSearchQuery("");
    setSearchResults([]);
    setFormError(undefined);
    setSheetOpen(true);
  };

  const openEditSheet = (place: SavedPlace) => {
    setEditing(place);
    setPendingPlace(null);
    setLabelDraft(place.label);
    setFormError(undefined);
    setSheetOpen(true);
  };

  const handleSave = async () => {
    const cleanLabel = labelDraft.trim();
    if (!cleanLabel) {
      setFormError("Enter a label such as Home or Work.");
      return;
    }
    setSaving(true);
    setFormError(undefined);
    try {
      if (editing) {
        setPlaces(await renameSavedPlace(editing.id, cleanLabel));
      } else if (pendingPlace) {
        setPlaces(await savePlace(cleanLabel, pendingPlace));
      }
      selectionHaptic();
      setSheetOpen(false);
    } catch (cause) {
      if (!(cause instanceof AuthRequiredError)) {
        setFormError(
          cause instanceof Error ? cause.message : "Could not save this place.",
        );
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!placeToDelete) return;
    const target = placeToDelete;
    setPlaceToDelete(null);
    try {
      setPlaces(await removeSavedPlace(target.id));
      selectionHaptic();
    } catch {
      setLoadError(true);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar
        title={tt("ui.places.title")}
        fallbackRoute="/(tabs)/account"
        right={
          <IconButton
            accessibilityLabel={tt("ui.places.add")}
            icon="add"
            tone="ghost"
            onPress={() => openAddSheet()}
          />
        }
      />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.skeletonWrap}>
            <Skeleton width="100%" height={56} />
            <Skeleton width="100%" height={56} />
            <Skeleton width="100%" height={56} />
          </View>
        ) : loadError ? (
          <ErrorState
            title={tt("ui.places.title")}
            description={tt("account.genericError", "Could not load saved places.")}
            retryLabel={tt("ui.common.retry")}
            onRetry={() => {
              setLoading(true);
              void load();
            }}
          />
        ) : places.length === 0 ? (
          <EmptyState
            icon="bookmark-outline"
            title={tt("ui.places.emptyTitle")}
            description={tt("ui.places.emptyBody")}
            action={
              <PrimaryButton
                label={tt("ui.places.add")}
                onPress={() => openAddSheet(tt("ui.places.home"))}
              />
            }
          />
        ) : (
          <>
            {places.map((item, index) => (
              <ListRow
                key={item.id}
                icon={
                  item.label.toLowerCase() === "home"
                    ? "home-outline"
                    : item.label.toLowerCase() === "work"
                      ? "briefcase-outline"
                      : "location-outline"
                }
                title={item.label}
                subtitle={item.place.description}
                showChevron={false}
                showDivider={index < places.length - 1}
                onPress={() => {
                  dispatch(setDestination(item.place));
                  push("/(tabs)" as never);
                }}
                trailing={
                  <View style={styles.rowActions}>
                    <IconButton
                      accessibilityLabel={`Edit ${item.label}`}
                      icon="create-outline"
                      tone="ghost"
                      onPress={() => openEditSheet(item)}
                    />
                    <IconButton
                      accessibilityLabel={`Delete ${item.label}`}
                      icon="trash-outline"
                      tone="ghost"
                      iconColor={tokens.colors.danger}
                      onPress={() => setPlaceToDelete(item)}
                    />
                  </View>
                }
              />
            ))}
            <View style={styles.addFooter}>
              <PrimaryButton
                label={tt("ui.places.add")}
                fullWidth
                onPress={() => openAddSheet()}
              />
            </View>
          </>
        )}
      </ScrollView>

      <BottomSheet
        visible={sheetOpen}
        title={editing ? tt("ui.places.edit") : tt("ui.places.add")}
        onClose={() => setSheetOpen(false)}
        scrollable
      >
        {editing || pendingPlace ? (
          <View style={styles.sheetForm}>
            <AppText variant="bodyCompact" tone="muted" numberOfLines={2}>
              {editing ? editing.place.description : pendingPlace?.description}
            </AppText>
            <View style={styles.chipRow}>
              {[tt("ui.places.home"), tt("ui.places.work"), tt("ui.places.other")].map(
                (preset) => (
                  <Chip
                    key={preset}
                    label={preset}
                    selected={labelDraft.toLowerCase() === preset.toLowerCase()}
                    onPress={() => setLabelDraft(preset)}
                  />
                ),
              )}
            </View>
            <TextField
              label={tt("ui.places.labelField")}
              value={labelDraft}
              onChangeText={(value) => {
                setLabelDraft(value);
                setFormError(undefined);
              }}
              maxLength={32}
              placeholder={tt("ui.places.home")}
              error={formError}
            />
            <PrimaryButton
              label={saving ? tt("ui.common.saving") : tt("ui.common.save")}
              fullWidth
              loading={saving}
              onPress={handleSave}
            />
            {!editing ? (
              <TextButton
                label={tt("ui.common.search")}
                onPress={() => setPendingPlace(null)}
              />
            ) : null}
          </View>
        ) : (
          <View style={styles.sheetForm}>
            <SearchBar
              value={searchQuery}
              onChangeText={(value) => {
                setSearchQuery(value);
                if (value.trim().length < 2) {
                  setSearchResults([]);
                  setSearching(false);
                  setSearchError(false);
                }
              }}
              onClear={() => {
                setSearchQuery("");
                setSearchResults([]);
                setSearching(false);
                setSearchError(false);
              }}
              placeholder={tt("ui.places.search")}
              accessibilityLabel={tt("ui.places.search")}
            />
            <ListRow
              icon="map-outline"
              title={tt("ui.places.pickOnMap")}
              onPress={() => {
                setSheetOpen(false);
                push("/location-picker" as never);
              }}
              showDivider
            />
            {searching ? (
              <View style={styles.skeletonWrap}>
                <Skeleton width="100%" height={48} />
                <Skeleton width="100%" height={48} />
              </View>
            ) : searchError ? (
              <AppText variant="caption" tone="danger">
                {tt("account.addressSearchError", "Could not search addresses.")}
              </AppText>
            ) : (
              searchResults.map((result, index) => (
                <React.Fragment key={result.id}>
                  <ListRow
                    icon="location-outline"
                    title={result.label}
                    subtitle={result.subtitle}
                    showChevron={false}
                    onPress={() => {
                      setPendingPlace({
                        location: result.location,
                        description: [result.label, result.subtitle]
                          .filter(Boolean)
                          .join(", "),
                      });
                      if (!labelDraft) setLabelDraft(result.label.slice(0, 32));
                    }}
                  />
                  {index < searchResults.length - 1 ? <Divider /> : null}
                </React.Fragment>
              ))
            )}
          </View>
        )}
      </BottomSheet>

      <Dialog
        visible={placeToDelete !== null}
        title={tt("ui.places.deleteTitle")}
        description={placeToDelete?.label}
        onClose={() => setPlaceToDelete(null)}
        secondaryAction={{
          label: tt("ui.common.cancel"),
          onPress: () => setPlaceToDelete(null),
        }}
        primaryAction={{
          label: tt("ui.common.remove"),
          tone: "danger",
          onPress: handleDelete,
        }}
      />
    </SafeAreaView>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: tokens.colors.background,
    },
    content: {
      paddingHorizontal: tokens.spacing.screen,
      paddingTop: tokens.spacing.sm,
      paddingBottom: tokens.spacing.xxl,
    },
    skeletonWrap: {
      gap: tokens.spacing.sm,
      paddingTop: tokens.spacing.sm,
    },
    rowActions: {
      flexDirection: "row",
      alignItems: "center",
    },
    addFooter: {
      paddingTop: tokens.spacing.lg,
    },
    sheetForm: {
      gap: tokens.spacing.md,
      paddingBottom: tokens.spacing.md,
    },
    chipRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: tokens.spacing.xs,
    },
  });
