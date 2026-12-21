import React, { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import BottomSheet, {
  BottomSheetScrollView,
  type BottomSheetFooterProps,
} from "@gorhom/bottom-sheet";
import { type DesignTokens } from "@/constants/tokens";
import { useTokens } from "@/components/ui/useTokens";

type BookingSheetProps = {
  visible: boolean;
  snapPoints: Array<string | number>;
  index: number;
  onIndexChange?: (index: number) => void;
  content: React.ReactNode;
  footer: React.ReactNode;
  handleColor?: string;
  onClose?: () => void;
};

type BottomSheetHandle = React.ComponentRef<typeof BottomSheet>;

export function BookingSheet({
  visible,
  snapPoints,
  index,
  onIndexChange,
  content,
  footer,
  handleColor,
  onClose,
}: BookingSheetProps) {
  const tokens = useTokens();
  const insets = useSafeAreaInsets();
  const sheetRef = useRef<BottomSheetHandle | null>(null);
  const [containerHeight, setContainerHeight] = useState(0);

  const styles = useMemoStyles(tokens);

  const handleSnapChange = useCallback(
    (newIndex: number) => {
      onIndexChange?.(newIndex);
    },
    [onIndexChange],
  );
  useEffect(() => {
    if (visible && containerHeight > 0 && sheetRef.current) {
      void sheetRef.current.snapToIndex(index);
    }
  }, [visible, index, containerHeight, sheetRef]);

  return (
    <View style={[styles.container, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      <BottomSheet
        ref={sheetRef}
        index={visible ? index : -1}
        snapPoints={snapPoints}
        enableContentPanningGesture
        enableHandlePanningGesture
        enablePanDownToClose
        enableDynamicSizing
        onChange={handleSnapChange}
        footerComponent={(_props: BottomSheetFooterProps) => (
          <View style={styles.footerContainer}>{footer}</View>
        )}
      >
        <View style={styles.handleWrap}>
          <View
            style={[
              styles.handleIndicator,
              { backgroundColor: handleColor ?? tokens.colors.muted },
            ]}
          />
        </View>
        <BottomSheetScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {content}
        </BottomSheetScrollView>
      </BottomSheet>
    </View>
  );
}

function useMemoStyles(tokens: ReturnType<typeof useTokens>) {
  return StyleSheet.create({
    container: {
      flex: 1,
    },
    handleWrap: {
      paddingVertical: tokens.spacing.xxs,
    },
    handleIndicator: {
      width: 36,
      height: 4,
      borderRadius: 2,
      backgroundColor: tokens.colors.muted,
      alignSelf: "center",
    },
    content: {
      flex: 1,
    },
    footerContainer: {
      backgroundColor: tokens.colors.surface,
    },
  });
}
