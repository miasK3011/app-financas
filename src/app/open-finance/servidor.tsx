import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { Check } from 'lucide-react-native';
import { type ReactNode, useEffect, useState } from 'react';
import { ScrollView, Text, XStack, YStack } from 'tamagui';

import { AppInput } from '@/components/AppInput';
import { ErrorText } from '@/components/ErrorText';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Screen } from '@/components/Screen';
import { HEADER_CONTENT_TOP } from '@/components/headerLayout';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SecondaryButton } from '@/components/SecondaryButton';
import { TextLink } from '@/components/TextLink';
import { describeSyncError } from '@/domain/openFinance/errorMessages';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import { listConnections } from '@/repositories/openFinanceRepository';
import {
  getOrCreateToken,
  getServerAccess,
  normalizeServerUrl,
  saveServerUrl,
} from '@/repositories/serverCredentials';
import { openLink, SERVER_GUIDE_URL } from '@/services/openFinanceLinks';
import { checkServer, PersonalServerError } from '@/services/personalServer';
import { colors } from '@/theme/colors';

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <XStack
      gap="$3"
      paddingVertical={14}
      borderTopWidth={number === 1 ? 0 : 1}
      borderColor="$border"
    >
      <Text width={16} fontFamily="$heading" fontSize={17} fontWeight="600" color="$primary">
        {number}
      </Text>
      <YStack flex={1}>
        <Text fontSize={14.5} fontWeight="600" color="$text">
          {title}
        </Text>
        {children}
      </YStack>
    </XStack>
  );
}

/** Liga o app ao servidor pessoal. O endereço só é salvo depois que o teste passa. */
export default function ServidorScreen() {
  const router = useRouter();
  const keyboardHeight = useKeyboardHeight();
  const [url, setUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [testing, setTesting] = useState(false);
  const [works, setWorks] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getServerAccess().then((access) => {
      if (access) setUrl(access.url);
    });
  }, []);

  const copy = async () => {
    try {
      await Clipboard.setStringAsync(await getOrCreateToken());
      setCopied(true);
    } catch {
      setError('Não foi possível gerar a chave neste celular.');
    }
  };

  const test = async () => {
    const normalized = normalizeServerUrl(url);
    if (!normalized) {
      setError(
        url.trim() === ''
          ? 'Cole o endereço que a Cloudflare mostrou ao publicar.'
          : 'Use o endereço completo, só até o domínio, começando com https://',
      );
      return;
    }
    setTesting(true);
    setError(null);
    try {
      await checkServer({ url: normalized, token: await getOrCreateToken() });
      await saveServerUrl(normalized);
      setWorks(true);
    } catch (reason) {
      const { titulo, comoResolver } = describeSyncError(
        reason instanceof PersonalServerError ? reason.code : '',
      );
      setError(`${titulo}. ${comoResolver}`);
    } finally {
      setTesting(false);
    }
  };

  const next = async () => {
    const hasBank = (await listConnections()).length > 0;
    if (hasBank) router.back();
    else router.replace('/open-finance/banco');
  };

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <ScreenHeader title="Configurar servidor" />
      <ScrollView
        contentContainerStyle={{
          padding: 20,
          paddingTop: HEADER_CONTENT_TOP,
          paddingBottom: 20 + keyboardHeight,
          flexGrow: 1,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <Step number={1} title="Copie a chave do app">
          <Text fontSize={12.5} color="$textTertiary">
            Só quem tem esta chave consegue usar o servidor.
          </Text>
          <XStack alignItems="center" gap="$3" marginTop={8}>
            <Text flex={1} fontSize={13} color="$textSecondary" accessibilityLabel="Chave oculta">
              ••••••••••••••••
            </Text>
            <SecondaryButton size="$3" fontSize={13} onPress={copy}>
              {copied ? 'Copiada' : 'Copiar'}
            </SecondaryButton>
          </XStack>
        </Step>
        <Step number={2} title="Publique o servidor">
          <Text fontSize={12.5} lineHeight={18} color="$textTertiary">
            O guia mostra onde colar a chave do app e a senha da Pluggy.
          </Text>
          <TextLink onPress={() => openLink(SERVER_GUIDE_URL)}>Abrir o guia</TextLink>
        </Step>
        <Step number={3} title="Cole o endereço do servidor">
          <AppInput
            marginTop={8}
            value={url}
            onChangeText={(text) => {
              setUrl(text);
              setWorks(false);
              setError(null);
            }}
            error={error !== null}
            placeholder="https://…workers.dev"
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Endereço do servidor"
          />
          {error && <ErrorText>{error}</ErrorText>}
          {works && (
            <XStack gap="$2" marginTop={10} alignItems="center">
              <Check size={16} color={colors.successDark} />
              <Text fontSize={13} fontWeight="600" color="$successDark">
                Servidor funcionando
              </Text>
            </XStack>
          )}
        </Step>
        <YStack marginTop="auto" paddingTop={24}>
          <PrimaryButton
            onPress={works ? next : test}
            disabled={testing}
            opacity={testing ? 0.5 : 1}
            color="white"
            fontWeight="700"
            borderRadius={999}
          >
            {works ? 'Continuar' : testing ? 'Testando' : 'Testar conexão'}
          </PrimaryButton>
        </YStack>
      </ScrollView>
    </Screen>
  );
}
