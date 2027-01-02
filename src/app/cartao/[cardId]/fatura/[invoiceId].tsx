import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft, ChevronRight, Plus, Users } from 'lucide-react-native';
import { ActivityIndicator, Alert } from 'react-native';
import { Button, ScrollView, Text, XStack, YStack } from 'tamagui';

import { CardAvatar } from '@/components/CardAvatar';
import { CardPlate, cardPlateColors } from '@/components/CardPlate';
import { DayGroupHeader } from '@/components/DayGroupHeader';
import { FAB_SCROLL_PADDING } from '@/components/fabLayout';
import { Money } from '@/components/Money';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Screen } from '@/components/Screen';
import { HeaderBar } from '@/components/ScreenHeader';
import { HEADER_CONTENT_TOP } from '@/components/headerLayout';
import { StatusBadge } from '@/components/StatusBadge';
import { TransactionAvatar } from '@/components/TransactionAvatar';
import { shouldShowResponsibilitySummary } from '@/domain/expenseSplitting/shouldShowResponsibilitySummary';
import { defaultPurchaseDateForInvoice } from '@/domain/invoices/defaultPurchaseDateForInvoice';
import { groupByDay } from '@/domain/purchasesOverview/groupByDay';
import { useCard } from '@/hooks/useCards';
import { useInvoice, useInvoicePurchases } from '@/hooks/useInvoice';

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

export default function FaturaDetalheScreen() {
  const { cardId, invoiceId } = useLocalSearchParams<{ cardId: string; invoiceId: string }>();
  const router = useRouter();
  const { card } = useCard(cardId);
  const { invoice, loading, markAsPaid, unmarkAsPaid } = useInvoice(invoiceId);
  const { purchases, loading: purchasesLoading } = useInvoicePurchases(invoiceId);

  if (loading || !invoice) {
    return (
      <Screen>
        <YStack flex={1} alignItems="center" justifyContent="center">
          <ActivityIndicator />
        </YStack>
      </Screen>
    );
  }

  const showResponsibility = shouldShowResponsibilitySummary(invoice);
  const invoiceLabel = `${MONTH_NAMES[invoice.referenciaMes - 1]} ${invoice.referenciaAno}`;

  // Issue #19: pagar só faz sentido depois do fechamento, e as duas ações
  // pedem confirmação — um toque acidental não pode mudar o status.
  const handleMarkAsPaid = () => {
    Alert.alert('Marcar fatura como paga', `Confirmar o pagamento da fatura de ${invoiceLabel}?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Marcar como paga', onPress: markAsPaid },
    ]);
  };

  const handleUnmarkAsPaid = () => {
    Alert.alert(
      'Desmarcar pagamento',
      `A fatura de ${invoiceLabel} volta a constar como não paga.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Desmarcar', style: 'destructive', onPress: unmarkAsPaid },
      ],
    );
  };

  const plate = cardPlateColors(card?.cor);

  return (
    <Screen>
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
        <YStack>
          <XStack alignItems="center" gap={6}>
            {card?.logoCachePath ? <CardAvatar card={card} size={16} /> : null}
            <Text
              fontSize={12}
              fontWeight="700"
              color="$textTertiary"
              textTransform="uppercase"
              letterSpacing={0.9}
            >
              {card?.nome}
            </Text>
          </XStack>
          <Text fontFamily="$heading" fontSize={20} fontWeight="600" color="$text">
            {MONTH_NAMES[invoice.referenciaMes - 1]} {invoice.referenciaAno}
          </Text>
        </YStack>
      </HeaderBar>

      <ScrollView
        contentContainerStyle={{
          padding: 20,
          paddingTop: HEADER_CONTENT_TOP,
          paddingBottom: FAB_SCROLL_PADDING,
          gap: 22,
        }}
      >
        {/* FR-059: total da fatura na cor do cartão. */}
        <CardPlate cor={card?.cor} padding={22} gap={8}>
          <Money cents={invoice.total} fontSize={32} fontWeight="600" color={plate.foreground} />
          <XStack alignItems="center" gap="$2">
            <StatusBadge status={invoice.status} />
            <Text fontSize={13} color={plate.foreground} opacity={0.86}>
              vence {invoice.dataVencimento.getDate()}/{invoice.dataVencimento.getMonth() + 1}
            </Text>
          </XStack>
          {showResponsibility && (
            <XStack borderTopWidth={1} borderColor={plate.divider} paddingTop="$2" gap="$1">
              <Text fontSize={13} color={plate.foreground} opacity={0.86}>
                Você paga
              </Text>
              <Money
                cents={invoice.totalResponsabilidade}
                fontSize={13}
                fontWeight="700"
                color={plate.foreground}
              />
            </XStack>
          )}
        </CardPlate>

        {/* FR-013 (003): agrupado pelo dia da compra — parcelas de compras
            antigas ficam sob a data original, como nos extratos dos cartões. */}
        <YStack gap={18}>
          {purchasesLoading ? (
            <ActivityIndicator />
          ) : purchases.length === 0 ? (
            <Text fontSize={13} color="$textSecondary">
              Nenhuma compra nesta fatura.
            </Text>
          ) : (
            groupByDay(purchases, (purchase) => purchase.compra.dataCompra, new Date()).map(
              (group) => (
                <YStack key={group.date.toISOString()} gap="$2">
                  <DayGroupHeader label={group.label} />
                  <YStack>
                    {group.rows.map((row, index) => {
                      const isSplit = row.valorResponsabilidade !== row.valor;
                      const isUnrecognized =
                        (row.compra.origem === 'CSV_IMPORT' ||
                          row.compra.origem === 'OPEN_FINANCE') &&
                        !row.estabelecimento;

                      return (
                        <XStack
                          key={row.parcelaId}
                          paddingVertical={14}
                          borderTopWidth={index === 0 ? 0 : 1}
                          borderColor="$border"
                          alignItems="center"
                          gap="$3"
                          pressStyle={{ opacity: 0.6 }}
                          onPress={() => router.push(`/compra/${row.compra.id}`)}
                        >
                          <TransactionAvatar
                            estabelecimento={row.estabelecimento}
                            categoria={row.categoria}
                          />
                          <YStack flex={1} gap={2}>
                            <XStack alignItems="center" gap="$1.5" flexWrap="wrap">
                              <Text fontSize={14.5} fontWeight="600" color="$text">
                                {row.compra.descricao}
                              </Text>
                              {row.compra.parcelasTotal > 1 && (
                                <XStack
                                  backgroundColor="$primaryLight"
                                  borderRadius={999}
                                  paddingHorizontal={7}
                                  paddingVertical={2}
                                >
                                  <Text fontSize={11} fontWeight="700" color="$primaryDark">
                                    {row.numero}/{row.compra.parcelasTotal}
                                  </Text>
                                </XStack>
                              )}
                              {row.tags.map((tag) => (
                                <XStack
                                  key={tag}
                                  backgroundColor="$border"
                                  borderRadius={999}
                                  paddingHorizontal={7}
                                  paddingVertical={2}
                                >
                                  <Text fontSize={11} fontWeight="700" color="$textSecondary">
                                    {tag}
                                  </Text>
                                </XStack>
                              ))}
                              {isSplit && (
                                <XStack
                                  width={18}
                                  height={18}
                                  borderRadius={9}
                                  backgroundColor="$border"
                                  alignItems="center"
                                  justifyContent="center"
                                >
                                  <Users size={11} color="#5B5B5E" />
                                </XStack>
                              )}
                            </XStack>
                            <Text fontSize={12} color="$textTertiary">
                              {row.categoria?.nome ?? 'Sem categoria'}
                              {isUnrecognized ? ' · não reconhecido' : ''}
                            </Text>
                            {isSplit && (
                              <XStack gap="$1">
                                <Text fontSize={12} color="$textTertiary">
                                  Sua parte:
                                </Text>
                                <Money
                                  cents={row.valorResponsabilidade}
                                  fontSize={12}
                                  color="$textTertiary"
                                />
                              </XStack>
                            )}
                          </YStack>
                          <Money cents={row.valor} fontSize={14.5} fontWeight="600" color="$text" />
                          <ChevronRight size={16} color="#6C6C6D" />
                        </XStack>
                      );
                    })}
                  </YStack>
                </YStack>
              ),
            )
          )}
        </YStack>

        {invoice.status === 'FECHADA' && (
          <PrimaryButton
            onPress={handleMarkAsPaid}
            color="white"
            fontWeight="700"
            borderRadius={999}
          >
            Marcar fatura como paga
          </PrimaryButton>
        )}
        {invoice.status === 'PAGA' && (
          <Button onPress={handleUnmarkAsPaid} chromeless color="$textSecondary" fontWeight="600">
            Desmarcar pagamento
          </Button>
        )}
      </ScrollView>

      {/* Nova compra já no cartão e numa data que cai nesta fatura. */}
      {card && !card.arquivadoEm && (
        <PrimaryButton
          onPress={() => {
            const date = defaultPurchaseDateForInvoice(
              card,
              invoice.referenciaAno,
              invoice.referenciaMes,
            );
            router.push({
              pathname: '/nova-compra',
              params: { cartaoId: card.id, dataCompra: toDateParam(date) },
            });
          }}
          position="absolute"
          bottom={24}
          right={20}
          width={56}
          height={56}
          borderRadius={28}
          accessibilityLabel="Nova compra nesta fatura"
          icon={<Plus color="white" size={24} />}
        />
      )}
    </Screen>
  );
}

function toDateParam(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
