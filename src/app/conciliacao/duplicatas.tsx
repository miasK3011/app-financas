import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert } from 'react-native';
import { ScrollView, Text, View, XStack, YStack } from 'tamagui';

import { EmptyState } from '@/components/EmptyState';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Screen } from '@/components/Screen';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SecondaryButton } from '@/components/SecondaryButton';
import { dayLabel, plural } from '@/domain/shared/dateLabel';
import { formatBRL } from '@/domain/shared/money';
import {
  dismissDuplicate,
  type DuplicateOffer,
  type DuplicateSide,
  listExistingDuplicates,
  mergeDuplicates,
} from '@/repositories/externalEntriesRepository';

const ORIGIN_LABEL: Record<DuplicateSide['origem'], string> = {
  MANUAL: 'Cadastrada por você',
  CSV_IMPORT: 'Fatura importada',
  ASSINATURA: 'Assinatura',
  OPEN_FINANCE: 'Veio do banco',
};

function detailsOf(side: DuplicateSide): string {
  const { primeira, ultima, total } = side.parcelas;
  return [
    dayLabel(side.dataCompra),
    ORIGIN_LABEL[side.origem],
    total > 1 ? `Parcelas ${primeira} a ${ultima}` : null,
    side.categoriaNome ?? 'Sem categoria',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** O que só a Compra descartada tem. Reembolsos não entram: passam para a que fica. */
function lostWith(removed: DuplicateSide, kept: DuplicateSide): string[] {
  const lost: string[] = [];
  if (removed.parcelas.primeira < kept.parcelas.primeira) {
    lost.push(
      `parcelas ${removed.parcelas.primeira} a ${kept.parcelas.primeira - 1}, que saem das faturas`,
    );
  }
  if (removed.categoriaNome && removed.categoriaNome !== kept.categoriaNome) {
    lost.push(`categoria ${removed.categoriaNome}`);
  }
  if (removed.estabelecimentoNome && removed.estabelecimentoNome !== kept.estabelecimentoNome) {
    lost.push(`estabelecimento ${removed.estabelecimentoNome}`);
  }
  if (removed.comentario) lost.push('comentário');
  if (removed.temTags) lost.push('etiquetas');
  if (removed.dividida) lost.push('divisão com outra pessoa');
  return lost;
}

function PairSection({
  offer,
  index,
  busy,
  onMerge,
  onDismiss,
}: {
  offer: DuplicateOffer;
  index: number;
  busy: boolean;
  onMerge: (keep: DuplicateSide, remove: DuplicateSide) => void;
  onDismiss: () => void;
}) {
  const [picked, setPicked] = useState<0 | 1>(0);
  const { lados, cartaoNome } = offer;
  const installments = lados[0].parcelas.total > 1;

  return (
    <YStack paddingVertical={18} borderTopWidth={index === 0 ? 0 : 1} borderColor="$border">
      <Text fontSize={13} color="$textSecondary">
        {installments ? 'Parcelas de ' : ''}
        {formatBRL(lados[0].valor)} {cartaoNome ? `no ${cartaoNome}` : 'no Pix'}. Qual fica?
      </Text>
      {lados.map((side, sideIndex) => {
        const selected = picked === sideIndex;
        return (
          <XStack
            key={side.compraId}
            alignItems="center"
            gap="$3"
            paddingVertical={14}
            borderTopWidth={sideIndex === 0 ? 0 : 1}
            borderColor="$border"
            pressStyle={{ opacity: 0.6 }}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            onPress={() => setPicked(sideIndex as 0 | 1)}
          >
            <View
              width={22}
              height={22}
              borderRadius={11}
              borderWidth={2}
              borderColor={selected ? '$primary' : '$textTertiary'}
              alignItems="center"
              justifyContent="center"
            >
              {selected && (
                <View width={10} height={10} borderRadius={5} backgroundColor="$primary" />
              )}
            </View>
            <YStack flex={1} gap={2}>
              <Text fontSize={14.5} fontWeight="600" color="$text">
                {side.descricao}
              </Text>
              <Text fontSize={12.5} color="$textTertiary">
                {detailsOf(side)}
              </Text>
              {side.valor !== lados[0].valor && (
                <Text fontSize={12.5} fontWeight="600" color="$infoDark">
                  Valor diferente: {formatBRL(side.valor)}
                </Text>
              )}
            </YStack>
          </XStack>
        );
      })}
      <XStack gap={10} marginTop={8}>
        <SecondaryButton flex={1} onPress={onDismiss} disabled={busy}>
          São diferentes
        </SecondaryButton>
        <PrimaryButton
          flex={1}
          onPress={() => onMerge(lados[picked], lados[picked === 0 ? 1 : 0])}
          disabled={busy}
          color="white"
          fontWeight="700"
          borderRadius={999}
        >
          Unir
        </PrimaryButton>
      </XStack>
    </YStack>
  );
}

/** Feature 004 (FR-014): pares repetidos de antes da conciliação. O app só aponta; quem decide é o usuário. */
export default function DuplicatasScreen() {
  const [offers, setOffers] = useState<DuplicateOffer[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setOffers(await listExistingDuplicates());
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      Alert.alert('Não foi possível concluir', (error as Error).message);
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const confirmMerge = (keep: DuplicateSide, remove: DuplicateSide) => {
    const lost = lostWith(remove, keep);
    Alert.alert(
      `Manter só "${keep.descricao}"?`,
      [
        `"${remove.descricao}", de ${dayLabel(remove.dataCompra)}, será apagada. Isso não pode ser desfeito.`,
        lost.length > 0 ? `Você perde: ${lost.join('; ')}.` : null,
      ]
        .filter(Boolean)
        .join('\n\n'),
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Unir',
          style: 'destructive',
          onPress: () => run(() => mergeDuplicates(keep.compraId, remove.compraId)),
        },
      ],
    );
  };

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <ScreenHeader
        title="Possíveis duplicatas"
        aside={offers.length > 0 ? plural(offers.length, 'par', 'pares') : undefined}
      />
      {loading ? (
        <ActivityIndicator style={{ marginTop: 24 }} />
      ) : offers.length === 0 ? (
        <EmptyState title="Nenhuma duplicata encontrada" />
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 20 }}>
          {offers.map((offer, index) => (
            <PairSection
              key={offer.lados.map((side) => side.compraId).join('-')}
              offer={offer}
              index={index}
              busy={busy}
              onMerge={confirmMerge}
              onDismiss={() =>
                run(() => dismissDuplicate(offer.lados[0].compraId, offer.lados[1].compraId))
              }
            />
          ))}
        </ScrollView>
      )}
    </Screen>
  );
}
