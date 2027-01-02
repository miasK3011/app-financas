import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as LucideIcons from 'lucide-react-native';
import { ChevronLeft, Trash2 } from 'lucide-react-native';
import type { ComponentType } from 'react';
import { useCallback, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { Button, ScrollView, Text, XStack, YStack } from 'tamagui';

import { AppInput } from '@/components/AppInput';
import { CategoryChips } from '@/components/CategoryChips';
import { FormCard } from '@/components/FormCard';
import { LogoLookupStatus } from '@/components/LogoLookupStatus';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Screen } from '@/components/Screen';
import { HeaderBar } from '@/components/ScreenHeader';
import { HEADER_CONTENT_TOP } from '@/components/headerLayout';
import { TransactionAvatar } from '@/components/TransactionAvatar';
import { CATEGORY_ICON_OPTIONS, getIconColors } from '@/domain/shared/categoryIcons';
import { type LogoState, useLogoPreview } from '@/hooks/useLogoPreview';
import { type Category, listCategories } from '@/repositories/categoriesRepository';
import {
  addPattern,
  createEstablishment,
  deletePattern,
  fetchAndCacheLogo,
  getEstablishment,
  listPatternsForEstablishment,
  markEstablishmentLogoPending,
  type RecognitionPattern,
  saveEstablishmentLogo,
  updateEstablishment,
} from '@/repositories/establishmentsRepository';

type IconProps = { size?: number; color?: string };
const icons = LucideIcons as unknown as Record<string, ComponentType<IconProps>>;

function LogoPreview({ logo, iconeRespaldo }: { logo: LogoState; iconeRespaldo: string }) {
  return (
    <LogoLookupStatus
      logo={logo}
      notFoundMessage="Nenhum logotipo encontrado para este domínio — será usado o ícone de respaldo."
      renderAvatar={(uri) => (
        <TransactionAvatar size={44} estabelecimento={{ logoCachePath: uri, iconeRespaldo }} />
      )}
    />
  );
}

/**
 * T119: reutilizada para criar (`establishmentId === 'novo'`) e editar
 * um Estabelecimento existente. Padrões só podem ser adicionados/
 * removidos depois de o Estabelecimento existir (após o primeiro
 * salvamento no modo criação).
 */
export default function EstabelecimentoDetalheScreen() {
  const router = useRouter();
  // `nome` e `padrao` vêm da sugestão ao importar (feature 004).
  const {
    establishmentId = 'novo',
    nome = '',
    padrao = '',
  } = useLocalSearchParams<{ establishmentId?: string; nome?: string; padrao?: string }>();
  const isNew = establishmentId === 'novo';

  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [nomeExibicao, setNomeExibicao] = useState(nome);
  const [suggestedPattern, setSuggestedPattern] = useState(padrao);
  const [iconeRespaldo, setIconeRespaldo] = useState<string>(CATEGORY_ICON_OPTIONS[0]);
  const [dominio, setDominio] = useState('');
  const [categoriaId, setCategoriaId] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [patterns, setPatterns] = useState<RecognitionPattern[]>([]);
  const [newPatternText, setNewPatternText] = useState('');
  const [savedId, setSavedId] = useState<string | null>(isNew ? null : establishmentId);
  const { logo, showSaved, persist } = useLogoPreview(dominio, !loading);

  useFocusEffect(
    useCallback(() => {
      listCategories().then(setCategories);
      if (isNew) return;
      setLoading(true);
      Promise.all([
        getEstablishment(establishmentId),
        listPatternsForEstablishment(establishmentId),
      ]).then(([establishment, patternList]) => {
        if (establishment) {
          setNomeExibicao(establishment.nomeExibicao);
          setIconeRespaldo(establishment.iconeRespaldo);
          setDominio(establishment.dominio ?? '');
          setCategoriaId(establishment.categoriaId);
          // Com logotipo salvo, só o exibe; com domínio e SEM logotipo
          // (ex.: domínios .br antes da correção), a tela busca de novo.
          showSaved(establishment.dominio, establishment.logoCachePath);
        }
        setPatterns(patternList);
        setLoading(false);
      });
    }, [isNew, establishmentId, showSaved]),
  );

  /** Aplica ao Estabelecimento o logotipo que está na tela (ver `useLogoPreview`). */
  const persistLogo = (id: string) =>
    persist({
      save: (previewUri) => saveEstablishmentLogo(id, previewUri),
      markPending: () => markEstablishmentLogoPending(id),
      fetchInBackground: (host) => fetchAndCacheLogo(id, host),
    });

  const canSave = nomeExibicao.trim().length > 0;

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);

    if (savedId) {
      await updateEstablishment(savedId, {
        nomeExibicao: nomeExibicao.trim(),
        iconeRespaldo,
        dominio: dominio.trim() || null,
        categoriaId,
      });
      await persistLogo(savedId);
      setSaving(false);
      router.back();
      return;
    }

    const establishment = await createEstablishment({
      nomeExibicao: nomeExibicao.trim(),
      iconeRespaldo,
      dominio: dominio.trim() || undefined,
      categoriaId: categoriaId ?? undefined,
    });
    await persistLogo(establishment.id);
    if (padrao) {
      if (suggestedPattern.trim()) await addPattern(establishment.id, suggestedPattern.trim());
      router.back();
      return;
    }
    // Fica na tela (agora em modo edição) em vez de voltar — assim dá
    // pra adicionar padrões de reconhecimento na sequência, sem
    // precisar reabrir o estabelecimento recém-criado pela lista.
    setSavedId(establishment.id);
    setSaving(false);
  };

  const handleAddPattern = async () => {
    const texto = newPatternText.trim();
    if (!texto || !savedId) return;
    const pattern = await addPattern(savedId, texto);
    setPatterns((current) => [...current, pattern]);
    setNewPatternText('');
  };

  const handleDeletePattern = async (patternId: string) => {
    await deletePattern(patternId);
    setPatterns((current) => current.filter((pattern) => pattern.id !== patternId));
  };

  if (loading) {
    return (
      <Screen>
        <YStack flex={1} alignItems="center" justifyContent="center">
          <ActivityIndicator />
        </YStack>
      </Screen>
    );
  }

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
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
          <Text fontFamily="$heading" fontSize={18} fontWeight="600" color="$text">
            {isNew ? 'Novo estabelecimento' : 'Editar estabelecimento'}
          </Text>
        </XStack>
        <Button
          onPress={handleSave}
          disabled={!canSave || saving}
          opacity={canSave ? 1 : 0.5}
          chromeless
          color="$primary"
          fontWeight="700"
          fontSize={15}
        >
          Salvar
        </Button>
      </HeaderBar>

      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: HEADER_CONTENT_TOP, gap: 18 }}>
        <YStack gap="$2">
          <Text fontSize={13} color="$textSecondary">
            Nome
          </Text>
          <AppInput value={nomeExibicao} onChangeText={setNomeExibicao} placeholder="Ex.: iFood" />
        </YStack>

        {isNew && padrao !== '' && (
          <FormCard title="Texto que o banco usa">
            <Text fontSize={12} color="$textTertiary">
              Compras com este texto, novas e antigas, ganham este estabelecimento.
            </Text>
            <AppInput
              value={suggestedPattern}
              onChangeText={setSuggestedPattern}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </FormCard>
        )}

        <FormCard title="Categoria">
          <Text fontSize={12} color="$textTertiary">
            Compras deste estabelecimento herdam esta categoria quando você não escolhe outra.
          </Text>
          <CategoryChips categories={categories} value={categoriaId} onChange={setCategoriaId} />
        </FormCard>

        <FormCard title="Domínio do site">
          <AppInput
            value={dominio}
            onChangeText={setDominio}
            placeholder="Ex.: ifood.com.br (opcional, para buscar o logotipo)"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          <LogoPreview logo={logo} iconeRespaldo={iconeRespaldo} />
        </FormCard>

        {savedId && (
          <FormCard title="Padrões de reconhecimento">
            <Text fontSize={12} color="$textTertiary">
              Toda compra cuja descrição contenha um destes textos ganha este estabelecimento
              automaticamente.
            </Text>

            {patterns.map((pattern, index) => (
              <XStack
                key={pattern.id}
                paddingVertical={10}
                borderTopWidth={index === 0 ? 0 : 1}
                borderColor="$border"
                justifyContent="space-between"
                alignItems="center"
              >
                <Text fontSize={14} color="$text">
                  {pattern.texto}
                </Text>
                <Button
                  onPress={() => handleDeletePattern(pattern.id)}
                  size="$2"
                  circular
                  chromeless
                  icon={<Trash2 size={16} color="#C74A3C" />}
                />
              </XStack>
            ))}

            <XStack gap="$2" alignItems="center">
              <AppInput
                flex={1}
                value={newPatternText}
                onChangeText={setNewPatternText}
                placeholder="Ex.: IFOOD"
              />
              <PrimaryButton onPress={handleAddPattern} color="white" fontWeight="700">
                Adicionar
              </PrimaryButton>
            </XStack>
          </FormCard>
        )}

        <FormCard title="Ícone de respaldo">
          <XStack flexWrap="wrap" gap="$2">
            {CATEGORY_ICON_OPTIONS.map((iconName) => {
              const Icon = icons[iconName];
              const selected = iconeRespaldo === iconName;
              const { bg, fg } = getIconColors(iconName);
              return (
                <Button
                  key={iconName}
                  onPress={() => setIconeRespaldo(iconName)}
                  width={48}
                  height={48}
                  circular
                  backgroundColor={bg}
                  borderColor={selected ? '$primary' : 'transparent'}
                  borderWidth={2}
                  icon={<Icon size={20} color={fg} />}
                />
              );
            })}
          </XStack>
        </FormCard>
      </ScrollView>
    </Screen>
  );
}
