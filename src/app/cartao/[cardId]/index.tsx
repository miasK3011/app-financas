import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft, ChevronRight, Eye, EyeOff, Pencil, Plus, Upload } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { Button, ScrollView, Text, XStack, YStack } from 'tamagui';

import { MonthNavigator } from '@/components/MonthNavigator';
import { Money } from '@/components/Money';
import { PrimaryButton } from '@/components/PrimaryButton';
import { CardAvatar } from '@/components/CardAvatar';
import { CardPlate, cardPlateColors } from '@/components/CardPlate';
import { Screen } from '@/components/Screen';
import { HeaderBar } from '@/components/ScreenHeader';
import { HEADER_CONTENT_TOP } from '@/components/headerLayout';
import { StatusBadge } from '@/components/StatusBadge';
import { FAB_SCROLL_PADDING } from '@/components/fabLayout';
import { shouldShowResponsibilitySummary } from '@/domain/expenseSplitting/shouldShowResponsibilitySummary';
import {
  availableYears,
  countPaidInYear,
  filterInvoicesForYear,
  initialYear,
} from '@/domain/invoices/invoiceYearView';
import { useCard } from '@/hooks/useCards';
import { useCardInvoices } from '@/hooks/useInvoice';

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

export default function CartaoFaturasScreen() {
  const { cardId } = useLocalSearchParams<{ cardId: string }>();
  const router = useRouter();
  const { invoices, loading } = useCardInvoices(cardId);
  // `useCard` recarrega no foco — volta de "Editar cartão" já mostra
  // nome/dias/arquivamento atualizados.
  const { card } = useCard(cardId);

  // FR-011/FR-012 (003, issue #23): um ano por vez, pagas ocultas por
  // padrão. O ano escolhido só vale enquanto existir na lista; senão
  // volta ao ano inicial (corrente ou o mais próximo com faturas).
  const [selectedYear, setSelectedYear] = useState<number | undefined>();
  const [showPaid, setShowPaid] = useState(false);
  const years = availableYears(invoices);
  const year =
    selectedYear !== undefined && years.includes(selectedYear)
      ? selectedYear
      : initialYear(years, new Date());
  const yearIndex = year === undefined ? -1 : years.indexOf(year);
  const visibleInvoices = year === undefined ? [] : filterInvoicesForYear(invoices, year, showPaid);
  const paidCount = year === undefined ? 0 : countPaidInYear(invoices, year);

  const plate = cardPlateColors(card?.cor);

  return (
    <Screen>
      <HeaderBar justifyContent="space-between">
        <XStack alignItems="center" gap="$3">
          <Button
            onPress={() => router.back()}
            circular
            size="$3"
            backgroundColor="$surface"
            borderColor="$border"
            borderWidth={1}
            icon={<ChevronLeft size={18} />}
          />
          {card && (card.logoCachePath || card.cor) ? <CardAvatar card={card} size={26} /> : null}
          <Text fontFamily="$heading" fontSize={19} fontWeight="600" color="$text">
            {card?.nome ?? 'Cartão'}
          </Text>
        </XStack>
        <Button
          onPress={() => router.push(`/cartao/${cardId}/editar`)}
          circular
          size="$3"
          backgroundColor="$surface"
          borderColor="$border"
          borderWidth={1}
          icon={<Pencil size={16} />}
        />
      </HeaderBar>

      <ScrollView
        contentContainerStyle={{
          padding: 20,
          paddingTop: HEADER_CONTENT_TOP,
          paddingBottom: FAB_SCROLL_PADDING,
          gap: 22,
        }}
      >
        {/* FR-059: "plástico" na cor do cartão, com o logotipo. */}
        <CardPlate cor={card?.cor} minHeight={118}>
          <XStack alignItems="center" justifyContent="space-between">
            <CardAvatar card={card} size={34} ring />
            <XStack width={30} height={22} borderRadius={5} backgroundColor="#D9C48A" />
          </XStack>
          <XStack alignItems="flex-end" justifyContent="space-between" gap="$3">
            <YStack flex={1}>
              <Text fontSize={15} fontWeight="700" color={plate.foreground} numberOfLines={1}>
                {card?.nome}
              </Text>
              <Text fontSize={12.5} color={plate.foreground} opacity={0.86}>
                Fecha dia {card?.diaFechamento} · Vence dia {card?.diaVencimento}
              </Text>
            </YStack>
            {!card?.arquivadoEm && (
              <Button
                onPress={() =>
                  router.push({ pathname: '/cartao/importar-csv', params: { cartaoId: cardId } })
                }
                size="$3"
                backgroundColor={plate.overlay}
                color={plate.foreground}
                borderWidth={0}
                borderRadius={999}
                fontSize={12.5}
                fontWeight="700"
                pressStyle={{ opacity: 0.7, backgroundColor: plate.overlay }}
                icon={<Upload size={15} color={plate.foreground} />}
              >
                Importar CSV
              </Button>
            )}
          </XStack>
        </CardPlate>

        {loading ? (
          <ActivityIndicator style={{ marginTop: 24 }} />
        ) : year === undefined ? (
          <Text fontSize={13} color="$textSecondary">
            Nenhuma fatura ainda.
          </Text>
        ) : (
          <YStack gap="$3">
            <MonthNavigator
              label={String(year)}
              onPrev={() => setSelectedYear(years[yearIndex - 1])}
              onNext={() => setSelectedYear(years[yearIndex + 1])}
              prevDisabled={yearIndex <= 0}
              nextDisabled={yearIndex >= years.length - 1}
            />

            {visibleInvoices.length === 0 ? (
              <YStack alignItems="center" gap="$1.5" paddingTop={28} paddingBottom={8}>
                <Text fontSize={14.5} fontWeight="600" color="$text" textAlign="center">
                  Nenhuma fatura em aberto em {year}
                </Text>
                <Text fontSize={13} color="$textTertiary" textAlign="center">
                  {paidCount} {paidCount === 1 ? 'fatura paga oculta' : 'faturas pagas ocultas'}
                </Text>
                <XStack
                  alignItems="center"
                  gap="$1.5"
                  paddingVertical={6}
                  paddingHorizontal={8}
                  pressStyle={{ opacity: 0.55, scale: 0.96 }}
                  accessibilityRole="button"
                  onPress={() => setShowPaid(true)}
                >
                  <Eye size={16} color="#2E6F55" />
                  <Text fontSize={13} fontWeight="600" color="$primary">
                    Mostrar pagas
                  </Text>
                </XStack>
              </YStack>
            ) : (
              <YStack>
                {visibleInvoices.map((invoice, index) => {
                  const isFuture = invoice.status === 'FUTURA';
                  const showResponsibility =
                    invoice.status === 'ABERTA' && shouldShowResponsibilitySummary(invoice);

                  return (
                    <XStack
                      key={invoice.id}
                      paddingVertical={16}
                      borderTopWidth={index === 0 ? 0 : 1}
                      borderColor="$border"
                      alignItems="center"
                      gap="$3"
                      pressStyle={{ opacity: 0.6 }}
                      onPress={() => router.push(`/cartao/${cardId}/fatura/${invoice.id}`)}
                    >
                      <YStack flex={1}>
                        <Text
                          fontSize={15}
                          fontWeight="600"
                          color={isFuture || invoice.status === 'PAGA' ? '$textSecondary' : '$text'}
                        >
                          {MONTH_NAMES[invoice.referenciaMes - 1]} {invoice.referenciaAno}
                        </Text>
                        {showResponsibility && (
                          <Text fontSize={12.5} color="$textTertiary" marginTop={2}>
                            Sua parte:{' '}
                            <Money
                              cents={invoice.totalResponsabilidade}
                              fontSize={12.5}
                              color="$textTertiary"
                            />
                          </Text>
                        )}
                        {isFuture && (
                          <Text fontSize={12.5} color="$textTertiary" marginTop={2}>
                            Prevista
                          </Text>
                        )}
                      </YStack>
                      <YStack alignItems="flex-end" gap="$1.5">
                        {!isFuture && <StatusBadge status={invoice.status} />}
                        <Money
                          cents={invoice.total}
                          fontSize={17}
                          fontWeight="600"
                          color={
                            isFuture
                              ? '$textSecondary'
                              : invoice.status === 'ABERTA'
                                ? '$info'
                                : '$text'
                          }
                        />
                      </YStack>
                      <ChevronRight size={16} color="#6C6C6D" />
                    </XStack>
                  );
                })}
              </YStack>
            )}

            {paidCount > 0 && visibleInvoices.length > 0 && (
              <XStack
                alignItems="center"
                justifyContent="center"
                gap="$2"
                paddingVertical={12}
                paddingHorizontal={16}
                borderRadius={999}
                borderWidth={1}
                borderColor="$border"
                backgroundColor="$surface"
                pressStyle={{ opacity: 0.6, scale: 0.98 }}
                accessibilityRole="button"
                accessibilityState={{ expanded: showPaid }}
                onPress={() => setShowPaid((current) => !current)}
              >
                {showPaid ? (
                  <EyeOff size={16} color="#2E6F55" />
                ) : (
                  <Eye size={16} color="#2E6F55" />
                )}
                <Text fontSize={13.5} fontWeight="600" color="$primary">
                  {showPaid ? 'Ocultar pagas' : `Mostrar pagas (${paidCount})`}
                </Text>
              </XStack>
            )}
          </YStack>
        )}
      </ScrollView>

      {!card?.arquivadoEm && (
        <PrimaryButton
          onPress={() => router.push({ pathname: '/nova-compra', params: { cartaoId: cardId } })}
          position="absolute"
          bottom={24}
          right={20}
          width={56}
          height={56}
          borderRadius={28}
          icon={<Plus color="white" size={24} />}
        />
      )}
    </Screen>
  );
}
