import type { ReactNode } from 'react';
import { Modal } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { View, YStack } from 'tamagui';

/** Folha inferior para confirmar ou escolher; tocar fora cancela. */
export function BottomSheet({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View flex={1} justifyContent="flex-end" backgroundColor="rgba(20,20,22,0.42)">
        <View flex={1} onPress={onClose} accessibilityLabel="Cancelar" />
        <YStack
          backgroundColor="$surface"
          borderTopLeftRadius={24}
          borderTopRightRadius={24}
          padding={20}
          paddingTop={24}
          paddingBottom={20 + insets.bottom}
          maxHeight="85%"
        >
          {children}
        </YStack>
      </View>
    </Modal>
  );
}
