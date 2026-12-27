import { useFocusEffect, useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Modal } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView, Text, View, XStack, YStack } from 'tamagui';

import { Money } from '@/components/Money';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Screen } from '@/components/Screen';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SecondaryButton } from '@/components/SecondaryButton';
import type { UndoReason } from '@/domain/reconciliation/planUndo';
import { dayLabel, plural } from '@/domain/shared/dateLabel';
import {
  type ImportBatch,
  listImportBatches,
  previewUndo,
  undoImport,
  type UndoMode,
  type UndoPreview,
} from '@/repositories/externalEntriesRepository';
import { colors } from '@/theme/colors';

const REASON_LABEL: Record<UndoReason, string> = {
  EDITADA: 'Editada por você',
  DIVIDIDA: 'Dividida com alguém',
  REEMBOLSO: 'Tem reembolso',
  USADA_EM_OUTRA_IMPORTACAO: 'Também está em outra importação',
};

function countsLabel({ novas, reconhecidas, emDuvida }: ImportBatch): string {
  return [
    plural(novas, 'nova', 'novas'),
    reconhecidas > 0 && `${reconhecidas} já no app`,
    emDuvida > 0 && `${emDuvida} em dúvida`,
  ]
    .filter(Boolean)
    .join(', ');
}

type Undoing = { batch: ImportBatch; preview: UndoPreview };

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
  const insets = useSafeAreaInsets();
  const { batch, preview } = undoing;
  const { alteradas } = preview;
  const untouched = preview.plan.remover.length;
  const total = untouched + alteradas.length;

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View flex={1} justifyContent="flex-end" backgroundColor="rgba(20,20,22,0.42)">
        <View flex={1} onPress={onClose} accessibilityLabel="Cancelar" />
        <YStack
          backgroundColor="$surface"
          borderTopLeftRadius={24}
          borderTopRightRadius={24}
          padding={20}
          paddingTop={24}
          paddingBottom={20 + insets.bottom}
          maxHeight="85%"
        >
          <Text fontFamily="$heading" fontSize={20} fontWeight="600" color="$text">
            Desfazer esta importação?
          </Text>
          <Text fontSize={13} color="$textSecondary" marginTop={6} lineHeight={19}>
            {batch.nomeArquivo}.{' '}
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
              <SecondaryButton
                tone="danger"
                onPress={() => onConfirm('REMOVER_TUDO')}
                disabled={busy}
              >
                {total === 1 ? 'Remover a compra' : `Remover todas as ${total}`}
              </SecondaryButton>
            )}
            <SecondaryButton tone="plain" onPress={onClose} disabled={busy}>
              Cancelar
            </SecondaryButton>
          </YStack>
        </YStack>
      </View>
    </Modal>
  );
}

/** Feature 004: histórico de importações, com desfazer (FR-013). */
export default function ImportacoesScreen() {
  const router = useRouter();
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [undoing, setUndoing] = useState<Undoing | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setBatches(await listImportBatches());
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  const confirm = async (mode: UndoMode) => {
    if (!undoing || busy) return;
    setBusy(true);
    try {
      await undoImport(undoing.batch.id, mode);
      setUndoing(null);
      await refresh();
    } catch (error) {
      Alert.alert('Não foi possível desfazer', (error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <ScreenHeader title="Importações" />
      <ScrollView contentContainerStyle={{ padding: 20 }}>
        {loading ? (
          <ActivityIndicator style={{ marginTop: 24 }} />
        ) : batches.length === 0 ? (
          <Text fontSize={13} color="$textSecondary" paddingVertical={14}>
            Nenhuma importação ainda.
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
                  {batch.nomeArquivo}
                </Text>
                <Text fontSize={12.5} color="$textTertiary">
                  {batch.cartaoNome} · {dayLabel(batch.importadoEm)}
                </Text>
                <Text fontSize={12.5} color="$textTertiary">
                  {countsLabel(batch)}
                </Text>
              </YStack>
              <SecondaryButton
                size="$3"
                fontSize={13}
                onPress={async () => setUndoing({ batch, preview: await previewUndo(batch.id) })}
              >
                Desfazer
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
