import { useLocalSearchParams, useRouter } from 'expo-router';
import * as LucideIcons from 'lucide-react-native';
import { Shapes } from 'lucide-react-native';
import type { ComponentType } from 'react';
import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { ScrollView, Text, XStack } from 'tamagui';

import { IconAvatar } from '@/components/IconAvatar';
import { Screen } from '@/components/Screen';
import { HeaderBar } from '@/components/ScreenHeader';
import { HEADER_CONTENT_TOP } from '@/components/headerLayout';
import { type Category, listCategories } from '@/repositories/categoriesRepository';

type IconProps = { size?: number; color?: string };
const icons = LucideIcons as unknown as Record<string, ComponentType<IconProps>>;

export default function NovaCompraCategoriaScreen() {
  const router = useRouter();
  // Reaproveitada por Editar Compra (`[compraId].tsx`) — `returnTo`
  // distingue pra qual tela `dismissTo`, já que os dois fluxos usam este
  // mesmo picker (issue #5: "era pra ser parecida com a de Nova Compra").
  const { returnTo, compraId } = useLocalSearchParams<{
    returnTo?: string;
    compraId?: string;
  }>();
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    listCategories().then((rows) => {
      setCategories(rows);
      setLoading(false);
    });
  }, []);

  const handleSelect = (category: Category) => {
    if (returnTo === 'editar-compra' && compraId) {
      router.dismissTo({
        pathname: '/compra/[compraId]',
        params: { compraId, categoriaId: category.id },
      });
      return;
    }
    router.dismissTo({
      pathname: '/nova-compra',
      params: {
        categoriaId: category.id,
        categoriaNome: category.nome,
        categoriaIcone: category.icone,
      },
    });
  };

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <HeaderBar>
        <Text fontFamily="$heading" fontSize={18} fontWeight="600" color="$text">
          Escolha uma categoria
        </Text>
      </HeaderBar>

      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: HEADER_CONTENT_TOP }}>
        {loading ? (
          <ActivityIndicator style={{ marginTop: 24 }} />
        ) : (
          categories.map((category, index) => {
            const Icon = icons[category.icone] ?? Shapes;
            return (
              <XStack
                key={category.id}
                paddingVertical={14}
                borderTopWidth={index === 0 ? 0 : 1}
                borderColor="$border"
                alignItems="center"
                gap="$3"
                onPress={() => handleSelect(category)}
              >
                <IconAvatar icon={Icon} iconName={category.icone} size={36} />
                <Text fontSize={15} fontWeight="600" color="$text">
                  {category.nome}
                </Text>
              </XStack>
            );
          })
        )}
      </ScrollView>
    </Screen>
  );
}
