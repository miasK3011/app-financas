import type { CreditCard } from 'lucide-react-native';
import { memo } from 'react';
import { Text, XStack } from 'tamagui';

import { colors } from '@/theme/colors';

/**
 * Chip de filtro com retorno visual imediato no toque (`pressStyle`) —
 * independente do recálculo da lista, que é adiado (`useDeferredValue`).
 */
export const FilterChip = memo(function FilterChip({
  label,
  active,
  Icon,
  onPress,
}: {
  label: string;
  active: boolean;
  Icon?: typeof CreditCard;
  onPress: () => void;
}) {
  return (
    <XStack
      alignItems="center"
      gap="$2"
      paddingVertical={8}
      paddingHorizontal={14}
      borderRadius={999}
      borderWidth={1}
      borderColor={active ? '$primaryLight' : '$border'}
      backgroundColor={active ? '$primaryLight' : '$surface'}
      pressStyle={{ opacity: 0.6, scale: 0.96 }}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
    >
      {Icon && <Icon size={14} color={active ? colors.primaryDark : colors.textSecondary} />}
      <Text fontSize={12.5} fontWeight="600" color={active ? '$primaryDark' : '$textSecondary'}>
        {label}
      </Text>
    </XStack>
  );
});
