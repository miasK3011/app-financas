import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as LucideIcons from 'lucide-react-native';
import { ChevronLeft, Trash2 } from 'lucide-react-native';
import type { ComponentType } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { Button, ScrollView, Text, XStack, YStack } from 'tamagui';

import { AppInput } from '@/components/AppInput';
import { CategoryChips } from '@/components/CategoryChips';
import { FormCard } from '@/components/FormCard';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Screen } from '@/components/Screen';
import { TransactionAvatar } from '@/components/TransactionAvatar';
import { CATEGORY_ICON_OPTIONS, getIconColors } from '@/domain/shared/categoryIcons';
import { type Category, listCategories } from '@/repositories/categoriesRepository';
import {
  addPattern,
  createEstablishment,
  deletePattern,
  discardLogoPreview,
  downloadLogoPreview,
  fetchAndCacheLogo,
  getEstablishment,
  isLogoLookupAvailable,
  listPatternsForEstablishment,
  normalizeDomain,
  type RecognitionPattern,
  saveEstablishmentLogo,
  updateEstablishment,
} from '@/repositories/establishmentsRepository';

type IconProps = { size?: number; color?: string };
const icons = LucideIcons as unknown as Record<string, ComponentType<IconProps>>;

const LOGO_LOOKUP_DEBOUNCE_MS = 700;

/**
 * Logotipo mostrado na tela para o domínio digitado. `saved` = é o
 * logotipo já gravado no Estabelecimento (nunca apagado como preview).
 */
type LogoState =
  | { status: 'idle' }
  | { status: 'loading'; host: string }
  | { status: 'found'; host: string; uri: string; saved: boolean }
  | { status: 'notFound' | 'error'; host: string };

function LogoPreview({ logo, iconeRespaldo }: { logo: LogoState; iconeRespaldo: string }) {
  if (logo.status === 'idle') return null;

  const message = {
    loading: 'Buscando logotipo…',
    found: 'Logotipo encontrado',
    notFound: 'Nenhum logotipo encontrado para este domínio — será usado o ícone de respaldo.',
    error: 'Não foi possível buscar o logotipo agora. Confira a conexão.',
  }[logo.status];

  return (
    <XStack alignItems="center" gap="$3">
      {logo.status === 'loading' ? (
        <YStack width={44} height={44} alignItems="center" justifyContent="center">
          <ActivityIndicator />
        </YStack>
      ) : (
        <TransactionAvatar
          size={44}
          estabelecimento={{
            logoCachePath: logo.status === 'found' ? logo.uri : null,
            iconeRespaldo,
          }}
        />
      )}
      <Text flex={1} fontSize={12.5} color={logo.status === 'found' ? '$text' : '$textTertiary'}>
        {message}
      </Text>
    </XStack>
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
  const { establishmentId } = useLocalSearchParams<{ establishmentId: string }>();
  const isNew = establishmentId === 'novo';

  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [nomeExibicao, setNomeExibicao] = useState('');
  const [iconeRespaldo, setIconeRespaldo] = useState<string>(CATEGORY_ICON_OPTIONS[0]);
  const [dominio, setDominio] = useState('');
  const [categoriaId, setCategoriaId] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [patterns, setPatterns] = useState<RecognitionPattern[]>([]);
  const [newPatternText, setNewPatternText] = useState('');
  const [savedId, setSavedId] = useState<string | null>(isNew ? null : establishmentId);
  const [logo, setLogo] = useState<LogoState>({ status: 'idle' });
  // Último logo exibido, pra descartar o arquivo de preview ao sair da tela.
  const logoRef = useRef(logo);
  // Domínio cujo logotipo já está na tela (ou sendo buscado) — ver efeito de busca abaixo.
  const requestedHostRef = useRef<string | null>('');
  useEffect(() => {
    logoRef.current = logo;
  }, [logo]);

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
          const savedHost = normalizeDomain(establishment.dominio ?? '');
          if (savedHost && establishment.logoCachePath) {
            requestedHostRef.current = savedHost;
            setLogo({
              status: 'found',
              host: savedHost,
              uri: establishment.logoCachePath,
              saved: true,
            });
          }
        }
        setPatterns(patternList);
        setLoading(false);
      });
    }, [isNew, establishmentId]),
  );

  // Busca o logotipo enquanto o domínio é digitado (com debounce), sem
  // buscar de novo um domínio que já está na tela (`requestedHostRef`).
  const host = normalizeDomain(dominio);
  useEffect(() => {
    if (!isLogoLookupAvailable || loading || host === requestedHostRef.current) return;
    requestedHostRef.current = host;
    const previous = logoRef.current;
    if (previous.status === 'found' && !previous.saved) discardLogoPreview(previous.uri);
    if (!host) {
      setLogo({ status: 'idle' });
      return;
    }

    let done = false;
    let cancelled = false;
    setLogo({ status: 'loading', host });
    const timer = setTimeout(async () => {
      const result = await downloadLogoPreview(host);
      done = true;
      if (cancelled) {
        if (result.status === 'found') discardLogoPreview(result.uri);
        return;
      }
      setLogo(
        result.status === 'found'
          ? { status: 'found', host, uri: result.uri, saved: false }
          : { status: result.status, host },
      );
    }, LOGO_LOOKUP_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      // Busca interrompida: permite que a próxima execução busque de novo.
      if (!done) requestedHostRef.current = null;
    };
  }, [host, loading]);

  useEffect(
    () => () => {
      const last = logoRef.current;
      if (last.status === 'found' && !last.saved) discardLogoPreview(last.uri);
    },
    [],
  );

  /**
   * Aplica ao Estabelecimento o logotipo que está na tela: o preview
   * baixado, nenhum (domínio vazio ou sem logotipo) ou — se o usuário
   * salvou antes da busca terminar — busca em segundo plano.
   */
  const persistLogo = async (id: string) => {
    if (logo.status === 'loading') {
      fetchAndCacheLogo(id, logo.host).catch(() => {});
      return;
    }
    if (logo.status === 'found') {
      if (logo.saved) return;
      const uri = await saveEstablishmentLogo(id, logo.uri);
      if (uri) setLogo({ ...logo, uri, saved: true });
      return;
    }
    // Erro de rede: mantém o que já estava salvo.
    if (logo.status === 'error') return;
    await saveEstablishmentLogo(id, null);
  };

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
      <XStack alignItems="center" justifyContent="space-between" padding={20} paddingBottom={0}>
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
      </XStack>

      <ScrollView contentContainerStyle={{ padding: 20, gap: 18 }}>
        <YStack gap="$2">
          <Text fontSize={13} color="$textSecondary">
            Nome
          </Text>
          <AppInput value={nomeExibicao} onChangeText={setNomeExibicao} placeholder="Ex.: iFood" />
        </YStack>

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
