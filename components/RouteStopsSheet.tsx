import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import { Animated, Modal, PanResponder, Pressable, ScrollView, StyleSheet, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { ModalAtmosphere } from "@/components/ModalAtmosphere";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import type { VonixPlace } from "@/type";

type Props = {
  visible: boolean;
  stops: (VonixPlace | null)[];
  disabled?: boolean;
  onClose: () => void;
  onEdit: (index: number) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onReorder: (from: number, to: number) => void;
};

function StopRow({
  index,
  stop,
  disabled,
  onEdit,
  onRemove,
  onReorder,
}: {
  index: number;
  stop: VonixPlace | null;
  disabled: boolean;
  onEdit: () => void;
  onRemove: () => void;
  onReorder: (to: number) => void;
}) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const translateY = useState(() => new Animated.Value(0))[0];
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gesture) =>
          !disabled &&
          Math.abs(gesture.dy) > 5 &&
          Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderMove: (_, gesture) => translateY.setValue(gesture.dy),
        onPanResponderRelease: (_, gesture) => {
          const offset = Math.round(gesture.dy / 64);
          if (offset !== 0) onReorder(index + offset);
          Animated.spring(translateY, {
            toValue: 0,
            useNativeDriver: true,
            damping: 18,
            stiffness: 240,
          }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(translateY, {
            toValue: 0,
            useNativeDriver: true,
          }).start();
        },
      }),
    [disabled, index, onReorder, translateY],
  );

  return (
    <Animated.View
      style={[
        styles.row,
        { transform: [{ translateY }] },
        disabled && styles.disabled,
      ]}
    >
      <View style={styles.indexBadge}>
        <Text style={styles.indexText}>{index + 1}</Text>
      </View>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`${t("booking.stop")} ${index + 1}`}
        disabled={disabled}
        onPress={onEdit}
        style={styles.stopCopy}
      >
        <Text style={styles.stopTitle}>
          {t("booking.stop")} {index + 1}
        </Text>
        <Text numberOfLines={1} style={styles.stopAddress}>
          {stop?.description ?? t("booking.chooseStop")}
        </Text>
      </TouchableOpacity>
      <View
        accessibilityLabel={t("booking.dragStop")}
        accessibilityRole="adjustable"
        {...responder.panHandlers}
        style={styles.dragHandle}
      >
        <Ionicons name="reorder-three-outline" size={22} color={tokens.colors.muted} />
      </View>
      <TouchableOpacity
        accessibilityLabel={t("booking.removeStop")}
        accessibilityRole="button"
        disabled={disabled}
        onPress={onRemove}
        style={styles.removeButton}
      >
        <Ionicons name="close" size={19} color={tokens.colors.danger} />
      </TouchableOpacity>
    </Animated.View>
  );
}

export function RouteStopsSheet({
  visible,
  stops,
  disabled = false,
  onClose,
  onEdit,
  onAdd,
  onRemove,
  onReorder,
}: Props) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const { height } = useWindowDimensions();

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      transparent
      visible={visible}
    >
      <View style={styles.modalRoot}>
        <ModalAtmosphere />
        <Pressable
          accessibilityLabel={t("nav.close")}
          onPress={onClose}
          style={styles.scrim}
        />
        <View style={[styles.sheet, { maxHeight: Math.round(height * 0.72) }]}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.title}>{t("booking.stopsTitle")}</Text>
            <TouchableOpacity
              accessibilityLabel={t("nav.close")}
              accessibilityRole="button"
              onPress={onClose}
              style={styles.closeButton}
            >
              <Ionicons name="close" size={20} color={tokens.colors.text} />
            </TouchableOpacity>
          </View>
          <ScrollView
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {stops.map((stop, index) => (
              <StopRow
                key={`route-stop-${index}`}
                index={index}
                stop={stop}
                disabled={disabled}
                onEdit={() => onEdit(index)}
                onRemove={() => onRemove(index)}
                onReorder={(to) => onReorder(index, to)}
              />
            ))}
            {stops.length === 0 ? (
              <Text style={styles.emptyText}>{t("booking.stopsEmpty")}</Text>
            ) : null}
          </ScrollView>
          <TouchableOpacity
            accessibilityRole="button"
            disabled={disabled || stops.length >= 6}
            onPress={onAdd}
            style={[
              styles.addButton,
              (disabled || stops.length >= 6) && styles.disabled,
            ]}
          >
            <Ionicons name="add" size={21} color={tokens.colors.text} />
            <Text style={styles.addButtonText}>{t("booking.addStop")}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  modalRoot: { flex: 1, justifyContent: "flex-end" },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "transparent",
  },
  sheet: {
    paddingHorizontal: tokens.spacing.screen,
    paddingTop: tokens.spacing.md,
    paddingBottom: tokens.spacing.lg,
    borderTopLeftRadius: tokens.radii.sheet,
    borderTopRightRadius: tokens.radii.sheet,
    backgroundColor: tokens.colors.white,
    borderTopWidth: 1,
    borderColor: tokens.colors.border,
    ...tokens.shadows.floating,
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.14,
    shadowRadius: 20,
    elevation: 18,
  },
  handle: {
    width: 38,
    height: 4,
    alignSelf: "center",
    marginBottom: tokens.spacing.md,
    borderRadius: 3,
    backgroundColor: tokens.colors.border,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: tokens.spacing.md,
  },
  title: {
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle.fontSize,
    fontWeight: "700",
  },
  closeButton: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.soft,
  },
  list: { gap: tokens.spacing.sm, paddingBottom: tokens.spacing.sm },
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.sm,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.white,
  },
  indexBadge: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.blueSoft,
  },
  indexText: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  stopCopy: { flex: 1, justifyContent: "center", gap: tokens.spacing.xs },
  stopTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  stopAddress: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
  },
  dragHandle: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
  },
  removeButton: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.dangerSoft,
  },
  emptyText: {
    paddingVertical: tokens.spacing.xl,
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    textAlign: "center",
  },
  addButton: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.xs,
    marginTop: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  addButtonText: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  disabled: { opacity: 0.5 },
});
