import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import * as LucideIcons from 'lucide-react-native';
import { ChevronLeft } from 'lucide-react-native';
import type { ComponentType } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Button, ScrollView, Text, XStack, YStack } from 'tamagui';

import { AppInput } from '@/components/AppInput';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Screen } from '@/components/Screen';
import { HeaderBar } from '@/components/ScreenHeader';
import { HEADER_CONTENT_TOP } from '@/components/headerLayout';
import { CATEGORY_ICON_OPTIONS, getIconColors } from '@/domain/shared/categoryIcons';
import {
  type CategoryInput,
  categoryInputSchema,
  createCategory,
} from '@/repositories/categoriesRepository';

type IconProps = { size?: number; color?: string };
const icons = LucideIcons as unknown as Record<string, ComponentType<IconProps>>;

export default function CategoriaCriarScreen() {
  const router = useRouter();
  const {
    control,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CategoryInput>({
    resolver: zodResolver(categoryInputSchema),
    defaultValues: { nome: '', icone: CATEGORY_ICON_OPTIONS[0] },
  });

  const selectedIcon = watch('icone');

  const onSubmit = handleSubmit(async (data) => {
    await createCategory(data);
    router.back();
  });

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <HeaderBar>
        <Button
          onPress={() => router.back()}
          circular
          size="$3"
          backgroundColor="$surface"
          borderColor="$border"
          borderWidth={1}
          icon={<ChevronLeft size={18} />}
        />
        <Text fontFamily="$heading" fontSize={18} fontWeight="600" color="$text">
          Nova categoria
        </Text>
      </HeaderBar>

      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: HEADER_CONTENT_TOP, gap: 18 }}>
        <YStack gap="$2">
          <Text fontSize={13} color="$textSecondary">
            Nome
          </Text>
          <Controller
            control={control}
            name="nome"
            render={({ field, fieldState }) => (
              <AppInput
                value={field.value}
                onChangeText={field.onChange}
                placeholder="Ex.: Pets"
                error={Boolean(fieldState.error)}
              />
            )}
          />
          {errors.nome && (
            <Text fontSize={12} color="$error">
              Informe um nome
            </Text>
          )}
        </YStack>

        <YStack gap="$2">
          <Text fontSize={13} color="$textSecondary">
            Ícone
          </Text>
          <XStack flexWrap="wrap" gap="$2">
            {CATEGORY_ICON_OPTIONS.map((iconName) => {
              const Icon = icons[iconName];
              const selected = selectedIcon === iconName;
              const { bg, fg } = getIconColors(iconName);
              return (
                <Button
                  key={iconName}
                  onPress={() => setValue('icone', iconName)}
                  width={48}
                  height={48}
                  circular
                  backgroundColor={bg}
                  borderColor={selected ? '$primary' : 'transparent'}
                  borderWidth={2}
                  icon={<Icon size={20} color={fg} />}
                />
              );
            })}
          </XStack>
        </YStack>

        <PrimaryButton
          onPress={() => onSubmit()}
          disabled={isSubmitting}
          color="white"
          fontWeight="700"
          borderRadius={999}
        >
          Salvar categoria
        </PrimaryButton>
      </ScrollView>
    </Screen>
  );
}
