import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef } from 'react';
import { ScrollView } from 'tamagui';

import { CardForm } from '@/components/CardForm';
import { Screen } from '@/components/Screen';
import { HEADER_CONTENT_TOP } from '@/components/headerLayout';
import { ScreenHeader } from '@/components/ScreenHeader';
import { createCard } from '@/repositories/cardsRepository';

/** Novo cartão no meio da associação: volta com ele já escolhido. */
export default function NovoCartaoDoBancoScreen() {
  const router = useRouter();
  const { conexaoId, contaId } = useLocalSearchParams<{ conexaoId: string; contaId: string }>();
  const createdId = useRef<string | null>(null);

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <ScreenHeader title="Novo cartão" />
      <ScrollView
        flex={1}
        contentContainerStyle={{ padding: 20, paddingTop: HEADER_CONTENT_TOP, gap: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        <CardForm
          submitLabel="Salvar cartão"
          onSubmit={async (data) => {
            createdId.current = (await createCard(data)).id;
            return createdId.current;
          }}
          onSaved={() =>
            router.dismissTo({
              pathname: '/open-finance/cartoes',
              params: { conexaoId, contaId, novoCartaoId: createdId.current ?? '' },
            })
          }
        />
      </ScrollView>
    </Screen>
  );
}
