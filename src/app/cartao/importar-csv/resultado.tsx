import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, Text, XStack, YStack } from 'tamagui';

import { PrimaryButton } from '@/components/PrimaryButton';
import { Screen } from '@/components/Screen';
import { SecondaryButton } from '@/components/SecondaryButton';
import { plural } from '@/domain/shared/dateLabel';
import type { ImportCsvResult, UnregisteredStore } from '@/repositories/csvImportRepository';
import { matchEstablishmentForDescription } from '@/repositories/establishmentsRepository';

/** "AURORA CAFES" → "Aurora Cafes": ponto de partida para o nome da loja. */
function displayName(raw: string): string {
  if (raw !== raw.toUpperCase()) return raw;
  return raw.toLowerCase().replace(/(^|\s)\p{L}/gu, (letter) => letter.toUpperCase());
}

/** T078/FR-026 e feature 004: o que aconteceu com cada linha do arquivo. */
export default function ImportarCsvResultadoScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ resultado: string; arquivo: string; cartao: string }>();
  const result = useMemo(() => JSON.parse(params.resultado) as ImportCsvResult, [params.resultado]);
  const [stores, setStores] = useState<UnregisteredStore[]>(result.lojasSemCadastro);

  // Ao voltar do cadastro, a loja que passou a ser reconhecida sai da lista.
  useFocusEffect(
    useCallback(() => {
      Promise.all(
        result.lojasSemCadastro.map(async (store) =>
          (await matchEstablishmentForDescription(store.nome)) ? [] : [store],
        ),
      ).then((remaining) => setStores(remaining.flat()));
    }, [result]),
  );

  const counts = [
    { label: 'Novas', value: result.criadas },
    { label: 'Já estavam no app', value: result.reconhecidas },
    { label: 'Em dúvida', value: result.emDuvida, highlight: result.emDuvida > 0 },
    { label: 'Ignoradas', value: result.ignoradas },
  ];

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={{ padding: 20, flexGrow: 1 }}>
        <Text fontFamily="$heading" fontSize={20} fontWeight="600" color="$text">
          {result.loteId ? 'Importação concluída' : 'Nada novo neste arquivo'}
        </Text>
        <Text fontSize={13} color="$textSecondary">
          {params.arquivo} · {params.cartao}
        </Text>

        <YStack
          backgroundColor="$surface"
          borderColor="$border"
          borderWidth={1}
          borderRadius="$lg"
          paddingVertical={8}
          paddingHorizontal={20}
          marginTop={16}
        >
          {counts.map(({ label, value, highlight }) => (
            <XStack key={label} justifyContent="space-between" paddingVertical={10}>
              <Text
                fontSize={14.5}
                fontWeight={highlight ? '700' : '400'}
                color={highlight ? '$infoDark' : '$text'}
              >
                {label}
              </Text>
              <Text fontSize={16} fontWeight="700" color={highlight ? '$infoDark' : '$text'}>
                {value}
              </Text>
            </XStack>
          ))}
        </YStack>

        {stores.length > 0 && (
          <YStack marginTop={24}>
            <Text fontSize={15} fontWeight="600" color="$text">
              Lojas sem cadastro
            </Text>
            {stores.map((store, index) => (
              <XStack
                key={store.nome}
                alignItems="center"
                gap="$3"
                paddingVertical={14}
                borderTopWidth={index === 0 ? 0 : 1}
                borderColor="$border"
              >
                <YStack flex={1}>
                  <Text fontSize={14.5} fontWeight="600" color="$text">
                    {displayName(store.nome)}
                  </Text>
                  <Text fontSize={12.5} color="$textTertiary">
                    {plural(store.compras, 'compra', 'compras')} nesta fatura
                  </Text>
                </YStack>
                <SecondaryButton
                  size="$3"
                  fontSize={13}
                  onPress={() =>
                    router.push({
                      pathname: '/conciliacao/novo-estabelecimento',
                      params: { nome: displayName(store.nome), padrao: store.nome },
                    })
                  }
                >
                  Cadastrar
                </SecondaryButton>
              </XStack>
            ))}
          </YStack>
        )}

        {result.skipped.length > 0 && (
          <YStack marginTop={24}>
            <Text fontSize={15} fontWeight="600" color="$text">
              Linhas ignoradas
            </Text>
            {result.skipped.map((row, index) => (
              <YStack
                key={index}
                paddingVertical={14}
                borderTopWidth={index === 0 ? 0 : 1}
                borderColor="$border"
              >
                <Text fontSize={14} color="$text" numberOfLines={1}>
                  {row.rawLine}
                </Text>
                <Text fontSize={12.5} color="$textTertiary">
                  {row.reason}
                </Text>
              </YStack>
            ))}
          </YStack>
        )}

        <YStack gap={10} marginTop="auto" paddingTop={24}>
          {result.emDuvida > 0 ? (
            <>
              <PrimaryButton
                onPress={() => router.replace('/conciliacao/revisar')}
                color="white"
                fontWeight="700"
                borderRadius={999}
              >
                Revisar {plural(result.emDuvida, 'lançamento', 'lançamentos')}
              </PrimaryButton>
              <SecondaryButton tone="plain" onPress={() => router.back()}>
                Revisar depois
              </SecondaryButton>
            </>
          ) : (
            <PrimaryButton
              onPress={() => router.back()}
              color="white"
              fontWeight="700"
              borderRadius={999}
            >
              Concluir
            </PrimaryButton>
          )}
        </YStack>
      </ScrollView>
    </Screen>
  );
}
