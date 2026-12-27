import { useRouter } from 'expo-router';
import { ArrowDownAZ, Banknote, ChevronRight, Flame, Plus, Star } from 'lucide-react-native';
import { useDeferredValue, useMemo, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { Card, ScrollView, Text, XStack, YStack } from 'tamagui';

import { CardAvatar } from '@/components/CardAvatar';
import { FilterChip } from '@/components/FilterChip';
import { Money } from '@/components/Money';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Screen } from '@/components/Screen';
import { FAB_SCROLL_PADDING } from '@/components/fabLayout';
import { useBestCard } from '@/hooks/useBestCard';
import { CARD_SORT_OPTIONS, type CardSort, sortCards } from '@/domain/cards/sortCards';
import { useCardUsage, useCards } from '@/hooks/useCards';
import { useOpenInvoicesByCard, useOpenInvoicesTotal } from '@/hooks/useInvoice';

const SORT_ICONS: Record<CardSort, typeof ArrowDownAZ> = {
  NOME: ArrowDownAZ,
  MAIOR_FATURA: Banknote,
  MAIS_USADO: Flame,
};

export default function CartoesScreen() {
  const router = useRouter();
  const { cards, loading: cardsLoading } = useCards(true);
  const { total, loading: totalLoading } = useOpenInvoicesTotal();
  const { totalsByCard } = useOpenInvoicesByCard();
  const { suggestion: bestCard } = useBestCard();
  // FR-059: o melhor cartão do dia ganha um selo de estrela no logotipo
  // (só faz sentido comparar com mais de um cartão ativo).
  const activeCount = cards.filter((card) => !card.arquivadoEm).length;
  const bestCardId = activeCount > 1 ? bestCard?.cardId : undefined;

  const usage = useCardUsage();
  const [sort, setSort] = useState<CardSort>('NOME');
  // Chip reage na hora; a reordenação da lista vem logo depois.
  const deferredSort = useDeferredValue(sort);
  const sortedCards = useMemo(
    () => sortCards(cards, deferredSort, totalsByCard, usage),
    [cards, deferredSort, totalsByCard, usage],
  );

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: FAB_SCROLL_PADDING, gap: 22 }}
      >
        <Text
          fontFamily="$heading"
          fontSize={27}
          fontWeight="600"
          letterSpacing={-0.3}
          color="$text"
        >
          Cartões
        </Text>

        <Card
          backgroundColor="$surface"
          borderColor="$border"
          borderWidth={1}
          borderRadius="$lg"
          padding={22}
        >
          <Text fontSize={13} color="$textSecondary">
            Total das faturas abertas
          </Text>
          {totalLoading ? (
            <ActivityIndicator style={{ marginTop: 8 }} />
          ) : (
            <Money cents={total} fontSize={32} fontWeight="600" color="$text" marginTop="$2" />
          )}
        </Card>

        <YStack gap="$1">
          <Text fontSize={15} fontWeight="600" color="$text">
            Meus cartões
          </Text>

          {cards.length > 1 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              marginHorizontal={-20}
              marginTop="$2"
              contentContainerStyle={{ paddingHorizontal: 20 }}
            >
              <XStack gap="$2">
                {CARD_SORT_OPTIONS.map((option) => (
                  <FilterChip
                    key={option.value}
                    label={option.label}
                    Icon={SORT_ICONS[option.value]}
                    active={sort === option.value}
                    onPress={() => setSort(option.value)}
                  />
                ))}
              </XStack>
            </ScrollView>
          )}

          {cardsLoading ? (
            <ActivityIndicator style={{ marginTop: 12 }} />
          ) : cards.length === 0 ? (
            <Text fontSize={13} color="$textSecondary" marginTop="$3">
              Nenhum cartão cadastrado ainda.
            </Text>
          ) : (
            <YStack marginTop="$3">
              {sortedCards.map((card, index) => (
                <XStack
                  key={card.id}
                  paddingVertical={14}
                  borderTopWidth={index === 0 ? 0 : 1}
                  borderColor="$border"
                  justifyContent="space-between"
                  alignItems="center"
                  onPress={() => router.push(`/cartao/${card.id}`)}
                  opacity={card.arquivadoEm ? 0.5 : 1}
                  gap="$3"
                >
                  <XStack position="relative">
                    <CardAvatar card={card} size={42} shape="square" />
                    {card.id === bestCardId && (
                      <XStack
                        position="absolute"
                        right={-5}
                        bottom={-5}
                        width={20}
                        height={20}
                        borderRadius={10}
                        backgroundColor="$primary"
                        borderWidth={2}
                        borderColor="$bg"
                        alignItems="center"
                        justifyContent="center"
                        accessible
                        accessibilityLabel="Melhor cartão para comprar hoje"
                      >
                        <Star size={10} color="white" fill="white" />
                      </XStack>
                    )}
                  </XStack>
                  <YStack flex={1}>
                    <Text fontSize={15} fontWeight="600" color="$text">
                      {card.nome}
                    </Text>
                    <Text fontSize={12} color="$textTertiary">
                      Fecha dia {card.diaFechamento} · Vence dia {card.diaVencimento}
                      {card.arquivadoEm ? ' · Arquivado' : ''}
                    </Text>
                  </YStack>
                  {totalsByCard[card.id] !== undefined && (
                    <Money
                      cents={totalsByCard[card.id]}
                      fontFamily="$heading"
                      fontSize={17}
                      fontWeight="600"
                      color="$text"
                    />
                  )}
                  <ChevronRight size={16} color="#6C6C6D" />
                </XStack>
              ))}
            </YStack>
          )}
        </YStack>
      </ScrollView>

      <PrimaryButton
        onPress={() => router.push('/cartoes/novo')}
        position="absolute"
        bottom={24}
        right={20}
        width={56}
        height={56}
        borderRadius={28}
        icon={<Plus color="white" size={24} />}
      />
    </Screen>
  );
}
