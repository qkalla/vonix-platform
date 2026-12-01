import React from 'react';
import { View, StyleSheet } from 'react-native';
import { AppText } from '@/components/ui/primitives';
import { useTokens } from '@/components/ui/useTokens';

export function PlateBadge({ plateNumber }: { plateNumber: string }) {
  const tokens = useTokens();
  return (
    <View style={[styles.plateBadge, { borderColor: tokens.colors.primary }]}>
      <AppText variant="captionSmall" weight="bold" style={{ color: tokens.colors.text }}>
        {plateNumber}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  plateBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
  },
});
