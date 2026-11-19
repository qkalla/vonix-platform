import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import {
  Animated,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { Theme } from "@/constants/Theme";
import { ModalAtmosphere } from "@/components/ModalAtmosphere";
import { useLanguage } from "@/services/language";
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
        <Ionicons name="reorder-three-outline" size={22} color={Theme.colors.muted} />
      </View>
      <TouchableOpacity
        accessibilityLabel={t("booking.removeStop")}
        accessibilityRole="button"
        disabled={disabled}
        onPress={onRemove}
        style={styles.removeButton}
      >
        <Ionicons name="close" size={19} color="#DC2626" />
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
              <Ionicons name="close" size={20} color={Theme.colors.text} />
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
            <Ionicons name="add" size={21} color="#111827" />
            <Text style={styles.addButtonText}>{t("booking.addStop")}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: { flex: 1, justifyContent: "flex-end" },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "transparent",
  },
  sheet: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 20,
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
  },
  handle: {
    width: 38,
    height: 4,
    alignSelf: "center",
    marginBottom: 15,
    borderRadius: 3,
    backgroundColor: "#CBD5E1",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  title: { color: Theme.colors.text, fontSize: 19, fontWeight: "800" },
  closeButton: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 19,
    backgroundColor: Theme.colors.soft,
  },
  list: { gap: 9, paddingBottom: 10 },
  row: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    borderRadius: 15,
    backgroundColor: Theme.colors.white,
  },
  indexBadge: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: "#DBEAFE",
  },
  indexText: { color: Theme.colors.blue, fontSize: 12, fontWeight: "900" },
  stopCopy: { flex: 1, justifyContent: "center", gap: 2 },
  stopTitle: { color: Theme.colors.text, fontSize: 11, fontWeight: "800" },
  stopAddress: { color: Theme.colors.muted, fontSize: 11 },
  dragHandle: {
    width: 36,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  removeButton: {
    width: 34,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    backgroundColor: Theme.colors.dangerSoft,
  },
  emptyText: {
    paddingVertical: 26,
    color: Theme.colors.muted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  addButton: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    marginTop: 12,
    borderRadius: 16,
    backgroundColor: "#FACC15",
  },
  addButtonText: { color: "#111827", fontSize: 14, fontWeight: "900" },
  disabled: { opacity: 0.5 },
});
