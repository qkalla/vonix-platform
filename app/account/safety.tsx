import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Linking, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  BottomSheet,
  Dialog,
  Divider,
  EmptyState,
  IconButton,
  ListRow,
  PrimaryButton,
  SectionHeader,
  Skeleton,
  Switch,
  TextField,
  Toast,
  TopBar,
} from "@/components/ui";
import { useUiText } from "@/components/ui/i18n";
import { useTokens } from "@/components/ui/useTokens";
import {
  loadAutoShareTrips,
  loadTrustedContacts,
  saveAutoShareTrips,
  saveTrustedContacts,
  type TrustedContact,
} from "@/components/account/accountStorage";
import type { DesignTokens } from "@/constants/tokens";
import { selectionHaptic } from "@/services/haptics";
import { isValidE164Phone, normalizePhoneInput } from "@/services/phoneNumber";
import { useAppTheme } from "@/services/theme";

export default function SafetyScreen() {
  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();

  const [loading, setLoading] = useState(true);
  const [contacts, setContacts] = useState<TrustedContact[]>([]);
  const [autoShare, setAutoShare] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("+374");
  const [formError, setFormError] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [contactToRemove, setContactToRemove] = useState<TrustedContact | null>(null);
  const [emergencyDialogOpen, setEmergencyDialogOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const hydrate = useCallback(async () => {
    try {
      const [loadedContacts, sharePref] = await Promise.all([
        loadTrustedContacts(),
        loadAutoShareTrips(),
      ]);
      setContacts(loadedContacts);
      setAutoShare(sharePref);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const handleToggleAutoShare = async (value: boolean) => {
    setAutoShare(value);
    await saveAutoShareTrips(value);
    selectionHaptic();
  };

  const handleAddContact = async () => {
    const cleanName = contactName.trim();
    const cleanPhone = normalizePhoneInput(contactPhone);
    if (cleanName.length < 2) {
      setFormError("Enter a contact name.");
      return;
    }
    if (!isValidE164Phone(cleanPhone)) {
      setFormError(tt("ui.profile.phoneError"));
      return;
    }
    setSaving(true);
    setFormError(undefined);
    try {
      const next: TrustedContact[] = [
        ...contacts,
        { id: `tc-${Date.now()}`, name: cleanName, phone: cleanPhone },
      ];
      await saveTrustedContacts(next);
      setContacts(next);
      setAddOpen(false);
      setContactName("");
      setContactPhone("+374");
      selectionHaptic();
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveContact = async () => {
    if (!contactToRemove) return;
    const target = contactToRemove;
    setContactToRemove(null);
    const next = contacts.filter((c) => c.id !== target.id);
    await saveTrustedContacts(next);
    setContacts(next);
    selectionHaptic();
  };

  const handleEmergencyCall = async () => {
    setEmergencyDialogOpen(false);
    try {
      await Linking.openURL("tel:112");
    } catch {
      setToast("Could not open the phone dialer.");
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar
        title={tt("ui.safety.title")}
        fallbackRoute="/(tabs)/account"
        right={
          <IconButton
            accessibilityLabel={tt("ui.safety.addContact")}
            icon="add"
            tone="ghost"
            onPress={() => {
              setFormError(undefined);
              setContactName("");
              setContactPhone("+374");
              setAddOpen(true);
            }}
          />
        }
      />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {loading ? (
          <View style={styles.skeletonWrap}>
            <Skeleton width="100%" height={56} />
            <Skeleton width="100%" height={56} />
          </View>
        ) : (
          <>
            <Switch
              label={tt("ui.safety.autoShare")}
              subtitle={tt("ui.safety.autoShareHint")}
              value={autoShare}
              onValueChange={(value) => void handleToggleAutoShare(value)}
            />
            <Divider />

            <View style={styles.section}>
              <SectionHeader
                title={tt("ui.safety.contactsTitle")}
                action={
                  <IconButton
                    accessibilityLabel={tt("ui.safety.addContact")}
                    icon="person-add-outline"
                    tone="ghost"
                    onPress={() => {
                      setFormError(undefined);
                      setAddOpen(true);
                    }}
                  />
                }
              />
              {contacts.length === 0 ? (
                <EmptyState
                  icon="people-outline"
                  title={tt("ui.safety.emptyContactsTitle")}
                  description={tt("ui.safety.emptyContactsBody")}
                  action={
                    <PrimaryButton
                      label={tt("ui.safety.addContact")}
                      onPress={() => {
                        setFormError(undefined);
                        setAddOpen(true);
                      }}
                    />
                  }
                />
              ) : (
                contacts.map((contact, idx) => (
                  <ListRow
                    key={contact.id}
                    icon="person-outline"
                    title={contact.name}
                    subtitle={contact.phone}
                    showChevron={false}
                    showDivider={idx < contacts.length - 1}
                    trailing={
                      <IconButton
                        accessibilityLabel={`Remove ${contact.name}`}
                        icon="trash-outline"
                        tone="ghost"
                        iconColor={tokens.colors.danger}
                        onPress={() => setContactToRemove(contact)}
                      />
                    }
                  />
                ))
              )}
            </View>

            <Divider />

            <ListRow
              icon="call-outline"
              title={tt("ui.safety.emergencyTitle")}
              subtitle={tt("ui.safety.emergencySubtitle")}
              destructive
              onPress={() => setEmergencyDialogOpen(true)}
            />
          </>
        )}
      </ScrollView>

      <BottomSheet
        visible={addOpen}
        title={tt("ui.safety.addContact")}
        onClose={() => setAddOpen(false)}
      >
        <View style={styles.sheetForm}>
          <TextField
            label={tt("ui.safety.contactName")}
            value={contactName}
            onChangeText={(value) => {
              setContactName(value);
              setFormError(undefined);
            }}
            placeholder={tt("ui.safety.contactName")}
            autoCapitalize="words"
          />
          <TextField
            label={tt("ui.safety.contactPhone")}
            value={contactPhone}
            onChangeText={(value) => {
              setContactPhone(normalizePhoneInput(value));
              setFormError(undefined);
            }}
            keyboardType="phone-pad"
            placeholder="+374 XXXXXXXXX"
            maxLength={16}
            error={formError}
          />
          <PrimaryButton
            label={tt("ui.common.save")}
            fullWidth
            loading={saving}
            onPress={handleAddContact}
          />
        </View>
      </BottomSheet>

      <Dialog
        visible={contactToRemove !== null}
        title={tt("ui.safety.removeTitle")}
        description={contactToRemove?.name}
        onClose={() => setContactToRemove(null)}
        secondaryAction={{
          label: tt("ui.common.cancel"),
          onPress: () => setContactToRemove(null),
        }}
        primaryAction={{
          label: tt("ui.common.remove"),
          tone: "danger",
          onPress: handleRemoveContact,
        }}
      />

      <Dialog
        visible={emergencyDialogOpen}
        title={tt("ui.safety.emergencyTitle")}
        description={tt("settings.emergencyConfirm", "Call emergency services at 112 now?")}
        onClose={() => setEmergencyDialogOpen(false)}
        secondaryAction={{
          label: tt("ui.common.cancel"),
          onPress: () => setEmergencyDialogOpen(false),
        }}
        primaryAction={{
          label: tt("settings.callEmergency", "Call 112"),
          tone: "danger",
          onPress: handleEmergencyCall,
        }}
      />

      {toast ? (
        <View pointerEvents="none" style={styles.toastWrap}>
          <Toast message={toast} tone="danger" />
        </View>
      ) : null}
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
      paddingTop: tokens.spacing.md,
      paddingBottom: tokens.spacing.xxl,
      gap: tokens.spacing.md,
    },
    skeletonWrap: {
      gap: tokens.spacing.sm,
    },
    section: {
      gap: tokens.spacing.xs,
    },
    sheetForm: {
      gap: tokens.spacing.md,
      paddingBottom: tokens.spacing.md,
    },
    toastWrap: {
      position: "absolute",
      left: tokens.spacing.screen,
      right: tokens.spacing.screen,
      bottom: tokens.spacing.lg,
    },
  });
