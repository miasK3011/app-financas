import { useRouter } from 'expo-router';
import { Check, Landmark } from 'lucide-react-native';
import { useState } from 'react';
import { ScrollView, Text, XStack, YStack } from 'tamagui';

import { AppInput } from '@/components/AppInput';
import { ErrorText } from '@/components/ErrorText';
import { IconAvatar } from '@/components/IconAvatar';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Screen } from '@/components/Screen';
import { HEADER_CONTENT_TOP } from '@/components/headerLayout';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SecondaryButton } from '@/components/SecondaryButton';
import { TextLink } from '@/components/TextLink';
import { describeSyncError } from '@/domain/openFinance/errorMessages';
import { plural } from '@/domain/shared/dateLabel';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import {
  addConnection,
  type AddConnectionResult,
  insertConnection,
  replaceConnection,
} from '@/repositories/openFinanceRepository';
import { openLink, PLUGGY_PASSPORT_URL } from '@/services/openFinanceLinks';
import { PersonalServerError } from '@/services/personalServer';
import { colors } from '@/theme/colors';

/** Adiciona um banco pelo código (Item ID) do Pluggy Passport. */
export default function BancoScreen() {
  const router = useRouter();
  const keyboardHeight = useKeyboardHeight();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<AddConnectionResult | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (reason) {
      if (reason instanceof PersonalServerError && reason.code === 'NAO_ENCONTRADO') {
        setError('Este código não existe ou não foi liberado em Acesso à API.');
      } else {
        const { titulo, comoResolver } = describeSyncError(
          reason instanceof PersonalServerError ? reason.code : '',
        );
        setError(`${titulo}. ${comoResolver}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const openCards = (conexaoId: string) =>
    router.replace({ pathname: '/open-finance/cartoes', params: { conexaoId } });

  const button = { disabled: busy, color: 'white', fontWeight: '700', borderRadius: 999 } as const;

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <ScreenHeader title="Adicionar banco" />
      <ScrollView
        contentContainerStyle={{
          padding: 20,
          paddingTop: HEADER_CONTENT_TOP,
          paddingBottom: 20 + keyboardHeight,
          flexGrow: 1,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <Text fontSize={14.5} lineHeight={22} color="$textSecondary">
          No Pluggy Passport, abra o banco conectado e copie o código dele (Item ID).
        </Text>
        <TextLink onPress={() => openLink(PLUGGY_PASSPORT_URL)}>Abrir o Pluggy Passport</TextLink>

        <Text fontSize={13} fontWeight="600" color="$textSecondary" marginTop={14} marginBottom={8}>
          Código do banco
        </Text>
        <AppInput
          value={code}
          onChangeText={(text) => {
            setCode(text);
            setFound(null);
            setError(null);
          }}
          error={error !== null}
          placeholder="Cole aqui"
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Código do banco"
        />
        {error && <ErrorText>{error}</ErrorText>}

        {found && (
          <XStack alignItems="center" gap="$3" paddingVertical={14} marginTop={8}>
            <IconAvatar icon={Landmark} iconName="Landmark" size={38} />
            <YStack flex={1}>
              <Text fontSize={14.5} fontWeight="600" color="$text">
                {found.instituicao}
              </Text>
              <Text fontSize={12.5} color="$textTertiary">
                {found.cartoes === 0
                  ? 'Nenhum cartão de crédito neste banco'
                  : `${plural(found.cartoes, 'cartão encontrado', 'cartões encontrados')}`}
              </Text>
            </YStack>
            <Check size={18} color={colors.successDark} />
          </XStack>
        )}
        {found?.tipo === 'MESMO_BANCO' && (
          <Text fontSize={14.5} lineHeight={22} color="$textSecondary" marginTop={8}>
            Este banco já está no app com outro código. Se você o conectou de novo na Pluggy,
            substitua: os cartões associados continuam.
          </Text>
        )}

        <YStack gap={10} marginTop="auto" paddingTop={24}>
          {!found ? (
            <PrimaryButton
              {...button}
              opacity={busy ? 0.5 : 1}
              onPress={() => run(async () => setFound(await addConnection(code)))}
            >
              {busy ? 'Buscando' : 'Buscar banco'}
            </PrimaryButton>
          ) : found.tipo === 'MESMO_BANCO' ? (
            <>
              <PrimaryButton
                {...button}
                onPress={() =>
                  run(async () => {
                    await replaceConnection(found.conexaoId, found.nova);
                    openCards(found.conexaoId);
                  })
                }
              >
                Substituir o código
              </PrimaryButton>
              <SecondaryButton
                disabled={busy}
                onPress={() => run(async () => openCards(insertConnection(found.nova)))}
              >
                É outra conta minha, adicionar
              </SecondaryButton>
            </>
          ) : (
            <PrimaryButton
              {...button}
              onPress={() => (found.cartoes === 0 ? router.back() : openCards(found.conexaoId))}
            >
              {found.cartoes === 0 ? 'Voltar' : 'Continuar'}
            </PrimaryButton>
          )}
        </YStack>
      </ScrollView>
    </Screen>
  );
}
