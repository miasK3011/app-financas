import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert } from 'react-native';
import { ScrollView, Text, XStack, YStack } from 'tamagui';

import { BottomSheet } from '@/components/BottomSheet';
import { Money } from '@/components/Money';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Screen } from '@/components/Screen';
import { HEADER_CONTENT_TOP } from '@/components/headerLayout';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SecondaryButton } from '@/components/SecondaryButton';
import type { UndoReason } from '@/domain/reconciliation/planUndo';
import { describeSyncError } from '@/domain/openFinance/errorMessages';
import { dayLabel, plural } from '@/domain/shared/dateLabel';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import {
  listImportBatches,
  previewUndo,
  undoImport,
  type UndoMode,
  type UndoPreview,
  type UndoSource,
} from '@/repositories/externalEntriesRepository';
import { bringBack, listSyncBatches, undoSync } from '@/repositories/openFinanceRepository';
import { colors } from '@/theme/colors';

const REASON_LABEL: Record<UndoReason, string> = {
  EDITADA: 'Editada por você',
  DIVIDIDA: 'Dividida com alguém',
  REEMBOLSO: 'Tem reembolso',
  USADA_EM_OUTRA_IMPORTACAO: 'Também está em outra importação',
};

/** Um arquivo importado ou uma sincronização com o banco, na mesma lista. */
type HistoryItem = {
  id: string;
  titulo: string;
  cartaoNome: string;
  data: Date;
  origem: UndoSource;
  novas: number;
  reconhecidas: number;
  emDuvida: number;
  desfeita: boolean;
};

async function loadHistory(): Promise<HistoryItem[]> {
  const [imports, syncs] = await Promise.all([listImportBatches(), listSyncBatches()]);
  return [
    ...imports.map((batch) => ({
      ...batch,
      titulo: batch.nomeArquivo,
      data: batch.importadoEm,
      origem: { loteId: batch.id },
      desfeita: false,
    })),
    ...syncs.map((batch) => ({
      ...batch,
      titulo: batch.instituicao,
      data: batch.finalizadaEm,
      origem: { sincronizacaoId: batch.id },
    })),
  ].sort((a, b) => b.data.getTime() - a.data.getTime());
}

function countsLabel({ novas, reconhecidas, emDuvida, desfeita }: HistoryItem): string {
  if (desfeita) return 'Desfeita: não volta sozinha';
  return [
    plural(novas, 'nova', 'novas'),
    reconhecidas > 0 && `${reconhecidas} já no app`,
    emDuvida > 0 && `${emDuvida} em dúvida`,
  ]
    .filter(Boolean)
    .join(', ');
}

type Undoing = { batch: HistoryItem; preview: UndoPreview };

function UndoSheet({
  undoing,
  busy,
  onConfirm,
  onClose,
}: {
  undoing: Undoing;
  busy: boolean;
  onConfirm: (mode: UndoMode) => void;
  onClose: () => void;
}) {
  const { batch, preview } = undoing;
  const { alteradas } = preview;
  const isSync = 'sincronizacaoId' in batch.origem;
  const untouched = preview.plan.remover.length;
  const total = untouched + alteradas.length;

  return (
    <BottomSheet onClose={onClose}>
      <Text fontFamily="$heading" fontSize={20} fontWeight="600" color="$text">
        {isSync ? 'Desfazer esta sincronização?' : 'Desfazer esta importação?'}
      </Text>
      <Text fontSize={13} color="$textSecondary" marginTop={6} lineHeight={19}>
        {batch.titulo}.{' '}
        {untouched === 1
          ? '1 compra sai do app.'
          : `${plural(untouched, 'compra', 'compras')} saem do app.`}{' '}
        As que já existiam continuam como estão.
      </Text>

      {alteradas.length > 0 && (
        <>
          <Text fontSize={15} fontWeight="600" color="$text" marginTop={22}>
            {alteradas.length === 1
              ? 'Esta foi alterada'
              : `Estas ${alteradas.length} foram alteradas`}
          </Text>
          <ScrollView flexGrow={0} flexShrink={1}>
            {alteradas.map((compra, index) => (
              <XStack
                key={compra.compraId}
                alignItems="center"
                gap="$3"
                paddingVertical={14}
                borderTopWidth={index === 0 ? 0 : 1}
                borderColor="$border"
              >
                <YStack flex={1}>
                  <Text fontSize={14.5} fontWeight="600" color="$text">
                    {compra.descricao}
                  </Text>
                  <Text fontSize={12.5} color="$textTertiary">
                    {compra.motivos.map((motivo) => REASON_LABEL[motivo]).join(' · ')}
                  </Text>
                </YStack>
                <Money cents={compra.valor} fontSize={14.5} fontWeight="600" color="$text" />
              </XStack>
            ))}
          </ScrollView>
        </>
      )}

      <YStack gap={10} marginTop={20}>
        <PrimaryButton
          onPress={() => onConfirm('MANTER_ALTERADAS')}
          disabled={busy}
          color="white"
          fontWeight="700"
          borderRadius={999}
        >
          {alteradas.length === 0
            ? 'Desfazer'
            : alteradas.length === 1
              ? 'Desfazer e manter essa'
              : `Desfazer e manter essas ${alteradas.length}`}
        </PrimaryButton>
        {alteradas.length > 0 && (
          <SecondaryButton tone="danger" onPress={() => onConfirm('REMOVER_TUDO')} disabled={busy}>
            {total === 1 ? 'Remover a compra' : `Remover todas as ${total}`}
          </SecondaryButton>
        )}
        <SecondaryButton tone="plain" onPress={onClose} disabled={busy}>
          Cancelar
        </SecondaryButton>
      </YStack>
    </BottomSheet>
  );
}

/** Histórico de importações e sincronizações, com desfazer (FR-013, FR-043). */
export default function ImportacoesScreen() {
  const router = useRouter();
  const [batches, setBatches] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [undoing, setUndoing] = useState<Undoing | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setBatches(await loadHistory());
    setLoading(false);
  }, []);

  useRefreshOnFocus(refresh);

  const confirm = async (mode: UndoMode) => {
    if (!undoing || busy) return;
    setBusy(true);
    try {
      const { origem } = undoing.batch;
      if ('loteId' in origem) await undoImport(origem.loteId, mode);
      else await undoSync(origem.sincronizacaoId, mode);
      setUndoing(null);
      await refresh();
    } catch (error) {
      Alert.alert('Não foi possível desfazer', (error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const restore = async (sincronizacaoId: string) => {
    setBusy(true);
    try {
      const summary = await bringBack(sincronizacaoId);
      const [code] = summary?.erros ?? [];
      if (code) {
        const { titulo, comoResolver } = describeSyncError(code);
        Alert.alert(titulo, `${comoResolver} As compras voltam na próxima sincronização.`);
      }
      await refresh();
    } catch (error) {
      Alert.alert('Não foi possível trazer de novo', (error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <ScreenHeader title="Importações" />
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: HEADER_CONTENT_TOP }}>
        {loading ? (
          <ActivityIndicator style={{ marginTop: 24 }} />
        ) : batches.length === 0 ? (
          <Text fontSize={13} color="$textSecondary" paddingVertical={14}>
            Nenhuma importação ou sincronização ainda.
          </Text>
        ) : (
          batches.map((batch, index) => (
            <XStack
              key={batch.id}
              alignItems="center"
              gap="$3"
              paddingVertical={14}
              borderTopWidth={index === 0 ? 0 : 1}
              borderColor="$border"
            >
              <YStack flex={1} gap={2}>
                <Text fontSize={14.5} fontWeight="600" color="$text" numberOfLines={1}>
                  {batch.titulo}
                </Text>
                <Text fontSize={12.5} color="$textTertiary">
                  {batch.cartaoNome} · {dayLabel(batch.data)}
                </Text>
                <Text fontSize={12.5} color="$textTertiary">
                  {countsLabel(batch)}
                </Text>
              </YStack>
              <SecondaryButton
                size="$3"
                fontSize={13}
                disabled={busy}
                onPress={async () => {
                  if (batch.desfeita) await restore(batch.id);
                  else setUndoing({ batch, preview: await previewUndo(batch.origem) });
                }}
              >
                {batch.desfeita ? 'Trazer de novo' : 'Desfazer'}
              </SecondaryButton>
            </XStack>
          ))
        )}

        {!loading && (
          <XStack
            alignItems="center"
            gap="$3"
            paddingVertical={14}
            marginTop={20}
            borderTopWidth={1}
            borderColor="$border"
            pressStyle={{ opacity: 0.6 }}
            accessibilityRole="button"
            onPress={() => router.push('/conciliacao/duplicatas')}
          >
            <YStack flex={1}>
              <Text fontSize={14.5} fontWeight="600" color="$text">
                Possíveis duplicatas
              </Text>
              <Text fontSize={12.5} color="$textTertiary">
                Compras antigas que podem estar repetidas
              </Text>
            </YStack>
            <ChevronRight size={16} color={colors.textTertiary} />
          </XStack>
        )}
      </ScrollView>

      {undoing && (
        <UndoSheet
          undoing={undoing}
          busy={busy}
          onConfirm={confirm}
          onClose={() => !busy && setUndoing(null)}
        />
      )}
    </Screen>
  );
}
