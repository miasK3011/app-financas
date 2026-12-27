import { Check } from 'lucide-react-native';
import { Text, YStack } from 'tamagui';

import { colors } from '@/theme/colors';

export function EmptyState({ title, message }: { title: string; message?: string }) {
  return (
    <YStack flex={1} alignItems="center" justifyContent="center" gap="$2" padding={32}>
      <Check size={30} color={colors.primary} />
      <Text fontFamily="$heading" fontSize={20} fontWeight="600" color="$text" textAlign="center">
        {title}
      </Text>
      {message && (
        <Text fontSize={13} color="$textSecondary" textAlign="center" lineHeight={19}>
          {message}
        </Text>
      )}
    </YStack>
  );
}
