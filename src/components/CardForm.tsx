import { zodResolver } from '@hookform/resolvers/zod';
import { Check } from 'lucide-react-native';
import { ActivityIndicator } from 'react-native';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { ScrollView, Text, XStack, YStack } from 'tamagui';

import { AppInput } from '@/components/AppInput';
import { CardAvatar } from '@/components/CardAvatar';
import { CardPlate, cardPlateColors } from '@/components/CardPlate';
import { LogoLookupStatus } from '@/components/LogoLookupStatus';
import { PrimaryButton } from '@/components/PrimaryButton';
import { SegmentedControl } from '@/components/SegmentedControl';
import {
  CARD_BRAND_PRESETS,
  CARD_COLOR_OPTIONS,
  readableTextColor,
} from '@/domain/cards/cardBranding';
import { useLogoPreview } from '@/hooks/useLogoPreview';
import {
  type CardInput,
  cardInputSchema,
  fetchAndCacheCardLogo,
  markCardLogoPending,
  saveCardLogo,
} from '@/repositories/cardsRepository';
import { normalizeDomain } from '@/repositories/logoStore';
import { colors } from '@/theme/colors';

type Props = {
  /** Ausente em "Novo cartão"; preenchido em "Editar cartão". */
  initialValues?: CardInput;
  /** Logotipo já salvo do cartão (Editar cartão). */
  initialLogoUri?: string | null;
  submitLabel: string;
  /** Cria/atualiza o cartão e devolve o id dele (para salvar o logotipo). */
  onSubmit: (data: CardInput) => Promise<string>;
  onSaved: () => void;
};

/** Prévia do cartão no topo do formulário — muda conforme nome, logotipo e cor. */
function PlatePreview({
  nome,
  cor,
  logoUri,
  loading,
}: {
  nome: string;
  cor: string | null;
  logoUri: string | null;
  loading: boolean;
}) {
  const { foreground } = cardPlateColors(cor);
  return (
    <CardPlate cor={cor} minHeight={118}>
      <XStack alignItems="center" justifyContent="space-between">
        {loading ? (
          <YStack width={34} height={34} alignItems="center" justifyContent="center">
            <ActivityIndicator color={foreground} />
          </YStack>
        ) : (
          <CardAvatar card={{ logoCachePath: logoUri, cor }} size={34} ring />
        )}
        <XStack width={30} height={22} borderRadius={5} backgroundColor="#D9C48A" />
      </XStack>
      <Text fontSize={15} fontWeight="700" color={foreground} numberOfLines={1}>
        {nome.trim() || 'Nome do cartão'}
      </Text>
    </CardPlate>
  );
}

/** Campos compartilhados de "Novo cartão" e "Editar cartão". */
export function CardForm({ initialValues, initialLogoUri, submitLabel, onSubmit, onSaved }: Props) {
  const {
    control,
    handleSubmit,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<CardInput>({
    resolver: zodResolver(cardInputSchema),
    defaultValues: initialValues ?? {
      nome: '',
      diaFechamento: undefined,
      diaVencimento: undefined,
      compraNoFechamentoVaiParaProxima: true,
      dominio: null,
      cor: null,
    },
  });

  const nome = useWatch({ control, name: 'nome' }) ?? '';
  const dominio = useWatch({ control, name: 'dominio' }) ?? '';
  const cor = useWatch({ control, name: 'cor' }) ?? null;

  const { logo, persist } = useLogoPreview(dominio, true, {
    dominio: initialValues?.dominio ?? null,
    uri: initialLogoUri ?? null,
  });
  const logoUri = logo.status === 'found' ? logo.uri : null;
  const host = normalizeDomain(dominio);

  const submit = handleSubmit(async (data) => {
    const cardId = await onSubmit({
      ...data,
      dominio: normalizeDomain(data.dominio ?? '') || null,
    });
    await persist({
      save: (previewUri) => saveCardLogo(cardId, previewUri),
      markPending: () => markCardLogoPending(cardId),
      fetchInBackground: (lookupHost) => fetchAndCacheCardLogo(cardId, lookupHost),
    });
    onSaved();
  });

  return (
    <YStack gap="$4">
      <PlatePreview nome={nome} cor={cor} logoUri={logoUri} loading={logo.status === 'loading'} />

      <YStack gap="$2">
        <Text fontSize={13} color="$textSecondary">
          Nome
        </Text>
        <Controller
          control={control}
          name="nome"
          render={({ field, fieldState }) => (
            <AppInput
              value={field.value}
              onChangeText={field.onChange}
              placeholder="Ex.: Nubank"
              error={Boolean(fieldState.error)}
            />
          )}
        />
        {errors.nome && (
          <Text fontSize={12} color="$error">
            Informe um nome para o cartão
          </Text>
        )}
      </YStack>

      <YStack gap="$2">
        <XStack justifyContent="space-between">
          <Text fontSize={13} color="$textSecondary">
            Banco ou emissor
          </Text>
          <Text fontSize={12} color="$textTertiary">
            opcional
          </Text>
        </XStack>
        {/* Borda a borda (as telas de cartão têm padding 20): sem cortar os chips. */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          marginHorizontal={-20}
          contentContainerStyle={{ paddingHorizontal: 20 }}
        >
          <XStack gap="$2">
            {CARD_BRAND_PRESETS.map((preset) => {
              const active = host === preset.dominio;
              return (
                <XStack
                  key={preset.dominio}
                  alignItems="center"
                  gap="$2"
                  paddingVertical={8}
                  paddingHorizontal={12}
                  borderRadius={999}
                  borderWidth={1}
                  borderColor={active ? '$primaryLight' : '$border'}
                  backgroundColor={active ? '$primaryLight' : '$surface'}
                  pressStyle={{ opacity: 0.6, scale: 0.96 }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setValue('dominio', preset.dominio);
                    setValue('cor', preset.cor);
                    if (!getValues('nome').trim()) setValue('nome', preset.nome);
                  }}
                >
                  <XStack width={12} height={12} borderRadius={6} backgroundColor={preset.cor} />
                  <Text
                    fontSize={12.5}
                    fontWeight="600"
                    color={active ? '$primaryDark' : '$textSecondary'}
                  >
                    {preset.nome}
                  </Text>
                </XStack>
              );
            })}
          </XStack>
        </ScrollView>
        <Controller
          control={control}
          name="dominio"
          render={({ field }) => (
            <AppInput
              value={field.value ?? ''}
              onChangeText={field.onChange}
              placeholder="Ex.: nubank.com.br"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
          )}
        />
        <Text fontSize={12} color="$textTertiary">
          Site do banco, usado para buscar o logotipo uma única vez.
        </Text>
        <LogoLookupStatus
          logo={logo}
          notFoundMessage="Nenhum logotipo encontrado para este domínio. O cartão vai usar a cor escolhida."
          renderAvatar={(uri) => <CardAvatar card={{ logoCachePath: uri, cor }} size={44} />}
        />
      </YStack>

      <YStack gap="$2">
        <Text fontSize={13} color="$textSecondary">
          Cor do cartão
        </Text>
        <XStack flexWrap="wrap" gap={4}>
          {[null, ...CARD_COLOR_OPTIONS].map((option) => {
            const selected = option === cor;
            return (
              <XStack
                key={option ?? 'padrao'}
                width={42}
                height={42}
                borderRadius={21}
                borderWidth={2}
                borderColor={selected ? '$text' : 'transparent'}
                alignItems="center"
                justifyContent="center"
                pressStyle={{ scale: 0.92 }}
                accessibilityRole="radio"
                accessibilityLabel={option ? `Cor ${option}` : 'Cor padrão do app'}
                accessibilityState={{ selected }}
                onPress={() => setValue('cor', option)}
              >
                <XStack
                  width={32}
                  height={32}
                  borderRadius={16}
                  alignItems="center"
                  justifyContent="center"
                  backgroundColor={option ?? '$surface'}
                  borderWidth={option ? 0 : 1}
                  borderColor="$border"
                >
                  {selected ? (
                    <Check
                      size={16}
                      strokeWidth={3}
                      color={option ? readableTextColor(option) : colors.text}
                    />
                  ) : (
                    !option && (
                      <Text fontSize={12} fontWeight="700" color="$textTertiary">
                        —
                      </Text>
                    )
                  )}
                </XStack>
              </XStack>
            );
          })}
        </XStack>
      </YStack>

      <YStack gap="$2">
        <Text fontSize={13} color="$textSecondary">
          Dia de fechamento
        </Text>
        <Controller
          control={control}
          name="diaFechamento"
          render={({ field, fieldState }) => (
            <AppInput
              value={field.value === undefined ? '' : String(field.value)}
              onChangeText={(text) =>
                field.onChange(text === '' ? undefined : Number(text.replace(/\D/g, '')))
              }
              placeholder="Ex.: 10"
              keyboardType="number-pad"
              error={Boolean(fieldState.error)}
            />
          )}
        />
        {errors.diaFechamento && (
          <Text fontSize={12} color="$error">
            Informe um dia entre 1 e 31
          </Text>
        )}
      </YStack>

      <YStack gap="$2">
        <Text fontSize={13} color="$textSecondary">
          Compras feitas no dia do fechamento vão para
        </Text>
        <Controller
          control={control}
          name="compraNoFechamentoVaiParaProxima"
          render={({ field }) => (
            <SegmentedControl
              options={[
                { value: 'PROXIMA', label: 'Próxima fatura' },
                { value: 'ATUAL', label: 'Fatura atual' },
              ]}
              value={field.value ? 'PROXIMA' : 'ATUAL'}
              onChange={(next) => field.onChange(next === 'PROXIMA')}
            />
          )}
        />
        <Text fontSize={12} color="$textTertiary">
          Ex.: o Nubank fecha à meia-noite (próxima fatura); o Mercado Pago, só no fim do dia
          (fatura atual).
        </Text>
      </YStack>

      <YStack gap="$2">
        <Text fontSize={13} color="$textSecondary">
          Dia de vencimento
        </Text>
        <Controller
          control={control}
          name="diaVencimento"
          render={({ field, fieldState }) => (
            <AppInput
              value={field.value === undefined ? '' : String(field.value)}
              onChangeText={(text) =>
                field.onChange(text === '' ? undefined : Number(text.replace(/\D/g, '')))
              }
              placeholder="Ex.: 17"
              keyboardType="number-pad"
              error={Boolean(fieldState.error)}
            />
          )}
        />
        {errors.diaVencimento && (
          <Text fontSize={12} color="$error">
            Informe um dia entre 1 e 31
          </Text>
        )}
      </YStack>

      <PrimaryButton
        onPress={() => submit()}
        disabled={isSubmitting}
        color="white"
        fontWeight="700"
        borderRadius={999}
      >
        {submitLabel}
      </PrimaryButton>
    </YStack>
  );
}
