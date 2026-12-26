import * as LucideIcons from 'lucide-react-native';
import { Shapes } from 'lucide-react-native';
import type { ComponentType } from 'react';
import { Text, XStack } from 'tamagui';

import type { Category } from '@/repositories/categoriesRepository';
import { colors } from '@/theme/colors';

type IconProps = { size?: number; color?: string };
const icons = LucideIcons as unknown as Record<string, ComponentType<IconProps>>;

function Chip({
  label,
  Icon,
  active,
  onPress,
}: {
  label: string;
  Icon?: ComponentType<IconProps>;
  active: boolean;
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
}

/**
 * Seletor inline de Categoria (chips) — usado na Categoria padrão de um
 * Estabelecimento. "Nenhuma" = `null` (Compras não herdam nada).
 */
export function CategoryChips({
  categories,
  value,
  onChange,
}: {
  categories: Category[];
  value: string | null;
  onChange: (categoriaId: string | null) => void;
}) {
  return (
    <XStack flexWrap="wrap" gap="$2">
      <Chip label="Nenhuma" active={value === null} onPress={() => onChange(null)} />
      {categories.map((category) => (
        <Chip
          key={category.id}
          label={category.nome}
          Icon={icons[category.icone] ?? Shapes}
          active={value === category.id}
          onPress={() => onChange(category.id)}
        />
      ))}
    </XStack>
  );
}
