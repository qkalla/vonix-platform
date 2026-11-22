import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { Link, useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  Platform,
  TouchableOpacity,
  View,
} from "react-native";
import { APP_LANGUAGES, useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { selectionHaptic } from "@/services/haptics";
import * as SecureStore from "expo-secure-store";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { LinearGradient } from "expo-linear-gradient";
import { Theme } from "@/constants/Theme";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { ScreenHeader } from "@/components/ScreenHeader";
import { ActiveFoodOrdersDrawer } from "@/components/ActiveFoodOrdersDrawer";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";
import { GlassCard } from "@/components/GlassCard";
import { ModalAtmosphere } from "@/components/ModalAtmosphere";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch } from "@/store/store";
import {
  selectDestination,
  selectOrigin,
  selectTripHistory,
  setDestination,
  setOrigin,
} from "@/store/vonixSlices";
import {
  getSavedPlaces,
  removeSavedPlace,
  renameSavedPlace,
  savePlace,
  type SavedPlace,
} from "@/services/savedPlaces";
import {
  searchPlaces,
  type PlaceSearchResult,
} from "@/services/locationSearch";
import type { VonixPlace } from "@/type";
import { isValidE164Phone, normalizePhoneInput } from "@/services/phoneNumber";
import { getVonixCoinWallet } from "@/services/vonixApi";

const PASSENGER_PROFILE_KEY = "vonix.passenger.profile";

export default function Account() {
  const { language, setLanguage, t } = useLanguage();
  const { appearance, darkMode } = useAppTheme();
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch<AppDispatch>();
  const router = useRouter();
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const tripHistory = useSelector(selectTripHistory);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [profileVisible, setProfileVisible] = useState(false);
  const [languageVisible, setLanguageVisible] = useState(false);
  const [savedPlacesVisible, setSavedPlacesVisible] = useState(false);
  const [editingPlace, setEditingPlace] = useState<SavedPlace | null>(null);
  const [editingLabel, setEditingLabel] = useState("");
  const [newPlace, setNewPlace] = useState<VonixPlace | null>(null);
  const [newPlaceLabel, setNewPlaceLabel] = useState("");
  const [addressQuery, setAddressQuery] = useState("");
  const [addressResults, setAddressResults] = useState<PlaceSearchResult[]>([]);
  const [addressSearchLoading, setAddressSearchLoading] = useState(false);
  const [addressSearchError, setAddressSearchError] = useState(false);
  const [passengerName, setPassengerName] = useState("");
  const [passengerPhone, setPassengerPhone] = useState("");
  const [coinBalance, setCoinBalance] = useState<number | null>(null);

  const loadSavedPlaces = useCallback(async () => {
    try {
      setSavedPlaces(await getSavedPlaces());
      setMessage(null);
    } catch (cause) {
      console.error("Could not load saved places.", cause);
      setMessage(t("account.genericError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    // The secure-storage read resolves asynchronously and hydrates this screen.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadSavedPlaces();
  }, [loadSavedPlaces]);

  useEffect(() => {
    if (IS_BUSINESS_APP) return;
    let active = true;
    void getVonixCoinWallet()
      .then((wallet) => {
        if (active) setCoinBalance(wallet.balanceCoins);
      })
      .catch((cause: unknown) => {
        console.warn("Could not load Vonix Coins.", cause);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const loadPassengerProfile = async () => {
      try {
        let serialized: string | null = null;
        try {
          serialized = await SecureStore.getItemAsync(PASSENGER_PROFILE_KEY);
        } catch (cause) {
          console.warn(
            "Secure storage is unavailable; falling back to AsyncStorage for passenger profile.",
            cause,
          );
          serialized = await AsyncStorage.getItem(PASSENGER_PROFILE_KEY);
        }

        if (!serialized) return;
        const profile: unknown = JSON.parse(serialized);
        if (
          typeof profile === "object" &&
          profile !== null &&
          "name" in profile &&
          "phone" in profile &&
          typeof profile.name === "string" &&
          typeof profile.phone === "string"
        ) {
          setPassengerName(profile.name);
          setPassengerPhone(profile.phone);
        } else {
          throw new Error("Saved passenger profile is invalid.");
        }
      } catch (cause: unknown) {
        console.error("Could not load the passenger profile.", cause);
        setMessage(t("account.genericError"));
      }
    };

    void loadPassengerProfile();
  }, [t]);

  const openSavePlace = (place: VonixPlace | null, label = "") => {
    setEditingPlace(null);
    setNewPlace(place);
    setNewPlaceLabel(label);
    setAddressQuery("");
    setAddressResults([]);
    setAddressSearchLoading(false);
    setAddressSearchError(false);
    setSavedPlacesVisible(true);
  };

  const changeAddressQuery = (query: string) => {
    setAddressQuery(query);
    setAddressResults([]);
    setAddressSearchLoading(false);
    setAddressSearchError(false);
  };

  const handleSave = async () => {
    if (!newPlace || busy) return;
    const placeLabel = newPlaceLabel.trim();
    if (!placeLabel) return;
    setBusy(true);
    setMessage(null);
    try {
      setSavedPlaces(await savePlace(placeLabel, newPlace));
      setSavedPlacesVisible(false);
      setNewPlace(null);
      setMessage(`${placeLabel} · ${t("account.savedOnDevice")}`);
    } catch (cause) {
      console.error("Could not save the passenger's place.", cause);
      setMessage(t("account.genericError"));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const query = addressQuery.trim();
    if (query.length < 2 || !savedPlacesVisible || newPlace) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setAddressSearchLoading(true);
      void searchPlaces(query, controller.signal, language)
        .then(setAddressResults)
        .catch((cause: unknown) => {
          if (!controller.signal.aborted) {
            console.error("Could not search for a saved address.", cause);
            setAddressSearchError(true);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setAddressSearchLoading(false);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [addressQuery, language, newPlace, savedPlacesVisible]);

  const chooseSavedPlace = (
    item: SavedPlace,
    target: "origin" | "destination"
  ) => {
    dispatch(
      target === "origin"
        ? setOrigin(item.place)
        : setDestination(item.place)
    );
    router.push("/(tabs)");
  };

  const deleteSavedPlace = async (item: SavedPlace) => {
    try {
      setSavedPlaces(await removeSavedPlace(item.id));
    } catch (cause) {
      console.error("Could not remove the saved place.", cause);
      setMessage(t("account.genericError"));
    }
  };

  const confirmDelete = (item: SavedPlace) => {
    Alert.alert(t("account.removePlaceTitle"), item.label, [
      { text: t("account.keep"), style: "cancel" },
      {
        text: t("account.remove"),
        style: "destructive",
        onPress: () => void deleteSavedPlace(item),
      },
    ]);
  };

  const savePassengerProfile = async () => {
    const name = passengerName.trim();
    const phone = passengerPhone.trim();
    if (name.length < 2) {
      setProfileNotice(t("account.profileNameError"));
      setProfileVisible(false);
      return;
    }
    if (phone && !isValidE164Phone(phone)) {
      setProfileNotice(t("account.phoneError"));
      setProfileVisible(false);
      return;
    }
    setBusy(true);
    try {
      try {
        await SecureStore.setItemAsync(
          PASSENGER_PROFILE_KEY,
          JSON.stringify({ name, phone: normalizePhoneInput(phone) })
        );
      } catch (cause) {
        console.warn(
          "Secure storage is unavailable; falling back to AsyncStorage for passenger profile.",
          cause,
        );
        await AsyncStorage.setItem(
          PASSENGER_PROFILE_KEY,
          JSON.stringify({ name, phone: normalizePhoneInput(phone) })
        );
      }
      setPassengerName(name);
      setProfileNotice(null);
      setProfileVisible(false);
      setMessage(t("account.profileSaved"));
    } catch (cause) {
      console.error("Could not save the passenger profile.", cause);
      setMessage(t("account.genericError"));
    } finally {
      setBusy(false);
    }
  };

  const beginEditPlace = (item: SavedPlace) => {
    setEditingPlace(item);
    setEditingLabel(item.label);
  };

  const savePlaceLabel = async () => {
    if (!editingPlace || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      setSavedPlaces(await renameSavedPlace(editingPlace.id, editingLabel));
      setEditingPlace(null);
      setMessage(t("account.placeUpdated"));
    } catch (cause) {
      setMessage(
        cause instanceof Error
          ? cause.message
          : "Saved place could not be updated."
      );
    } finally {
      setBusy(false);
    }
  };

  const chooseLanguage = async (
    nextLanguage: (typeof APP_LANGUAGES)[number]["code"],
  ) => {
    try {
      await setLanguage(nextLanguage);
      setLanguageVisible(false);
      setMessage(null);
      selectionHaptic();
    } catch (cause) {
      console.error("Could not save app language.", cause);
      setMessage(t("account.languageSaveError"));
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? insets.top : 0}
        style={styles.keyboardContainer}
      >
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader
        title={t("account.title")}
      />
      <ScrollView
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <GlassCard contentStyle={styles.profileCardContent} style={styles.profileCard}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("account.editProfile")}
            onPress={() => setProfileVisible(true)}
            style={styles.profileCardButton}
          >
          <LinearGradient
            colors={["#2563EB", "#1E40AF", "#0F172A"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.avatarFrame}
          >
            <View style={styles.avatarInner}>
              <Text style={styles.avatarInitials}>
                {passengerName
                  ? passengerName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("")
                  : "V"}
              </Text>
            </View>
          </LinearGradient>
          <View style={styles.profileCopy}>
            <Text style={styles.profileTitle}>
              {passengerName || t("account.profile")}
            </Text>
            <Text style={styles.profileSubtitle}>
              {passengerPhone || t("account.addPhone")}
            </Text>
            <View style={styles.profileTrust}>
              <Ionicons
                name={passengerPhone ? "shield-checkmark-outline" : "shield-outline"}
                size={13}
                color={passengerPhone ? Theme.colors.success : Theme.colors.muted}
              />
              <Text style={styles.profileTrustText}>
                {t(passengerPhone ? "account.phoneAddedUnverified" : "account.phoneNotVerified")}
              </Text>
            </View>
            <View style={styles.ratingBadge}>
              <Ionicons name="star-outline" size={12} color={Theme.colors.blue} />
              <Text style={styles.ratingBadgeText}>
                {t("account.riderRatingUnavailable")}
              </Text>
            </View>
          </View>
          <View style={styles.editProfileAction}>
            <Ionicons name="create-outline" size={17} color={Theme.colors.text} />
            <Text style={styles.editProfileText}>{t("account.editProfile")}</Text>
          </View>
          </TouchableOpacity>
          {profileNotice ? (
            <View accessibilityRole="alert" style={styles.profileNotice}>
              <Ionicons
                name="alert-circle-outline"
                size={16}
                color={Theme.colors.danger}
              />
              <Text style={styles.profileNoticeText}>{profileNotice}</Text>
            </View>
          ) : null}
        </GlassCard>

        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>{t("account.savedPlaces")}</Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("account.savedPlaces")}
            onPress={() => {
              setEditingPlace(null);
              setNewPlace(null);
              changeAddressQuery("");
              setAddressSearchLoading(false);
              setSavedPlacesVisible(true);
            }}
            style={styles.sectionAction}
          >
            <Text style={styles.sectionActionText}>{t("account.manage")}</Text>
            <Ionicons name="chevron-forward" size={15} color={Theme.colors.blue} />
          </TouchableOpacity>
        </View>

        <View style={styles.quickSaveGroup}>
          <Text style={styles.groupEyebrow}>{t("account.addAddress")}</Text>
          <View style={styles.quickSaveActions}>
            <TouchableOpacity
              accessibilityRole="button"
              disabled={!origin || busy}
              onPress={() => openSavePlace(origin, "Home")}
              style={[
                styles.quickSaveRow,
                (!origin || busy) && styles.disabledButton,
              ]}
            >
              <Ionicons name="navigate-outline" size={20} color={Theme.colors.blue} />
              <Text style={styles.quickSaveText}>{t("account.savePickup")}</Text>
              <Ionicons name="chevron-forward" size={17} color={Theme.colors.muted} />
            </TouchableOpacity>
            <View style={styles.groupDivider} />
            <TouchableOpacity
              accessibilityRole="button"
              disabled={!destination || busy}
              onPress={() => openSavePlace(destination, "Work")}
              style={[
                styles.quickSaveRow,
                (!destination || busy) && styles.disabledButton,
              ]}
            >
              <Ionicons name="location-outline" size={20} color={Theme.colors.blue} />
              <Text style={styles.quickSaveText}>{t("account.saveDestination")}</Text>
              <Ionicons name="chevron-forward" size={17} color={Theme.colors.muted} />
            </TouchableOpacity>
          </View>
          {busy ? (
            <ActivityIndicator color={Theme.colors.blue} style={{ marginTop: 12 }} />
          ) : null}
        </View>
        {message ? (
          <Text accessibilityRole="alert" style={styles.infoMessage}>
            {message}
          </Text>
        ) : null}

        {loading ? (
          <ActivityIndicator color={Theme.colors.blue} style={{ margin: 20 }} />
        ) : savedPlaces.length ? (
          <View style={styles.savedList}>
            {savedPlaces.map((item, index) => (
              <React.Fragment key={item.id}>
                {index > 0 ? <View style={styles.groupDivider} /> : null}
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`${item.label}, ${t("account.useAsDestination")}`}
                  onPress={() => chooseSavedPlace(item, "destination")}
                  style={styles.savedRow}
                >
                  <Ionicons name="location-outline" size={20} color={Theme.colors.blue} />
                  <View style={styles.savedInfo}>
                    <Text numberOfLines={1} style={styles.savedLabel}>{item.label}</Text>
                    <Text numberOfLines={1} style={styles.savedAddress}>
                      {item.place.description}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={17} color={Theme.colors.muted} />
                </TouchableOpacity>
              </React.Fragment>
            ))}
          </View>
        ) : (
          <View style={styles.emptySaved}>
            <Ionicons name="map-outline" size={20} color={Theme.colors.muted} />
            <Text style={styles.emptySavedText}>
              {t("account.emptySaved")}
            </Text>
          </View>
        )}

        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>{t("account.tripHistory")}</Text>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("account.tripHistory")}
          onPress={() => router.push("/(tabs)/activity")}
          style={[styles.navigationCard, styles.tripHistoryCard]}
        >
          <Ionicons name="time-outline" size={21} color={Theme.colors.blue} />
          <View style={styles.profileCopy}>
            <Text style={styles.savedLabel}>{t("account.yourActivity")}</Text>
            {tripHistory.length ? (
              <Text style={styles.savedAddress}>
                {tripHistory.length} {t("activity.savedCount")}
              </Text>
            ) : null}
          </View>
          <Ionicons name="chevron-forward" size={18} color={Theme.colors.muted} />
        </TouchableOpacity>

        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>{t("orders.personalTitle")}</Text>
        </View>
        <ActiveFoodOrdersDrawer mode="personal" />

        {!IS_BUSINESS_APP ? (
          <>
            <View style={styles.sectionHeading}>
              <Text style={styles.sectionTitle}>{t("account.coins")}</Text>
            </View>
            <View style={styles.paymentOption}>
              <Ionicons name="sparkles-outline" size={22} color={Theme.colors.amber} />
              <View style={styles.profileCopy}>
                <Text style={styles.paymentOptionText}>
                  {coinBalance === null
                    ? t("account.coinsLoading")
                    : `${new Intl.NumberFormat(language).format(coinBalance)} ֏`}
                </Text>
                <Text style={styles.paymentDisabledText}>{t("account.coinsEarnRate")}</Text>
              </View>
            </View>
          </>
        ) : null}

        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>{t("account.payment")}</Text>
        </View>
        <View style={styles.paymentOptions}>
          <TouchableOpacity
            accessibilityRole="radio"
            accessibilityState={{ selected: true }}
            style={[styles.paymentOption, styles.paymentOptionSelected]}
          >
            <Ionicons name="cash-outline" size={22} color={Theme.colors.blue} />
            <View style={styles.profileCopy}>
              <Text style={styles.paymentOptionText}>{t("account.cash")}</Text>
            </View>
            <View style={styles.selectedMark}>
              <Ionicons name="checkmark" size={13} color="#FFFFFF" />
            </View>
          </TouchableOpacity>
          <View
            accessibilityRole="text"
            accessibilityState={{ disabled: true }}
            style={[styles.paymentOption, styles.paymentOptionDisabled]}
          >
            <Ionicons name="wallet-outline" size={22} color={Theme.colors.muted} />
            <View style={styles.profileCopy}>
              <Text style={styles.paymentOptionText}>{t("account.wallet")}</Text>
              <Text style={styles.paymentDisabledText}>
                {t("account.walletUnavailable")}
              </Text>
            </View>
            <Ionicons name="lock-closed-outline" size={16} color={Theme.colors.muted} />
          </View>
          <View
            accessibilityRole="radio"
            accessibilityState={{ disabled: true }}
            style={[styles.paymentOption, styles.paymentOptionDisabled]}
          >
            <Ionicons name="card-outline" size={22} color={Theme.colors.muted} />
            <View style={styles.profileCopy}>
              <Text style={styles.paymentOptionText}>{t("account.card")}</Text>
              <Text style={styles.paymentDisabledText}>{t("account.paymentUnavailable")}</Text>
            </View>
            <Ionicons name="lock-closed-outline" size={16} color={Theme.colors.muted} />
          </View>
        </View>
        <Link href="/settings" asChild>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("account.appSettings")}
            style={styles.paymentOption}
          >
            <View style={styles.settingsIcon}>
              <Ionicons
                name="settings-outline"
                size={19}
                color={Theme.colors.blue}
              />
            </View>
            <Text style={styles.paymentOptionText}>{t("account.appSettings")}</Text>
            <Ionicons
              name="chevron-forward"
              size={17}
              color={Theme.colors.muted}
            />
          </TouchableOpacity>
        </Link>
        <Link href="/support" asChild>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Vonix Support"
            style={styles.paymentOption}
          >
            <View style={styles.settingsIcon}>
              <Ionicons
                name="chatbubble-ellipses-outline"
                size={19}
                color={Theme.colors.blue}
              />
            </View>
            <Text style={styles.paymentOptionText}>Vonix Support</Text>
            <Ionicons
              name="chevron-forward"
              size={17}
              color={Theme.colors.muted}
            />
          </TouchableOpacity>
        </Link>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => router.push((IS_BUSINESS_APP ? "/driver/dashboard" : "/driver") as never)}
          style={styles.driverPortal}
        >
          <View style={styles.driverPortalIcon}>
            <Ionicons name="car-sport-outline" size={20} color={Theme.colors.blue} />
          </View>
          <Text style={styles.driverPortalTitle}>
            {IS_BUSINESS_APP ? t("account.driveWith") : t("account.earnWithVonix")}
          </Text>
          <Ionicons name="chevron-forward" size={18} color={Theme.colors.text} />
        </TouchableOpacity>

        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>{t("account.settings")}</Text>
        </View>
        <View style={styles.settingsCard}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("account.language")}
            onPress={() => setLanguageVisible(true)}
            style={styles.settingsRow}
          >
            <View style={styles.settingsIcon}>
              <Ionicons name="globe-outline" size={18} color={Theme.colors.blue} />
            </View>
            <View style={styles.profileCopy}>
              <Text style={styles.savedLabel}>{t("account.language")}</Text>
              <Text style={styles.savedAddress}>
                {APP_LANGUAGES.find((item) => item.code === language)?.nativeLabel}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={17} color={Theme.colors.muted} />
          </TouchableOpacity>
          <View style={styles.settingsDivider} />
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("account.appearance")}
            onPress={() => router.push("/settings")}
            style={styles.settingsRow}
          >
            <View style={styles.settingsIcon}>
              <Ionicons
                name={appearance === "light" ? "sunny-outline" : "moon-outline"}
                size={18}
                color={Theme.colors.blue}
              />
            </View>
            <View style={styles.profileCopy}>
              <Text style={styles.savedLabel}>{t("account.appearance")}</Text>
              <Text style={styles.savedAddress}>{t(`account.appearance.${appearance}`)}</Text>
            </View>
            <Ionicons name="chevron-forward" size={17} color={Theme.colors.muted} />
          </TouchableOpacity>
        </View>
      </ScrollView>
      <Modal
        animationType="slide"
        onRequestClose={() => setLanguageVisible(false)}
        transparent
        visible={languageVisible}
      >
        <View style={styles.modalBackdrop}>
          <ModalAtmosphere />
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t("account.language")}</Text>
              <TouchableOpacity
                accessibilityLabel={t("nav.close")}
                accessibilityRole="button"
                onPress={() => setLanguageVisible(false)}
              >
                <Ionicons name="close" size={23} color={Theme.colors.text} />
              </TouchableOpacity>
            </View>
            {APP_LANGUAGES.map((item) => (
              <TouchableOpacity
                key={item.code}
                accessibilityRole="radio"
                accessibilityState={{ selected: item.code === language }}
                onPress={() => void chooseLanguage(item.code)}
                style={styles.languageOption}
              >
                <Text style={styles.languageOptionText}>{item.nativeLabel}</Text>
                <Text style={styles.languageOptionDescription}>
                  {item.label}
                </Text>
                {item.code === language ? (
                  <Ionicons
                    name="checkmark-circle"
                    size={20}
                    color={Theme.colors.blue}
                  />
                ) : null}
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </Modal>
      <Modal
        animationType="slide"
        onRequestClose={() => setProfileVisible(false)}
        transparent
        visible={profileVisible}
      >
        <View style={styles.modalBackdrop}>
          <ModalAtmosphere />
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t("account.profileTitle")}</Text>
              <TouchableOpacity
                accessibilityLabel={t("nav.close")}
                accessibilityRole="button"
                onPress={() => {
                  setProfileNotice(null);
                  setProfileVisible(false);
                }}
              >
                <Ionicons name="close" size={23} color={Theme.colors.text} />
              </TouchableOpacity>
            </View>
            <Text style={styles.cardEyebrow}>{t("account.fullName")}</Text>
            <TextInput
              autoCapitalize="words"
              onChangeText={(value) => {
                setPassengerName(value);
                setProfileNotice(null);
              }}
              placeholder={t("account.fullName")}
              placeholderTextColor={Theme.colors.muted}
              style={styles.input}
              value={passengerName}
            />
            <Text style={styles.cardEyebrow}>{t("account.phoneOptional")}</Text>
            <PhoneNumberInput
              autoComplete="tel"
              onFocus={() => {
                if (!passengerPhone) setPassengerPhone("+374");
              }}
              onChangeText={setPassengerPhone}
              placeholder="+374 XXXXXXXXX"
              placeholderTextColor={Theme.colors.muted}
              style={styles.input}
              value={passengerPhone}
            />
            <Text style={styles.modalNote}>
              {t("account.profilePrivacy")}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              disabled={busy}
              onPress={() => void savePassengerProfile()}
              style={styles.modalPrimary}
            >
              <Text style={styles.modalPrimaryText}>
                {busy ? "…" : t("account.saveProfile")}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal
        animationType="slide"
        onRequestClose={() => {
          setSavedPlacesVisible(false);
          setEditingPlace(null);
          setNewPlace(null);
        }}
        transparent
        visible={savedPlacesVisible}
      >
        <View style={styles.modalBackdrop}>
          <ModalAtmosphere />
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            style={styles.modalKeyboard}
          >
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingPlace
                  ? t("account.editSavedPlace")
                  : t("account.savedPlaces")}
              </Text>
              <TouchableOpacity
                accessibilityLabel={t("nav.close")}
                accessibilityRole="button"
                onPress={() => {
                  setSavedPlacesVisible(false);
                  setEditingPlace(null);
                  setNewPlace(null);
                }}
              >
                <Ionicons name="close" size={23} color={Theme.colors.text} />
              </TouchableOpacity>
            </View>
            {editingPlace ? (
              <>
                <Text style={styles.modalNote} numberOfLines={2}>
                  {editingPlace.place.description}
                </Text>
                <TextInput
                  autoCapitalize="words"
                  maxLength={32}
                  onChangeText={setEditingLabel}
                  placeholder={t("account.savedPlaceName")}
                  placeholderTextColor={Theme.colors.muted}
                  style={styles.input}
                  value={editingLabel}
                />
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => void savePlaceLabel()}
                  style={styles.modalPrimary}
                >
                  <Text style={styles.modalPrimaryText}>
                    {busy ? "…" : t("account.saveChanges")}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => setEditingPlace(null)}
                  style={styles.modalSecondary}
                >
                  <Text style={styles.modalSecondaryText}>
                    {t("account.backSavedPlaces")}
                  </Text>
                </TouchableOpacity>
              </>
            ) : newPlace ? (
              <>
                <Text style={styles.modalNote} numberOfLines={2}>
                  {newPlace.description}
                </Text>
                <TextInput
                  accessibilityLabel={t("account.savedPlaceName")}
                  autoCapitalize="words"
                  maxLength={32}
                  onChangeText={setNewPlaceLabel}
                  placeholder={t("account.savedPlaceName")}
                  placeholderTextColor={Theme.colors.muted}
                  returnKeyType="done"
                  style={styles.input}
                  value={newPlaceLabel}
                />
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={busy || !newPlaceLabel.trim()}
                  onPress={() => void handleSave()}
                  style={[
                    styles.modalPrimary,
                    (busy || !newPlaceLabel.trim()) && styles.disabledButton,
                  ]}
                >
                  <Text style={styles.modalPrimaryText}>
                    {busy ? "…" : t("account.saveChanges")}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => setNewPlace(null)}
                  style={styles.modalSecondary}
                >
                  <Text style={styles.modalSecondaryText}>
                    {t("account.backSavedPlaces")}
                  </Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TextInput
                  accessibilityLabel={t("account.savedPlaces")}
                  autoCapitalize="words"
                  onChangeText={changeAddressQuery}
                  placeholder={t("account.searchAddress")}
                  placeholderTextColor={Theme.colors.muted}
                  returnKeyType="search"
                  style={styles.input}
                  value={addressQuery}
                />
                {addressSearchLoading ? (
                  <ActivityIndicator color={Theme.colors.blue} />
                ) : null}
                <ScrollView
                  keyboardShouldPersistTaps="handled"
                  style={styles.modalList}
                >
                  {addressResults.map((result) => (
                    <TouchableOpacity
                      key={result.id}
                      accessibilityRole="button"
                      onPress={() => {
                        setNewPlace({
                          location: result.location,
                          description: [result.label, result.subtitle]
                            .filter(Boolean)
                            .join(", "),
                        });
                        setNewPlaceLabel(result.label.slice(0, 32));
                      }}
                      style={styles.modalPlace}
                    >
                      <Ionicons
                        name="location-outline"
                        size={19}
                        color={Theme.colors.blue}
                      />
                      <View style={styles.profileCopy}>
                        <Text numberOfLines={1} style={styles.savedLabel}>
                          {result.label}
                        </Text>
                        <Text numberOfLines={1} style={styles.savedAddress}>
                          {result.subtitle}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                  {addressQuery.trim().length >= 2 &&
                  !addressSearchLoading &&
                  addressResults.length === 0 ? (
                    <Text style={styles.modalNote}>
                      {t(addressSearchError ? "account.addressSearchError" : "account.noAddressResults")}
                    </Text>
                  ) : null}
                  {savedPlaces.map((item) => (
                    <View key={item.id} style={styles.modalPlace}>
                      <View style={styles.profileCopy}>
                        <Text style={styles.savedLabel}>{item.label}</Text>
                        <Text numberOfLines={2} style={styles.savedAddress}>
                          {item.place.description}
                        </Text>
                      </View>
                      <TouchableOpacity
                        accessibilityLabel={`Edit ${item.label}`}
                        accessibilityRole="button"
                        onPress={() => beginEditPlace(item)}
                        style={styles.smallAction}
                      >
                        <Ionicons name="create-outline" size={18} color={Theme.colors.blue} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        accessibilityLabel={`Remove ${item.label}`}
                        accessibilityRole="button"
                        onPress={() => confirmDelete(item)}
                        style={styles.smallAction}
                      >
                        <Ionicons name="trash-outline" size={18} color={Theme.colors.muted} />
                      </TouchableOpacity>
                    </View>
                  ))}
                  {!savedPlaces.length && addressQuery.trim().length < 2 ? (
                    <Text style={styles.modalNote}>{t("account.savedPlacesEmpty")}</Text>
                  ) : null}
                </ScrollView>
              </>
            )}
          </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  keyboardContainer: { flex: 1 },
  content: { padding: 20, paddingBottom: 112, gap: 13 },
  header: { marginBottom: 5 },
  eyebrow: {
    color: Theme.colors.blue,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.5,
  },
  title: { color: Theme.colors.text, fontSize: 29, fontWeight: "800", marginTop: 5 },
  profileCard: {
    borderRadius: 16,
    borderWidth: 0,
    backgroundColor: Theme.colors.white,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 3,
  },
  profileCardContent: {
    minHeight: 104,
    padding: 14,
    gap: 10,
  },
  profileCardButton: {
    minHeight: 104,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  profileNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: Theme.colors.dangerSoft,
  },
  profileNoticeText: {
    flex: 1,
    color: Theme.colors.danger,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "600",
  },
  editProfileAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: Theme.colors.white,
  },
  editProfileText: { color: Theme.colors.text, fontSize: 10, fontWeight: "700" },
  languageCard: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    padding: 12,
    borderRadius: 16,
    borderCurve: "continuous",
    borderWidth: 0,
    backgroundColor: Theme.colors.white,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 3,
  },
  avatarFrame: {
    width: 60,
    height: 60,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 17,
    padding: 2,
    backgroundColor: Theme.colors.blue,
  },
  avatarInner: {
    flex: 1,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
    borderWidth: 0,
    backgroundColor: "#1E40AF",
  },
  avatarInitials: { color: "#FFFFFF", fontSize: 21, fontWeight: "900", letterSpacing: 0.4 },
  profileCopy: { flex: 1, minWidth: 0 },
  profileTitle: { color: Theme.colors.text, fontSize: 16, fontWeight: "800" },
  profileSubtitle: { color: Theme.colors.muted, fontSize: 11, marginTop: 4 },
  profileTrust: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 7 },
  profileTrustText: { color: Theme.colors.muted, fontSize: 10, fontWeight: "600" },
  ratingBadge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    marginTop: 6,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: Theme.colors.white,
  },
  ratingBadgeText: { color: Theme.colors.blue, fontSize: 9, fontWeight: "700" },
  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 38,
    marginTop: 2,
  },
  tripHistoryCard: { marginBottom: 5 },
  sectionTitle: { color: Theme.colors.text, fontSize: 16, fontWeight: "700" },
  sectionAction: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 8,
  },
  sectionActionText: { color: Theme.colors.blue, fontSize: 11, fontWeight: "700" },
  quickSaveGroup: {
    paddingHorizontal: 14,
    paddingTop: 12,
    borderWidth: 0,
    borderRadius: 16,
    backgroundColor: Theme.colors.white,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 3,
  },
  cardEyebrow: {
    color: Theme.colors.blue,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1,
  },
  groupEyebrow: {
    color: Theme.colors.blue,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1,
    paddingHorizontal: 2,
    paddingBottom: 4,
  },
  input: {
    minHeight: 43,
    paddingHorizontal: 12,
    marginTop: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Theme.colors.border,
    borderRadius: 12,
    color: Theme.colors.text,
    fontSize: 12,
    backgroundColor: Theme.colors.white,
  },
  quickSaveActions: { marginTop: 3 },
  quickSaveRow: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  quickSaveText: {
    flex: 1,
    color: Theme.colors.text,
    fontSize: 12,
    fontWeight: "700",
  },
  disabledButton: { opacity: 0.4 },
  actionBadge: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  groupDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 52,
    backgroundColor: Theme.colors.border,
  },
  infoMessage: { color: Theme.colors.blue, fontSize: 11, marginHorizontal: 3 },
  savedList: {
    paddingHorizontal: 12,
    borderWidth: 0,
    borderRadius: 16,
    backgroundColor: Theme.colors.white,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 3,
  },
  savedRow: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  savedInfo: { flex: 1, minWidth: 0, gap: 4 },
  savedLabel: { color: Theme.colors.text, fontSize: 12, fontWeight: "700" },
  savedAddress: { color: Theme.colors.muted, fontSize: 10, lineHeight: 14 },
  smallAction: {
    width: 30,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  emptySaved: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    padding: 14,
    borderRadius: 16,
    borderCurve: "continuous",
    borderWidth: 0,
    backgroundColor: Theme.colors.white,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 3,
  },
  emptySavedText: { flex: 1, color: Theme.colors.muted, fontSize: 11, lineHeight: 16 },
  navigationCard: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    padding: 13,
    borderWidth: 0,
    borderRadius: 16,
    borderCurve: "continuous",
    backgroundColor: Theme.colors.white,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 3,
  },
  paymentOptions: { gap: 8 },
  paymentOption: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    padding: 13,
    borderWidth: 0,
    borderRadius: 16,
    borderCurve: "continuous",
    backgroundColor: Theme.colors.white,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 3,
  },
  paymentOptionSelected: { backgroundColor: Theme.colors.white },
  paymentOptionDisabled: { opacity: 0.58 },
  paymentOptionIcon: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: Theme.colors.white,
  },
  walletIcon: { backgroundColor: Theme.colors.white },
  paymentOptionText: { color: Theme.colors.text, fontSize: 12, fontWeight: "800" },
  paymentDisabledText: { color: Theme.colors.muted, fontSize: 10, marginTop: 3 },
  paymentIcon: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
    backgroundColor: Theme.colors.white,
  },
  selectedMark: {
    width: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    backgroundColor: Theme.colors.blue,
  },
  paymentNote: {
    color: Theme.colors.muted,
    fontSize: 10,
    lineHeight: 15,
    marginTop: -4,
    paddingHorizontal: 3,
  },
  settingsCard: {
    paddingHorizontal: 12,
    borderWidth: 0,
    borderRadius: 16,
    borderCurve: "continuous",
    backgroundColor: Theme.colors.white,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 3,
  },
  settingsRow: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 8,
  },
  settingsIcon: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: Theme.colors.white,
  },
  settingsLabel: { flex: 1 },
  settingsDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 47,
    backgroundColor: Theme.colors.border,
  },
  driverPortal: {
    minHeight: 70,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    padding: 13,
    marginTop: 4,
    borderRadius: 16,
    borderWidth: 0,
    borderColor: "transparent",
    backgroundColor: Theme.colors.white,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 3,
  },
  driverPortalIcon: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: Theme.colors.white,
  },
  driverPortalTitle: { color: Theme.colors.text, fontSize: 13, fontWeight: "800" },
  linkRow: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 4,
  },
  linkText: { flex: 1, color: Theme.colors.text, fontSize: 12, fontWeight: "600" },
  modalBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "transparent",
  },
  modalKeyboard: { flex: 1, justifyContent: "flex-end" },
  modalCard: {
    maxHeight: "82%",
    padding: 20,
    paddingBottom: 30,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    backgroundColor: Theme.colors.white,
    borderTopWidth: 1,
    borderColor: "rgba(59,130,246,0.28)",
    shadowColor: "#020617",
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.28,
    shadowRadius: 22,
    elevation: 18,
    gap: 10,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  modalTitle: { color: Theme.colors.text, fontSize: 19, fontWeight: "800" },
  modalNote: { color: Theme.colors.muted, fontSize: 12, lineHeight: 18 },
  modalPrimary: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
    borderRadius: 12,
    backgroundColor: Theme.colors.blue,
  },
  modalPrimaryText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  modalSecondary: { minHeight: 40, alignItems: "center", justifyContent: "center" },
  modalSecondaryText: { color: Theme.colors.blue, fontSize: 12, fontWeight: "700" },
  modalList: { flexGrow: 0 },
  languageOption: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Theme.colors.border,
  },
  languageOptionText: { flex: 1, color: Theme.colors.text, fontSize: 14, fontWeight: "700" },
  languageOptionDescription: { color: Theme.colors.muted, fontSize: 11 },
  modalPlace: {
    minHeight: 66,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Theme.colors.border,
  },
});
