import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { Button, Text, XStack } from 'tamagui';

/** Voltar circular + título em Lora; `aside` é um texto curto à direita ("1 de 3"). */
export function ScreenHeader({ title, aside }: { title: string; aside?: string }) {
  const router = useRouter();
  return (
    <XStack alignItems="center" gap="$3" padding={20} paddingBottom={0}>
      <Button
        onPress={() => router.back()}
        circular
        size="$3"
        backgroundColor="$surface"
        borderColor="$border"
        borderWidth={1}
        accessibilityLabel="Voltar"
        icon={<ChevronLeft size={18} />}
      />
      <Text flex={1} fontFamily="$heading" fontSize={18} fontWeight="600" color="$text">
        {title}
      </Text>
      {aside && (
        <Text fontSize={13} color="$textSecondary">
          {aside}
        </Text>
      )}
    </XStack>
  );
}
