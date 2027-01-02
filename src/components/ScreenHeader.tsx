import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import type { ComponentProps } from 'react';
import { Button, Text, XStack } from 'tamagui';

import { HEADER_PADDING_VERTICAL } from '@/components/headerLayout';

/** Faixa do cabeçalho fixo: toda tela com cabeçalho usa esta, para o espaçamento ser um só. */
export function HeaderBar(props: ComponentProps<typeof XStack>) {
  return (
    <XStack
      alignItems="center"
      gap="$3"
      paddingHorizontal={20}
      paddingVertical={HEADER_PADDING_VERTICAL}
      {...props}
    />
  );
}

/** Voltar circular + título em Lora; `aside` é um texto curto à direita ("1 de 3"). */
export function ScreenHeader({ title, aside }: { title: string; aside?: string }) {
  const router = useRouter();
  return (
    <HeaderBar>
      <Button
        onPress={() => router.back()}
        circular
        size="$3"
        backgroundColor="$surface"
        borderColor="$border"
        borderWidth={1}
        accessibilityLabel="Voltar"
        icon={<ChevronLeft size={18} />}
      />
      <Text flex={1} fontFamily="$heading" fontSize={18} fontWeight="600" color="$text">
        {title}
      </Text>
      {aside && (
        <Text fontSize={13} color="$textSecondary">
          {aside}
        </Text>
      )}
    </HeaderBar>
  );
}
