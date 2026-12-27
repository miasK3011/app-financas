import { CircleAlert } from 'lucide-react-native';
import { Text, XStack } from 'tamagui';

import { colors } from '@/theme/colors';

/** Mensagem de erro logo abaixo do campo ou da ação que falhou. */
export function ErrorText({ children }: { children: string }) {
  return (
    <XStack gap="$2" marginTop={10} accessibilityLiveRegion="polite">
      <CircleAlert size={16} color={colors.errorDark} />
      <Text flex={1} fontSize={13} lineHeight={19} fontWeight="600" color="$errorDark">
        {children}
      </Text>
    </XStack>
  );
}
