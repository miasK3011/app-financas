import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { isSameDay, startOfDay } from 'date-fns';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Calendar, ChevronRight, Plus } from 'lucide-react-native';
import { type ReactNode, useState } from 'react';
import { ActivityIndicator, Alert } from 'react-native';
import { ScrollView, Text, View, XStack, YStack } from 'tamagui';

import { BottomSheet } from '@/components/BottomSheet';
import { CardAvatar } from '@/components/CardAvatar';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Screen } from '@/components/Screen';
import { HEADER_CONTENT_TOP } from '@/components/headerLayout';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SecondaryButton } from '@/components/SecondaryButton';
import { defaultStartDate } from '@/domain/openFinance/syncRules';
import { dayLabel } from '@/domain/shared/dateLabel';
import { useCards } from '@/hooks/useCards';
import { useOpenFinance } from '@/hooks/useOpenFinance';
import {
  type BankCardAccount,
  saveAccountLinks,
  syncAll,
} from '@/repositories/openFinanceRepository';
import { colors } from '@/theme/colors';

/** `null` = não usar. */
type Choice = { cartaoId: string | null; dataInicial: Date | null };

function EmptyCard() {
  return (
    <View
      width={38}
      height={38}
      borderRadius={19}
      borderWidth={1.5}
      borderStyle="dashed"
      borderColor="$textTertiary"
    />
  );
}

function PickerRow({
  avatar,
  title,
  detail,
  first = false,
  checked,
  onPress,
}: {
  avatar: ReactNode;
  title: string;
  detail?: string;
  first?: boolean;
  checked?: boolean;
  onPress: () => void;
}) {
  return (
    <XStack
      alignItems="center"
      gap="$3"
      paddingVertical={14}
      borderTopWidth={first ? 0 : 1}
      borderColor="$border"
      pressStyle={{ opacity: 0.6 }}
      accessibilityRole={checked === undefined ? 'button' : 'radio'}
      accessibilityState={checked === undefined ? undefined : { checked }}
      onPress={onPress}
    >
      {avatar}
      <YStack flex={1}>
        <Text fontSize={14.5} fontWeight="600" color="$text">
          {title}
        </Text>
        {detail && (
          <Text fontSize={12.5} color="$textTertiary">
            {detail}
          </Text>
        )}
      </YStack>
      {checked !== undefined && (
        <View
          width={22}
          height={22}
          borderRadius={11}
          borderWidth={2}
          borderColor={checked ? '$primary' : '$textTertiary'}
          alignItems="center"
          justifyContent="center"
        >
          {checked && <View width={10} height={10} borderRadius={5} backgroundColor="$primary" />}
        </View>
      )}
    </XStack>
  );
}

const accountName = (conta: BankCardAccount) =>
  conta.final ? `${conta.nome}, final ${conta.final}` : conta.nome;

/** FR-017/FR-018: qual cartão do app recebe cada cartão do banco, e desde quando. */
export default function AssociarCartoesScreen() {
  const router = useRouter();
  const { conexaoId, contaId, novoCartaoId } = useLocalSearchParams<{
    conexaoId: string;
    contaId?: string;
    novoCartaoId?: string;
  }>();
  const { connections, loading } = useOpenFinance();
  const { cards, loading: loadingCards } = useCards();
  const [draft, setDraft] = useState<Record<string, Choice>>({});
  const [picking, setPicking] = useState<BankCardAccount | null>(null);
  const [saving, setSaving] = useState(false);

  const connection = connections.find(({ conexao }) => conexao.id === conexaoId);
  const contas = connection?.contas ?? [];
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const startFor = (cartaoId: string): Date | null => {
    const card = cardById.get(cartaoId);
    return card ? defaultStartDate(card, new Date()) : null;
  };

  /** `undefined` = ainda não escolheu. */
  const choiceOf = (conta: BankCardAccount): Choice | undefined => {
    if (draft[conta.id]) return draft[conta.id];
    if (conta.id === contaId && novoCartaoId && cardById.has(novoCartaoId)) {
      return { cartaoId: novoCartaoId, dataInicial: startFor(novoCartaoId) };
    }
    if (conta.cartaoId) return { cartaoId: conta.cartaoId, dataInicial: conta.dataInicial };
    // Já passou por aqui antes e deixou este sem uso.
    return contas.some((other) => other.cartaoId)
      ? { cartaoId: null, dataInicial: null }
      : undefined;
  };
  const choose = (conta: BankCardAccount, choice: Choice) =>
    setDraft((current) => ({ ...current, [conta.id]: choice }));

  const choices = contas.map((conta) => ({ conta, choice: choiceOf(conta) }));
  const linked = choices.flatMap(({ conta, choice }) =>
    choice?.cartaoId ? [{ conta, choice, card: cardById.get(choice.cartaoId) }] : [],
  );
  const ready = choices.length > 0 && choices.every(({ choice }) => choice !== undefined);

  /** Cartões já usados por outra conta, deste banco ou de outro. */
  const usedElsewhere = new Set([
    ...linked.filter(({ conta }) => conta.id !== picking?.id).map(({ choice }) => choice.cartaoId),
    ...connections
      .filter((other) => other.conexao.id !== conexaoId)
      .flatMap((other) => other.contas.map((conta) => conta.cartaoId)),
  ]);

  const save = async () => {
    setSaving(true);
    try {
      await saveAccountLinks(
        choices.map(({ conta, choice }) => ({
          contaId: conta.id,
          cartaoId: choice?.cartaoId ?? null,
          dataInicial: choice?.dataInicial ?? null,
        })),
      );
      // Segue em segundo plano: a tela Open Finance mostra o resultado.
      if (linked.length > 0) syncAll({ forcar: true }).catch(() => {});
      router.dismissTo('/open-finance');
    } catch (error) {
      Alert.alert('Não foi possível salvar', (error as Error).message);
      setSaving(false);
    }
  };

  const changeDate = (conta: BankCardAccount, choice: Choice) =>
    DateTimePickerAndroid.open({
      value: choice.dataInicial ?? new Date(),
      mode: 'date',
      maximumDate: new Date(),
      onChange: (event, date) => {
        if (event.type === 'set' && date) {
          choose(conta, { ...choice, dataInicial: startOfDay(date) });
        }
      },
    });

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <ScreenHeader title="Associar cartões" />
      {loading || (loadingCards && cards.length === 0) ? (
        <ActivityIndicator style={{ marginTop: 24 }} />
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 20, paddingTop: HEADER_CONTENT_TOP, flexGrow: 1 }}
        >
          <Text fontSize={14.5} lineHeight={22} color="$textSecondary" marginBottom={8}>
            {contas.length > 0
              ? 'Qual cartão do app recebe as compras de cada cartão deste banco?'
              : 'Nenhum cartão de crédito neste banco.'}
          </Text>
          {choices.map(({ conta, choice }, index) => {
            const card = choice?.cartaoId ? cardById.get(choice.cartaoId) : undefined;
            return (
              <XStack
                key={conta.id}
                alignItems="center"
                gap="$3"
                paddingVertical={14}
                borderTopWidth={index === 0 ? 0 : 1}
                borderColor="$border"
                pressStyle={{ opacity: 0.6 }}
                accessibilityRole="button"
                onPress={() => setPicking(conta)}
              >
                {card ? <CardAvatar card={card} size={38} /> : <EmptyCard />}
                <YStack flex={1}>
                  <Text fontSize={14.5} fontWeight="600" color="$text">
                    {accountName(conta)}
                  </Text>
                  <Text
                    fontSize={12.5}
                    fontWeight={choice ? '400' : '600'}
                    color={choice ? '$textTertiary' : '$infoDark'}
                  >
                    {!choice
                      ? 'Escolher cartão'
                      : choice.cartaoId === null
                        ? 'Não usar'
                        : (card?.nome ?? 'Cartão arquivado, não sincroniza')}
                  </Text>
                </YStack>
                <ChevronRight size={16} color={colors.textTertiary} />
              </XStack>
            );
          })}

          {linked.length > 0 && (
            <>
              <Text fontSize={15} fontWeight="600" color="$text" marginTop={24}>
                Buscar compras desde
              </Text>
              {linked.map(({ conta, choice, card }, index) => {
                const isDefault =
                  card &&
                  choice.dataInicial &&
                  isSameDay(choice.dataInicial, defaultStartDate(card, new Date()));
                return (
                  <XStack
                    key={conta.id}
                    alignItems="center"
                    gap="$3"
                    paddingVertical={14}
                    borderTopWidth={index === 0 ? 0 : 1}
                    borderColor="$border"
                  >
                    <Calendar size={18} color={colors.textSecondary} />
                    <YStack flex={1}>
                      <Text fontSize={14.5} fontWeight="600" color="$text">
                        {choice.dataInicial ? dayLabel(choice.dataInicial) : 'Escolha a data'}
                      </Text>
                      <Text fontSize={12.5} color="$textTertiary">
                        {[card?.nome, isDefault ? 'começo da fatura aberta' : null]
                          .filter(Boolean)
                          .join(', ')}
                      </Text>
                    </YStack>
                    <SecondaryButton
                      size="$3"
                      fontSize={13}
                      onPress={() => changeDate(conta, choice)}
                    >
                      Mudar
                    </SecondaryButton>
                  </XStack>
                );
              })}
              <Text fontSize={12.5} lineHeight={18} color="$textTertiary">
                Compras anteriores a essa data não entram, e as faturas antigas não mudam.
              </Text>
            </>
          )}

          <YStack marginTop="auto" paddingTop={24}>
            <PrimaryButton
              onPress={save}
              disabled={!ready || saving}
              opacity={ready && !saving ? 1 : 0.5}
              color="white"
              fontWeight="700"
              borderRadius={999}
            >
              {linked.length > 0 ? 'Salvar e sincronizar' : 'Salvar'}
            </PrimaryButton>
          </YStack>
        </ScrollView>
      )}

      {picking && (
        <BottomSheet onClose={() => setPicking(null)}>
          <Text fontFamily="$heading" fontSize={20} fontWeight="600" color="$text">
            {picking.nome}
          </Text>
          <ScrollView flexGrow={0} flexShrink={1} marginTop={8}>
            {cards
              .filter((card) => !usedElsewhere.has(card.id))
              .map((card, index) => (
                <PickerRow
                  key={card.id}
                  first={index === 0}
                  avatar={<CardAvatar card={card} size={38} />}
                  title={card.nome}
                  checked={choiceOf(picking)?.cartaoId === card.id}
                  onPress={() => {
                    const keepsDate = picking.cartaoId === card.id ? picking.dataInicial : null;
                    choose(picking, {
                      cartaoId: card.id,
                      dataInicial: keepsDate ?? startFor(card.id),
                    });
                    setPicking(null);
                  }}
                />
              ))}
            <PickerRow
              avatar={
                <XStack width={38} justifyContent="center">
                  <Plus size={18} color={colors.primary} />
                </XStack>
              }
              title="Criar cartão novo"
              onPress={() => {
                const conta = picking;
                setPicking(null);
                // A escolha anterior não pode vencer o cartão que está sendo criado.
                setDraft((current) => {
                  const { [conta.id]: _removed, ...rest } = current;
                  return rest;
                });
                router.push({
                  pathname: '/open-finance/novo-cartao',
                  params: { conexaoId, contaId: conta.id },
                });
              }}
            />
            <PickerRow
              avatar={<EmptyCard />}
              title="Não usar"
              detail="Nenhuma compra dele entra no app"
              checked={choiceOf(picking)?.cartaoId === null}
              onPress={() => {
                choose(picking, { cartaoId: null, dataInicial: null });
                setPicking(null);
              }}
            />
          </ScrollView>
          <SecondaryButton tone="plain" marginTop={10} onPress={() => setPicking(null)}>
            Cancelar
          </SecondaryButton>
        </BottomSheet>
      )}
    </Screen>
  );
}
