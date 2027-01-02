import { differenceInCalendarDays } from 'date-fns';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Switch } from 'react-native';
import { ScrollView, Text, View, XStack, YStack } from 'tamagui';

import { AppInput } from '@/components/AppInput';
import { EmptyState } from '@/components/EmptyState';
import { Money } from '@/components/Money';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Screen } from '@/components/Screen';
import { HEADER_CONTENT_TOP } from '@/components/headerLayout';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SecondaryButton } from '@/components/SecondaryButton';
import { TransactionAvatar } from '@/components/TransactionAvatar';
import { dayLabel, plural } from '@/domain/shared/dateLabel';
import { formatBRL } from '@/domain/shared/money';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import { useReviewItems } from '@/hooks/useReviewItems';
import { addPattern, countPurchasesForPattern } from '@/repositories/establishmentsRepository';
import {
  type ExternalEntry,
  getLearnOffer,
  ignoreEntry,
  type LearnOffer,
  resolveAsDifferent,
  resolveAsSame,
  type ReviewItem,
  type ReviewOption,
} from '@/repositories/externalEntriesRepository';
import {
  answerBankChange,
  type BankQuestion,
  keepMissingPurchase,
} from '@/repositories/openFinanceRepository';
import { deletePurchase } from '@/repositories/purchasesRepository';
import { colors } from '@/theme/colors';

/** Por que o app desconfia que são a mesma compra. */
function reasonFor(entry: ExternalEntry, option: ReviewOption): string {
  if (option.valor !== entry.valor) return `No app está ${formatBRL(option.valor)}`;
  const days = differenceInCalendarDays(option.dataCompra, entry.data);
  if (option.parcelasTotal > 1) return 'Mesmo valor e mesma parcela';
  if (days === 0) return 'Mesmo valor, no mesmo dia';
  return `Mesmo valor, ${plural(Math.abs(days), 'dia', 'dias')} ${days < 0 ? 'antes' : 'depois'}`;
}

function OptionRow({
  entry,
  option,
  index,
  selected,
  onSelect,
}: {
  entry: ExternalEntry;
  option: ReviewOption;
  index: number;
  /** `null` = opção única, sem seleção. */
  selected: boolean | null;
  onSelect: () => void;
}) {
  const details = [
    dayLabel(option.dataCompra),
    option.estabelecimentoNome,
    option.categoria?.nome,
    option.ehAssinatura ? 'Assinatura' : null,
    option.parcelasTotal > 1 ? `Parcela ${option.numeroParcela} de ${option.parcelasTotal}` : null,
  ];
  return (
    <XStack
      alignItems="center"
      gap="$3"
      paddingVertical={14}
      borderTopWidth={index === 0 ? 0 : 1}
      borderColor="$border"
      {...(selected !== null && {
        onPress: onSelect,
        pressStyle: { opacity: 0.6 },
        accessibilityRole: 'radio' as const,
        accessibilityState: { checked: selected },
      })}
    >
      <TransactionAvatar estabelecimento={option.estabelecimento} categoria={option.categoria} />
      <YStack flex={1} gap={2}>
        <Text fontSize={14.5} fontWeight="600" color="$text">
          {option.descricao}
        </Text>
        <Text fontSize={12.5} color="$textTertiary">
          {details.filter(Boolean).join(' · ')}
        </Text>
        <Text fontSize={12.5} fontWeight="600" color="$infoDark">
          {reasonFor(entry, option)}
        </Text>
      </YStack>
      {selected !== null && (
        <View
          width={22}
          height={22}
          borderRadius={11}
          borderWidth={2}
          borderColor={selected ? '$primary' : '$textTertiary'}
          alignItems="center"
          justifyContent="center"
        >
          {selected && <View width={10} height={10} borderRadius={5} backgroundColor="$primary" />}
        </View>
      )}
    </XStack>
  );
}

const SOURCE_LABEL: Record<ExternalEntry['fonte'], string> = {
  ASSINATURA: 'Cobrança da assinatura',
  CSV_IMPORT: 'Veio da fatura',
  OPEN_FINANCE: 'Veio do banco',
};

function ReviewStep({
  item,
  busy,
  onSame,
  onDifferent,
  onIgnore,
}: {
  item: ReviewItem;
  busy: boolean;
  onSame: (option: ReviewOption, usarValorDaFatura: boolean) => void;
  onDifferent: () => void;
  onIgnore: () => void;
}) {
  const { entry, opcoes, cartaoNome } = item;
  const [picked, setPicked] = useState(0);
  const [usarValor, setUsarValor] = useState(true);
  const option = opcoes[Math.min(picked, opcoes.length - 1)] as ReviewOption | undefined;
  const valueLabel =
    entry.fonte === 'OPEN_FINANCE' ? 'Usar o valor do banco' : 'Usar o valor da fatura';

  return (
    <ScrollView
      contentContainerStyle={{ padding: 20, paddingTop: HEADER_CONTENT_TOP, flexGrow: 1 }}
    >
      <Text fontSize={13} color="$textSecondary">
        {SOURCE_LABEL[entry.fonte]}
      </Text>
      <Money cents={entry.valor} fontSize={32} fontWeight="600" color="$text" />
      <Text fontSize={14.5} fontWeight="600" color="$text" marginTop={4}>
        {entry.descricaoOriginal}
      </Text>
      <Text fontSize={12.5} color="$textTertiary">
        {[
          dayLabel(entry.data),
          cartaoNome ?? 'Pix',
          entry.parcelasTotal > 1
            ? `Parcela ${entry.parcelaNumero} de ${entry.parcelasTotal}`
            : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </Text>

      <Text fontSize={15} fontWeight="600" color="$text" marginTop={28}>
        {opcoes.length > 1
          ? 'É alguma destas do app?'
          : opcoes.length === 1
            ? 'É esta compra do app?'
            : 'A compra parecida não está mais no app'}
      </Text>
      <YStack>
        {opcoes.map((candidate, index) => (
          <OptionRow
            key={`${candidate.compraId}-${candidate.numeroParcela}`}
            entry={entry}
            option={candidate}
            index={index}
            selected={opcoes.length > 1 ? candidate === option : null}
            onSelect={() => setPicked(index)}
          />
        ))}
      </YStack>

      {option?.podeUsarValorDaFatura && (
        <XStack
          alignItems="center"
          gap="$3"
          paddingVertical={14}
          borderTopWidth={1}
          borderColor="$border"
        >
          <YStack flex={1}>
            <Text fontSize={14.5} fontWeight="600" color="$text">
              {valueLabel}
            </Text>
            <Text fontSize={12.5} color="$textTertiary">
              {entry.assinaturaId || option.ehAssinatura
                ? `Muda só a cobrança deste mês para ${formatBRL(entry.valor)}`
                : `Muda a compra para ${formatBRL(entry.valor)}`}
            </Text>
          </YStack>
          <Switch
            value={usarValor}
            onValueChange={setUsarValor}
            accessibilityLabel={valueLabel}
            trackColor={{ true: colors.primary, false: colors.textTertiary }}
            thumbColor={colors.surface}
          />
        </XStack>
      )}

      <YStack gap={10} marginTop="auto" paddingTop={24}>
        {option && (
          <PrimaryButton
            onPress={() => onSame(option, option.podeUsarValorDaFatura && usarValor)}
            disabled={busy}
            color="white"
            fontWeight="700"
            borderRadius={999}
          >
            É a mesma
          </PrimaryButton>
        )}
        <SecondaryButton onPress={onDifferent} disabled={busy}>
          {option ? 'São diferentes, criar outra' : 'Criar a compra'}
        </SecondaryButton>
        <SecondaryButton tone="plain" onPress={onIgnore} disabled={busy}>
          Ignorar este lançamento
        </SecondaryButton>
      </YStack>
    </ScrollView>
  );
}

/** Uma compra que já está no app e o banco mudou ou deixou de mostrar (feature 005). */
function BankQuestionStep({
  question,
  busy,
  onChange,
  onKeep,
  onRemove,
}: {
  question: BankQuestion;
  busy: boolean;
  onChange: (usarDoBanco: boolean) => void;
  onKeep: () => void;
  onRemove: () => void;
}) {
  const changed = question.tipo === 'MUDOU' ? question : null;
  const newValue = changed?.novoValor ?? null;
  const newDate = changed?.novaData ?? null;
  return (
    <ScrollView
      contentContainerStyle={{ padding: 20, paddingTop: HEADER_CONTENT_TOP, flexGrow: 1 }}
    >
      <Text fontSize={13} color="$textSecondary">
        {!changed
          ? 'Não aparece mais no banco'
          : newValue === null
            ? 'O banco mudou a data'
            : 'O banco mudou o valor'}
      </Text>
      <XStack alignItems="baseline" gap={10} flexWrap="wrap">
        {newValue !== null && (
          <Money
            cents={question.valor}
            fontSize={18}
            color="$textSecondary"
            textDecorationLine="line-through"
          />
        )}
        <Money cents={newValue ?? question.valor} fontSize={32} fontWeight="600" color="$text" />
      </XStack>
      <Text fontSize={14.5} fontWeight="600" color="$text" marginTop={4}>
        {question.descricao}
      </Text>
      <Text fontSize={12.5} color="$textTertiary">
        {dayLabel(question.dataCompra)} · {question.cartaoNome}
      </Text>
      <Text fontSize={14.5} lineHeight={22} color="$textSecondary" marginTop={20}>
        {question.tipo === 'SUMIU'
          ? `O banco deixou de mostrar esta compra há ${plural(question.dias, 'dia', 'dias')}. Ela pode ter sido cancelada.`
          : `${newDate ? `No banco, a data é ${dayLabel(newDate)}, o que muda a fatura dela. ` : ''}Esta compra foi cadastrada ou alterada por você, então o app não mudou nada sozinho.`}
      </Text>
      <YStack gap={10} marginTop="auto" paddingTop={24}>
        <PrimaryButton
          onPress={() => (changed ? onChange(true) : onKeep())}
          disabled={busy}
          color="white"
          fontWeight="700"
          borderRadius={999}
        >
          {!changed
            ? 'Manter a compra'
            : newValue === null
              ? 'Usar a data do banco'
              : `Usar ${formatBRL(newValue)}`}
        </PrimaryButton>
        {changed ? (
          <SecondaryButton onPress={() => onChange(false)} disabled={busy}>
            {newValue === null ? 'Manter a data atual' : `Manter ${formatBRL(question.valor)}`}
          </SecondaryButton>
        ) : (
          <SecondaryButton tone="danger" onPress={onRemove} disabled={busy}>
            Remover do app
          </SecondaryButton>
        )}
      </YStack>
    </ScrollView>
  );
}

const MIN_PATTERN_LENGTH = 4;

function LearnStep({
  offer,
  busy,
  onLearn,
  onSkip,
}: {
  offer: LearnOffer;
  busy: boolean;
  onLearn: (texto: string) => void;
  onSkip: () => void;
}) {
  const [texto, setTexto] = useState(offer.texto);
  const [antigas, setAntigas] = useState(0);
  const keyboardHeight = useKeyboardHeight();
  const valid = texto.trim().length >= MIN_PATTERN_LENGTH;

  useEffect(() => {
    let current = true;
    countPurchasesForPattern(texto).then((total) => {
      if (current) setAntigas(total);
    });
    return () => {
      current = false;
    };
  }, [texto]);

  return (
    <ScrollView
      contentContainerStyle={{
        padding: 20,
        paddingTop: HEADER_CONTENT_TOP,
        paddingBottom: 20 + keyboardHeight,
        flexGrow: 1,
      }}
      keyboardShouldPersistTaps="handled"
    >
      <Text fontFamily="$heading" fontSize={20} fontWeight="600" color="$text">
        Reconhecer da próxima vez?
      </Text>
      <Text fontSize={13} color="$textSecondary" marginTop={6}>
        Compras com este texto vão entrar como {offer.estabelecimentoNome}.
      </Text>
      <Text fontSize={13} fontWeight="600" color="$textSecondary" marginTop={22} marginBottom={8}>
        Texto que o banco usa
      </Text>
      <AppInput
        value={texto}
        onChangeText={setTexto}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel="Texto que o banco usa"
      />
      <Text fontSize={12.5} color="$textTertiary" marginTop={10}>
        {!valid
          ? `Use pelo menos ${MIN_PATTERN_LENGTH} letras, para não reconhecer lojas erradas.`
          : antigas === 0
            ? 'Nenhuma compra antiga será alterada.'
            : antigas === 1
              ? '1 compra antiga sem estabelecimento também será associada.'
              : `${antigas} compras antigas sem estabelecimento também serão associadas.`}
      </Text>
      <YStack gap={10} marginTop="auto" paddingTop={24}>
        <PrimaryButton
          onPress={() => onLearn(texto.trim())}
          disabled={busy || !valid}
          opacity={valid ? 1 : 0.5}
          color="white"
          fontWeight="700"
          borderRadius={999}
        >
          Reconhecer
        </PrimaryButton>
        <SecondaryButton tone="plain" onPress={onSkip} disabled={busy}>
          Agora não
        </SecondaryButton>
      </YStack>
    </ScrollView>
  );
}

/** Feature 004: um lançamento em dúvida por vez. Nada aqui entrou em fatura ou saldo ainda. */
export default function RevisarScreen() {
  const { items, questions, loading, resolvidos, refresh, advance } = useReviewItems();
  const [offer, setOffer] = useState<LearnOffer | null>(null);
  const [busy, setBusy] = useState(false);
  const item = items[0] as ReviewItem | undefined;
  const question = questions[0] as BankQuestion | undefined;

  /** Um toque por vez; se algo mudou por baixo, mostra o motivo e recarrega as opções. */
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      Alert.alert('Não foi possível concluir', (error as Error).message);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const total = resolvidos + items.length + questions.length;
  const position = `${resolvidos + 1} de ${total}`;

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <ScreenHeader title="Revisar" aside={item || question ? position : undefined} />
      {loading ? (
        <ActivityIndicator style={{ marginTop: 24 }} />
      ) : offer ? (
        <LearnStep
          offer={offer}
          busy={busy}
          onLearn={(texto) =>
            run(async () => {
              await addPattern(offer.estabelecimentoId, texto);
              setOffer(null);
              await advance();
            })
          }
          onSkip={() =>
            run(async () => {
              setOffer(null);
              await advance();
            })
          }
        />
      ) : item ? (
        <ReviewStep
          key={item.entry.id}
          item={item}
          busy={busy}
          onSame={(option, usarValorDaFatura) =>
            run(async () => {
              await resolveAsSame(item.entry.id, option.compraId, option.numeroParcela, {
                usarValorDaFatura,
              });
              const learn = await getLearnOffer(item.entry.id);
              if (learn) setOffer(learn);
              else await advance();
            })
          }
          onDifferent={() =>
            run(async () => {
              await resolveAsDifferent(item.entry.id);
              await advance();
            })
          }
          onIgnore={() =>
            run(async () => {
              await ignoreEntry(item.entry.id);
              await advance();
            })
          }
        />
      ) : question ? (
        <BankQuestionStep
          key={question.entryId}
          question={question}
          busy={busy}
          onChange={(usarDoBanco) =>
            run(async () => {
              await answerBankChange(question.entryId, usarDoBanco);
              await advance();
            })
          }
          onKeep={() =>
            run(async () => {
              await keepMissingPurchase(question.compraId);
              await advance();
            })
          }
          onRemove={() =>
            run(async () => {
              await deletePurchase(question.compraId);
              await advance();
            })
          }
        />
      ) : (
        <EmptyState
          title="Tudo revisado"
          message="Novas dúvidas aparecem aqui depois de uma importação ou sincronização."
        />
      )}
    </Screen>
  );
}
