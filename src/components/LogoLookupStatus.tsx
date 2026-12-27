import type { ReactNode } from 'react';
import { ActivityIndicator } from 'react-native';
import { Text, XStack, YStack } from 'tamagui';

import type { LogoState } from '@/hooks/useLogoPreview';

type Props = {
  logo: LogoState;
  /** Avatar com o logotipo encontrado (`uri`) ou o respaldo (`null`). */
  renderAvatar: (uri: string | null) => ReactNode;
  notFoundMessage: string;
};

/**
 * FR-057/FR-058: prévia do logotipo durante a digitação do domínio —
 * buscando / encontrado / não encontrado / sem conexão.
 */
export function LogoLookupStatus({ logo, renderAvatar, notFoundMessage }: Props) {
  if (logo.status === 'idle') return null;

  const message = {
    loading: 'Buscando logotipo…',
    found: 'Logotipo encontrado',
    notFound: notFoundMessage,
    error: 'Sem conexão agora. Pode salvar: o logotipo é buscado depois, quando houver internet.',
  }[logo.status];

  return (
    <XStack alignItems="center" gap="$3">
      {logo.status === 'loading' ? (
        <YStack width={44} height={44} alignItems="center" justifyContent="center">
          <ActivityIndicator />
        </YStack>
      ) : (
        renderAvatar(logo.status === 'found' ? logo.uri : null)
      )}
      <Text flex={1} fontSize={12.5} color={logo.status === 'found' ? '$text' : '$textTertiary'}>
        {message}
      </Text>
    </XStack>
  );
}
