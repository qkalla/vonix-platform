import { Ionicons } from "@expo/vector-icons";
import React, { useCallback } from "react";
import { ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { Chip, TextField } from "@/components/ui/inputs";
import { Section } from "@/components/ui/kit";
import { Divider, AppText } from "@/components/ui/primitives";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { MOPED_PACKAGE_OPTIONS, MopedPackageType } from "@/services/deliveryPricing";

type ParcelSectionProps = {
  packageType: MopedPackageType | null;
  onPackageTypeChange: (type: MopedPackageType) => void;
  recipientName: string;
  onRecipientNameChange: (text: string) => void;
  recipientPhone: string;
  onRecipientPhoneChange: (text: string) => void;
  note: string;
  onNoteChange: (text: string) => void;
  doorToDoor: boolean;
  onDoorToDoorChange: (value: boolean) => void;
  thermalBag: boolean;
  onThermalBagChange: (value: boolean) => void;
  restrictedGoodsConfirmed: boolean;
  onRestrictedGoodsChange: (value: boolean) => void;
  labels: {
    whatAreYouSending: string;
    optionalHint: string;
    noteForCourier: string;
    documents: string;
    electronics: string;
    gifts: string;
    fragile: string;
  };
};

export function ParcelSection({
  packageType,
  onPackageTypeChange,
  recipientName,
  onRecipientNameChange,
  recipientPhone,
  onRecipientPhoneChange,
  note,
  onNoteChange,
  doorToDoor,
  onDoorToDoorChange,
  thermalBag,
  onThermalBagChange,
  restrictedGoodsConfirmed,
  onRestrictedGoodsChange,
  labels,
}: ParcelSectionProps) {
  const tokens = useTokens();
  const { t } = useLanguage();
  const styles = useMemoStyles(tokens);

  const handlePackageSelect = useCallback(
    (type: MopedPackageType) => {
      onPackageTypeChange(type);
    },
    [onPackageTypeChange],
  );

  const handleDoorToDoorToggle = useCallback(() => {
    onDoorToDoorChange(!doorToDoor);
  }, [doorToDoor, onDoorToDoorChange]);

  const handleThermalBagToggle = useCallback(() => {
    onThermalBagChange(!thermalBag);
  }, [thermalBag, onThermalBagChange]);

  const handleRestrictedGoodsToggle = useCallback(() => {
    onRestrictedGoodsChange(!restrictedGoodsConfirmed);
  }, [restrictedGoodsConfirmed, onRestrictedGoodsChange]);

  return (
    <View style={styles.container}>
      <Section title={t("delivery.packageSize")}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.packageRow}
        >
          {MOPED_PACKAGE_OPTIONS.map((option) => {
            const selected = packageType === option.id;
            return (
              <TapScale
                key={option.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => handlePackageSelect(option.id)}
                disabled={false}
                style={[styles.packageChip, selected && styles.packageChipSelected]}
                hitSlop={8}
              >
                <Ionicons
                  name={option.icon}
                  size={22}
                  color={selected ? tokens.colors.primary : tokens.colors.textMuted}
                />
                <AppText
                  variant="label"
                  weight="semibold"
                  numberOfLines={2}
                  style={[
                    styles.packageTitle,
                    { color: selected ? tokens.colors.text : tokens.colors.textMuted },
                  ]}
                >
                  {t(option.titleKey)}
                </AppText>
                <AppText
                  variant="captionSmall"
                  numberOfLines={2}
                  style={[
                    styles.packageDetail,
                    { color: tokens.colors.textMuted },
                  ]}
                >
                  {t(option.detailKey)}
                </AppText>
              </TapScale>
            );
          })}
        </ScrollView>
      </Section>

      <Divider style={styles.divider} />

      <Section title={labels.whatAreYouSending}>
        <View style={styles.chipRow}>
          <Chip label={labels.documents} selected={false} onPress={() => undefined} />
          <Chip label={labels.electronics} selected={false} onPress={() => undefined} />
          <Chip label={labels.gifts} selected={false} onPress={() => undefined} />
          <Chip label={labels.fragile} selected={false} onPress={() => undefined} />
        </View>
        <AppText variant="caption" tone="muted" style={styles.optionalHint}>
          {labels.optionalHint}
        </AppText>
      </Section>

      <Divider style={styles.divider} />

      <Section title={t("delivery.recipient")}>
        <TextField
          label={t("delivery.recipientName")}
          value={recipientName}
          onChangeText={onRecipientNameChange}
          placeholder={t("delivery.recipientNamePlaceholder")}
          leftIcon="person-outline"
        />
        <TextField
          label={t("delivery.recipientPhone")}
          value={recipientPhone}
          onChangeText={onRecipientPhoneChange}
          placeholder="+374 XX XXX XXX"
          leftIcon="call-outline"
          keyboardType="phone-pad"
        />
      </Section>

      <Divider style={styles.divider} />

      <Section title={labels.noteForCourier}>
        <TextField
          label={t("delivery.noteLabel")}
          value={note}
          onChangeText={onNoteChange}
          placeholder={t("delivery.notePlaceholder")}
          leftIcon="chatbubble-outline"
          numberOfLines={3}
        />
      </Section>

      <Divider style={styles.divider} />

      <Section title={t("delivery.optionsTitle")}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("delivery.doorToDoorOption")}
          onPress={handleDoorToDoorToggle}
          style={styles.optionsRow}
          hitSlop={8}
        >
          <AppText variant="bodyCompact">{t("delivery.doorToDoorOption")}</AppText>
          <View style={styles.switchTrack}>
            <View style={[styles.switchThumb, doorToDoor && styles.switchThumbOn]} />
          </View>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("delivery.thermalBagOption")}
          onPress={handleThermalBagToggle}
          style={styles.optionsRow}
          hitSlop={8}
        >
          <AppText variant="bodyCompact">{t("delivery.thermalBagOption")}</AppText>
          <View style={styles.switchTrack}>
            <View style={[styles.switchThumb, thermalBag && styles.switchThumbOn]} />
          </View>
        </TouchableOpacity>
      </Section>

      <Divider style={styles.divider} />

      <Section>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("booking.prohibitedGoodsTitle")}
          onPress={handleRestrictedGoodsToggle}
          style={styles.optionsRow}
          hitSlop={8}
        >
          <AppText variant="bodyCompact" numberOfLines={2}>
            {t("booking.prohibitedGoodsTitle")}
          </AppText>
          <View style={styles.switchTrack}>
            <View style={[styles.switchThumb, restrictedGoodsConfirmed && styles.switchThumbOn]} />
          </View>
        </TouchableOpacity>
        <AppText variant="caption" tone="muted" style={styles.prohibitedHint}>
          {t("booking.prohibitedGoodsDescription")}
        </AppText>
      </Section>
    </View>
  );
}

function useMemoStyles(tokens: ReturnType<typeof useTokens>) {
  return StyleSheet.create({
    container: {
      flex: 1,
    },
    divider: {
      opacity: 0.5,
    },
    packageRow: {
      flexDirection: "row",
      gap: tokens.spacing.sm,
      paddingHorizontal: tokens.spacing.md,
    },
    packageChip: {
      width: 120,
      padding: tokens.spacing.md,
      borderRadius: tokens.radii.card,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
      alignItems: "center",
      gap: tokens.spacing.xs,
    },
    packageChipSelected: {
      borderColor: tokens.colors.primary,
      backgroundColor: tokens.colors.primarySoft,
    },
    packageTitle: {
      color: tokens.colors.text,
      textAlign: "center",
    },
    packageDetail: {
      color: tokens.colors.textMuted,
      textAlign: "center",
      fontSize: 12,
    },
    chipRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: tokens.spacing.xs,
      paddingHorizontal: tokens.spacing.md,
      paddingBottom: tokens.spacing.sm,
    },
    optionalHint: {
      paddingHorizontal: tokens.spacing.md,
      paddingBottom: tokens.spacing.xs,
      color: tokens.colors.textSubtle,
    },
    optionsRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingHorizontal: tokens.spacing.md,
      paddingVertical: tokens.spacing.sm,
    },
    switchTrack: {
      width: 40,
      height: 22,
      borderRadius: 11,
      backgroundColor: tokens.colors.surfaceMuted,
      borderWidth: 1,
      borderColor: tokens.colors.border,
    },
    switchThumb: {
      width: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: tokens.colors.white,
      position: "absolute",
      top: 1,
      left: 1,
    },
    switchThumbOn: {
      backgroundColor: tokens.colors.primary,
      left: 21,
    },
    prohibitedHint: {
      paddingHorizontal: tokens.spacing.md,
      paddingBottom: tokens.spacing.xs,
      color: tokens.colors.textSubtle,
    },
  });
}
