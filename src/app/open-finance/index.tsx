import { format, isSameDay } from 'date-fns';
import { useRouter } from 'expo-router';
import { ChevronRight, Landmark, Plus } from 'lucide-react-native';
import { useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert } from 'react-native';
import { ScrollView, Text, XStack, YStack } from 'tamagui';

import { BottomSheet } from '@/components/BottomSheet';
import { IconAvatar } from '@/components/IconAvatar';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Screen } from '@/components/Screen';
import { HEADER_CONTENT_TOP } from '@/components/headerLayout';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SecondaryButton } from '@/components/SecondaryButton';
import { TextLink } from '@/components/TextLink';
import { describeSyncError, type SyncErrorInfo } from '@/domain/openFinance/errorMessages';
import { dayLabel, plural } from '@/domain/shared/dateLabel';
import { useOpenFinance } from '@/hooks/useOpenFinance';
import {
  type ConnectionOverview,
  disconnect,
  syncAll,
  type SyncSummary,
} from '@/repositories/openFinanceRepository';
import { openLink, PLUGGY_PASSPORT_URL, SERVER_GUIDE_URL } from '@/services/openFinanceLinks';
import { getSyncState, subscribeToSyncState } from '@/services/syncState';
import { colors } from '@/theme/colors';

const REQUIREMENTS = [
  { titulo: 'Uma conta no Pluggy Passport', detalhe: 'É onde você autoriza o banco' },
  {
    titulo: 'Um servidor só seu, na Cloudflare',
    detalhe: 'Guarda a senha da Pluggy fora do celular e não armazena suas compras',
  },
];

function Intro({ onStart }: { onStart: () => void }) {
  return (
    <ScrollView
      contentContainerStyle={{ padding: 20, paddingTop: HEADER_CONTENT_TOP, flexGrow: 1 }}
    >
      <Text fontFamily="$heading" fontSize={24} lineHeight={30} fontWeight="600" color="$text">
        Suas compras do cartão, direto do banco
      </Text>
      <Text fontSize={14.5} lineHeight={22} color="$textSecondary" marginTop={8}>
        O app busca as compras sozinho, reconhece as que você já registrou e pergunta quando tiver
        dúvida.
      </Text>
      <Text fontSize={15} fontWeight="600" color="$text" marginTop={24}>
        O que você precisa
      </Text>
      {REQUIREMENTS.map(({ titulo, detalhe }, index) => (
        <YStack
          key={titulo}
          paddingVertical={14}
          borderTopWidth={index === 0 ? 0 : 1}
          borderColor="$border"
        >
          <Text fontSize={14.5} fontWeight="600" color="$text">
            {titulo}
          </Text>
          <Text fontSize={12.5} color="$textTertiary">
            {detalhe}
          </Text>
        </YStack>
      ))}
      <Text fontSize={12.5} lineHeight={18} color="$textTertiary" marginTop={8}>
        A configuração é feita uma vez, e um computador ajuda. Você pode desligar quando quiser, sem
        perder compras.
      </Text>
      <YStack marginTop="auto" paddingTop={24}>
        <PrimaryButton onPress={onStart} color="white" fontWeight="700" borderRadius={999}>
          Começar
        </PrimaryButton>
      </YStack>
    </ScrollView>
  );
}

function syncedLabel(date: Date | null): string {
  if (!date) return 'Ainda não sincronizado';
  const now = new Date();
  return isSameDay(date, now)
    ? `Sincronizado hoje às ${format(date, "H'h'mm")}`
    : `Sincronizado em ${dayLabel(date, now)}`;
}

function ResolveLink({ info }: { info: SyncErrorInfo }) {
  const router = useRouter();
  if (info.abrir === 'PLUGGY') {
    return (
      <TextLink onPress={() => openLink(PLUGGY_PASSPORT_URL)}>Abrir o Pluggy Passport</TextLink>
    );
  }
  if (info.abrir === 'GUIA') {
    return <TextLink onPress={() => openLink(SERVER_GUIDE_URL)}>Ver o passo a passo</TextLink>;
  }
  if (info.abrir === 'SERVIDOR') {
    return (
      <TextLink onPress={() => router.push('/open-finance/servidor')}>Conferir o servidor</TextLink>
    );
  }
  return null;
}

function BankRow({ item, first }: { item: ConnectionOverview; first: boolean }) {
  const router = useRouter();
  const linked = item.contas.filter((conta) => conta.cartaoId).length;
  const error = item.erro ? describeSyncError(item.erro) : null;
  const ownError = error && !error.doServidor ? error : null;
  return (
    <YStack borderTopWidth={first ? 0 : 1} borderColor="$border" paddingVertical={14}>
      <XStack
        alignItems="center"
        gap="$3"
        pressStyle={{ opacity: 0.6 }}
        accessibilityRole="button"
        onPress={() =>
          router.push({
            pathname: '/open-finance/cartoes',
            params: { conexaoId: item.conexao.id },
          })
        }
      >
        <IconAvatar icon={Landmark} iconName="Landmark" size={38} />
        <YStack flex={1}>
          <Text fontSize={14.5} fontWeight="600" color="$text">
            {item.conexao.instituicao}
          </Text>
          {ownError && (
            <Text fontSize={12.5} fontWeight="600" color="$errorDark">
              {ownError.titulo}
            </Text>
          )}
          <Text fontSize={12.5} color="$textTertiary">
            {linked === 0
              ? 'Nenhum cartão associado'
              : `${plural(linked, 'cartão', 'cartões')}. ${syncedLabel(item.ultimoSucesso)}`}
          </Text>
        </YStack>
        <ChevronRight size={16} color={colors.textTertiary} />
      </XStack>
      {ownError && (
        <YStack paddingLeft={50}>
          <Text fontSize={12.5} lineHeight={18} color="$textTertiary" marginTop={4}>
            {ownError.comoResolver}
          </Text>
          <ResolveLink info={ownError} />
        </YStack>
      )}
    </YStack>
  );
}

function SummaryBox({ summary }: { summary: SyncSummary }) {
  const rows = [
    { label: 'Novas', total: summary.criadas, doubt: false },
    { label: 'Já estavam no app', total: summary.reconhecidas, doubt: false },
    { label: 'Em dúvida', total: summary.emDuvida, doubt: summary.emDuvida > 0 },
  ];
  return (
    <YStack
      backgroundColor="$surface"
      borderWidth={1}
      borderColor="$border"
      borderRadius={20}
      paddingVertical={8}
      paddingHorizontal={20}
      marginTop={16}
    >
      {rows.map(({ label, total, doubt }) => (
        <XStack key={label} justifyContent="space-between" paddingVertical={10}>
          <Text
            fontSize={14.5}
            fontWeight={doubt ? '700' : '400'}
            color={doubt ? '$infoDark' : '$text'}
          >
            {label}
          </Text>
          <Text fontSize={16} fontWeight="700" color={doubt ? '$infoDark' : '$text'}>
            {total}
          </Text>
        </XStack>
      ))}
    </YStack>
  );
}

function Connected({
  connections,
  refresh,
}: {
  connections: ConnectionOverview[];
  refresh: () => Promise<void>;
}) {
  const router = useRouter();
  const { emAndamento: syncing, resumo } = useSyncExternalStore(subscribeToSyncState, getSyncState);
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const hasLinkedCard = connections.some(({ contas }) => contas.some((conta) => conta.cartaoId));
  const broughtSomething = resumo && resumo.criadas + resumo.reconhecidas + resumo.emDuvida > 0;
  const summary = resumo && (resumo.erros.length === 0 || broughtSomething) ? resumo : null;
  const serverError = connections
    .flatMap(({ erro }) => (erro ? [describeSyncError(erro)] : []))
    .find((info) => info.doServidor);

  const sync = async () => {
    try {
      await syncAll({ forcar: true });
    } catch {
      Alert.alert('Não foi possível sincronizar', 'Nada foi alterado. Tente de novo.');
    } finally {
      await refresh();
    }
  };

  const leave = async () => {
    setLeaving(true);
    try {
      await disconnect();
      setConfirming(false);
      await refresh();
    } catch {
      Alert.alert('Não foi possível desconectar', 'Tente de novo.');
    } finally {
      setLeaving(false);
    }
  };

  return (
    <>
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingTop: HEADER_CONTENT_TOP, flexGrow: 1 }}
      >
        {serverError && (
          <YStack marginBottom={20}>
            <Text fontSize={15} fontWeight="600" color="$text" marginBottom={10}>
              Servidor
            </Text>
            <Text fontSize={14.5} fontWeight="600" color="$errorDark">
              {serverError.titulo}
            </Text>
            <Text fontSize={12.5} lineHeight={18} color="$textTertiary" marginTop={2}>
              {serverError.comoResolver}
            </Text>
            <ResolveLink info={serverError} />
          </YStack>
        )}

        <Text fontSize={15} fontWeight="600" color="$text">
          Bancos
        </Text>
        {connections.map((item, index) => (
          <BankRow key={item.conexao.id} item={item} first={index === 0} />
        ))}
        <XStack
          alignItems="center"
          gap="$3"
          paddingVertical={14}
          borderTopWidth={connections.length > 0 ? 1 : 0}
          borderColor="$border"
          pressStyle={{ opacity: 0.6 }}
          accessibilityRole="button"
          onPress={() => router.push('/open-finance/banco')}
        >
          <XStack width={38} justifyContent="center">
            <Plus size={18} color={colors.primary} />
          </XStack>
          <Text fontSize={14.5} fontWeight="600" color="$primary">
            Adicionar banco
          </Text>
        </XStack>

        {summary && <SummaryBox summary={summary} />}
        {summary && summary.emDuvida > 0 && (
          <TextLink onPress={() => router.push('/conciliacao/revisar')}>
            {`Revisar ${plural(summary.emDuvida, 'lançamento', 'lançamentos')}`}
          </TextLink>
        )}
        {summary && summary.ignoradas > 0 && (
          <Text fontSize={12.5} lineHeight={18} color="$textTertiary" marginTop={8}>
            {summary.ignoradas === 1
              ? '1 compra em outra moeda entra quando o banco informar o valor em reais.'
              : `${summary.ignoradas} compras em outra moeda entram quando o banco informar o valor em reais.`}
          </Text>
        )}

        <Text fontSize={12.5} lineHeight={18} color="$textTertiary" marginTop={14}>
          O app busca sozinho ao abrir, no máximo a cada 12 horas. O banco costuma atualizar os
          dados uma vez por dia.
        </Text>

        <YStack gap={10} marginTop="auto" paddingTop={24}>
          <PrimaryButton
            onPress={sync}
            disabled={syncing || !hasLinkedCard}
            opacity={syncing || !hasLinkedCard ? 0.5 : 1}
            color="white"
            fontWeight="700"
            borderRadius={999}
          >
            {syncing ? 'Sincronizando' : serverError ? 'Tentar de novo' : 'Sincronizar agora'}
          </PrimaryButton>
          <SecondaryButton tone="plain" onPress={() => setConfirming(true)} disabled={syncing}>
            Desconectar
          </SecondaryButton>
        </YStack>
      </ScrollView>

      {confirming && (
        <BottomSheet onClose={() => !leaving && setConfirming(false)}>
          <Text fontFamily="$heading" fontSize={20} fontWeight="600" color="$text">
            Desconectar o Open Finance?
          </Text>
          <Text fontSize={14.5} lineHeight={22} color="$textSecondary" marginTop={8}>
            As compras que vieram do banco continuam no app. O endereço e a chave do servidor são
            apagados deste celular.
          </Text>
          <Text fontSize={14.5} lineHeight={22} color="$textSecondary" marginTop={8}>
            Para encerrar de vez, apague também o servidor na Cloudflare e revogue o acesso na
            Pluggy.
          </Text>
          <YStack gap={10} marginTop={20}>
            <SecondaryButton tone="danger" onPress={leave} disabled={leaving}>
              Desconectar
            </SecondaryButton>
            <SecondaryButton tone="plain" onPress={() => setConfirming(false)} disabled={leaving}>
              Cancelar
            </SecondaryButton>
          </YStack>
        </BottomSheet>
      )}
    </>
  );
}

/** Feature 005: desligado, explica e começa; ligado, mostra bancos e sincroniza. */
export default function OpenFinanceScreen() {
  const router = useRouter();
  const { ligado, connections, loading, refresh } = useOpenFinance();
  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <ScreenHeader title="Open Finance" />
      {loading ? (
        <ActivityIndicator style={{ marginTop: 24 }} />
      ) : ligado ? (
        <Connected connections={connections} refresh={refresh} />
      ) : (
        <Intro onStart={() => router.push('/open-finance/servidor')} />
      )}
    </Screen>
  );
}
