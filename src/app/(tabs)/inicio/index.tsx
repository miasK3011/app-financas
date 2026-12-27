import { useFocusEffect, useRouter } from 'expo-router';
import { ChevronRight, CreditCard, Plus } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, useWindowDimensions } from 'react-native';
import { Button, ScrollView, Text, XStack, YStack } from 'tamagui';

import { CardAvatar } from '@/components/CardAvatar';
import { CardPlate, cardPlateColors } from '@/components/CardPlate';
import { Money } from '@/components/Money';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Screen } from '@/components/Screen';
import { TransactionAvatar } from '@/components/TransactionAvatar';
import { FAB_SCROLL_PADDING } from '@/components/fabLayout';
import { useBestCard } from '@/hooks/useBestCard';
import { useCards } from '@/hooks/useCards';
import { useNextInvoicePerCard } from '@/hooks/useInvoice';
import { useMonthBalance } from '@/hooks/useMonthBalance';
import { useRecentPurchases } from '@/hooks/useRecentPurchases';
import { logoFileExists } from '@/repositories/logoStore';
import {
  getMonthlySpendingHistory,
  type MonthlySpending,
} from '@/repositories/statisticsRepository';

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const MONTH_ABBR = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

const CHART_HEIGHT = 100;

const SCREEN_PADDING = 20;
const INVOICE_GAP = 12;

/**
 * Início · Main (Main.dc.html): saldo do mês, faturas do mês, sugestão
 * de melhor cartão, gráfico de consumo (T097) e transações recentes —
 * issue #5, divergência de composição de tela mais reportada.
 */
export default function InicioScreen() {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth() + 1;

  const { balance, expenses } = useMonthBalance(year, month);
  const { items: cardInvoices } = useNextInvoicePerCard();
  const { cards } = useCards();
  const { suggestion: bestCard } = useBestCard();
  const { purchases: recentPurchases, loading: loadingRecent } = useRecentPurchases(6);

  const [history, setHistory] = useState<MonthlySpending[]>([]);
  const [loadingChart, setLoadingChart] = useState(true);

  useFocusEffect(
    useCallback(() => {
      setLoadingChart(true);
      getMonthlySpendingHistory(6)
        .then(setHistory)
        .finally(() => setLoadingChart(false));
    }, []),
  );

  const contentWidth = windowWidth - SCREEN_PADDING * 2;
  const invoiceWidth =
    cardInvoices.length <= 2
      ? (contentWidth - INVOICE_GAP * (cardInvoices.length - 1)) / Math.max(1, cardInvoices.length)
      : Math.round((contentWidth - INVOICE_GAP) / 2.3);

  const monthsWithSpending = history.filter((entry) => entry.total > 0).length;
  const maxTotal = Math.max(1, ...history.map((entry) => entry.total));
  const bestCardInfo = cards.find((card) => card.id === bestCard?.cardId);
  const bestCardHasLogo = Boolean(
    bestCardInfo?.logoCachePath && logoFileExists(bestCardInfo.logoCachePath),
  );

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{
          padding: SCREEN_PADDING,
          paddingBottom: FAB_SCROLL_PADDING,
          gap: 22,
        }}
      >
        <YStack gap="$1">
          <Text
            fontSize={12}
            fontWeight="700"
            color="$textTertiary"
            textTransform="uppercase"
            letterSpacing={0.9}
          >
            Resumo do mês
          </Text>
          <Text
            fontFamily="$heading"
            fontSize={27}
            fontWeight="600"
            letterSpacing={-0.3}
            color="$text"
          >
            {MONTH_NAMES[month - 1]} {year}
          </Text>
        </YStack>

        <YStack
          backgroundColor="$surface"
          borderColor="$border"
          borderWidth={1}
          borderRadius="$lg"
          padding={22}
          gap="$1"
        >
          <Text fontSize={13} fontWeight="500" color="$textSecondary">
            Saldo do mês
          </Text>
          <Money
            cents={balance}
            fontFamily="$heading"
            fontSize={34}
            fontWeight="600"
            color="$primary"
          />
          <Text fontSize={13} color="$textSecondary" marginBottom="$2">
            Gastos <Money cents={expenses} fontSize={13} color="$textSecondary" />
          </Text>
          <XStack gap="$2" marginTop="$2">
            <Button
              onPress={() => router.push('/renda/nova-entrada')}
              size="$3"
              backgroundColor="$primaryLight"
              color="$primaryDark"
              fontWeight="600"
              fontSize={13}
              borderRadius={999}
              icon={<Plus size={16} color="#234F3E" />}
            >
              Adicionar Saldo
            </Button>
          </XStack>
        </YStack>

        {cardInvoices.length > 0 && (
          <YStack gap="$2">
            <Text fontSize={15} fontWeight="600" color="$text">
              Próximas faturas
            </Text>
            {/* Um card por cartão ativo, com a fatura mais próxima de vencer.
                Até 2 faturas cabem lado a lado; com mais, o carrossel vai de
                borda a borda da tela (sem cortar no padding) e o próximo card
                aparece pela metade, indicando que dá pra arrastar. */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              marginHorizontal={-SCREEN_PADDING}
              contentContainerStyle={{ paddingHorizontal: SCREEN_PADDING }}
              scrollEnabled={cardInvoices.length > 2}
            >
              <XStack gap={INVOICE_GAP}>
                {cardInvoices.map(({ cartaoId, invoice }) => {
                  const invoiceCard = cards.find((card) => card.id === cartaoId);
                  const cardName = invoiceCard?.nome ?? 'Cartão';
                  const total = invoice?.total ?? 0;
                  const dueLabel = invoice
                    ? `vence ${invoice.dataVencimento.getDate()}/${invoice.dataVencimento.getMonth() + 1}`
                    : 'sem fatura';
                  const open = () => router.push(`/cartao/${cartaoId}`);

                  // FR-059: cartão com cor vira um mini "plástico" na cor dele;
                  // sem cor, o card branco de sempre (com o logotipo, se houver).
                  if (invoiceCard?.cor) {
                    const plate = cardPlateColors(invoiceCard.cor);
                    return (
                      <YStack key={cartaoId} width={invoiceWidth} onPress={open}>
                        <CardPlate cor={invoiceCard.cor} padding={14} gap={8} minHeight={112}>
                          <XStack alignItems="center" justifyContent="space-between" gap="$2">
                            <Text
                              flex={1}
                              fontSize={13}
                              fontWeight="700"
                              color={plate.foreground}
                              numberOfLines={1}
                            >
                              {cardName}
                            </Text>
                            <CardAvatar card={invoiceCard} size={24} ring />
                          </XStack>
                          <YStack gap={2}>
                            <Money
                              cents={total}
                              fontFamily="$heading"
                              fontSize={18}
                              fontWeight="600"
                              color={plate.foreground}
                            />
                            <Text fontSize={12} color={plate.foreground} opacity={0.86}>
                              {dueLabel}
                            </Text>
                          </YStack>
                        </CardPlate>
                      </YStack>
                    );
                  }

                  return (
                    <YStack
                      key={cartaoId}
                      width={invoiceWidth}
                      minHeight={112}
                      backgroundColor="$surface"
                      borderColor="$border"
                      borderWidth={1}
                      borderRadius="$lg"
                      padding={14}
                      gap="$2"
                      justifyContent="space-between"
                      onPress={open}
                    >
                      <XStack alignItems="center" justifyContent="space-between" gap="$2">
                        <Text
                          flex={1}
                          fontSize={13}
                          fontWeight="600"
                          color="$text"
                          numberOfLines={1}
                        >
                          {cardName}
                        </Text>
                        {invoiceCard?.logoCachePath ? (
                          <CardAvatar card={invoiceCard} size={24} />
                        ) : (
                          <CreditCard size={16} color="#6C6C6D" />
                        )}
                      </XStack>
                      <YStack gap={2}>
                        <Money
                          cents={total}
                          fontFamily="$heading"
                          fontSize={18}
                          fontWeight="600"
                          color="$text"
                        />
                        <Text fontSize={12} color="$textTertiary">
                          {dueLabel}
                        </Text>
                      </YStack>
                    </YStack>
                  );
                })}
              </XStack>
            </ScrollView>
          </YStack>
        )}

        {/* FR-059: só o logotipo e o título — o nome aparece apenas sem logotipo. */}
        {cards.length > 1 && bestCard && bestCardInfo && (
          <XStack
            backgroundColor="$primaryLight"
            borderRadius="$lg"
            paddingVertical={14}
            paddingHorizontal={16}
            gap="$3"
            alignItems="center"
            pressStyle={{ opacity: 0.7 }}
            accessibilityRole="button"
            accessibilityLabel={`Melhor cartão para comprar hoje: ${bestCardInfo.nome}`}
            onPress={() => router.push(`/cartao/${bestCard.cardId}`)}
          >
            <CardAvatar card={bestCardInfo} size={40} shape="square" />
            <YStack flex={1}>
              <Text fontSize={14} fontWeight="700" color="$primaryDark">
                Melhor cartão para comprar hoje
              </Text>
              {!bestCardHasLogo && (
                <Text fontSize={12.5} color="$textSecondary" marginTop={1}>
                  {bestCardInfo.nome}
                </Text>
              )}
            </YStack>
            <ChevronRight size={16} color="#234F3E" />
          </XStack>
        )}

        <YStack gap="$2">
          <XStack justifyContent="space-between" alignItems="center">
            <Text fontSize={15} fontWeight="600" color="$text">
              Consumo mensal
            </Text>
            <XStack
              alignItems="center"
              gap="$1"
              onPress={() => router.push('/inicio/estatisticas')}
            >
              <Text fontSize={13} color="$primary" fontWeight="600">
                Ver estatísticas
              </Text>
              <ChevronRight size={16} color="#2E6F55" />
            </XStack>
          </XStack>

          <YStack
            backgroundColor="$surface"
            borderColor="$border"
            borderWidth={1}
            borderRadius="$md"
            padding={14}
            onPress={() => router.push('/inicio/estatisticas')}
          >
            {loadingChart ? (
              <ActivityIndicator />
            ) : monthsWithSpending < 2 ? (
              <Text fontSize={13} color="$textSecondary">
                Ainda não há histórico suficiente (pelo menos 2 meses com gastos) para o gráfico.
              </Text>
            ) : (
              <XStack
                alignItems="flex-end"
                justifyContent="space-between"
                height={CHART_HEIGHT + 24}
              >
                {history.map((entry) => (
                  <YStack
                    key={`${entry.year}-${entry.month}`}
                    alignItems="center"
                    gap="$1"
                    flex={1}
                  >
                    <YStack
                      width={20}
                      height={Math.max(4, (entry.total / maxTotal) * CHART_HEIGHT)}
                      backgroundColor="$primary"
                      borderRadius={4}
                    />
                    <Text fontSize={11} color="$textTertiary">
                      {MONTH_ABBR[entry.month - 1]}
                    </Text>
                  </YStack>
                ))}
              </XStack>
            )}
          </YStack>
        </YStack>

        <YStack gap="$2">
          <XStack justifyContent="space-between" alignItems="center">
            <Text fontSize={15} fontWeight="600" color="$text">
              Transações recentes
            </Text>
            <XStack alignItems="center" gap="$1" onPress={() => router.push('/compras')}>
              <Text fontSize={13} color="$primary" fontWeight="600">
                Ver tudo
              </Text>
              <ChevronRight size={16} color="#2E6F55" />
            </XStack>
          </XStack>
          {loadingRecent ? (
            <ActivityIndicator style={{ marginTop: 12 }} />
          ) : recentPurchases.length === 0 ? (
            <Text fontSize={13} color="$textSecondary">
              Nenhuma compra registrada ainda.
            </Text>
          ) : (
            <YStack>
              {recentPurchases.map((row, index) => (
                <XStack
                  key={row.compra.id}
                  paddingVertical={10}
                  borderTopWidth={index === 0 ? 0 : 1}
                  borderColor="$border"
                  alignItems="center"
                  gap="$3"
                  onPress={() => router.push(`/compra/${row.compra.id}`)}
                >
                  <TransactionAvatar
                    estabelecimento={row.estabelecimento}
                    categoria={row.categoria}
                    size={38}
                  />
                  <YStack flex={1}>
                    <Text fontSize={14} fontWeight="600" color="$text">
                      {row.estabelecimento?.nomeExibicao || row.compra.descricao}
                    </Text>
                    <Text fontSize={12} color="$textTertiary">
                      {row.categoria?.nome ?? 'Sem categoria'}
                    </Text>
                  </YStack>
                  <Money
                    cents={row.compra.valorTotalOriginal}
                    fontSize={14}
                    fontWeight="600"
                    color="$text"
                  />
                </XStack>
              ))}
            </YStack>
          )}
        </YStack>
      </ScrollView>

      <PrimaryButton
        onPress={() => router.push('/nova-compra')}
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
