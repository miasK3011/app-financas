import { Text } from 'tamagui';

export function TextLink({ children, onPress }: { children: string; onPress: () => void }) {
  return (
    <Text
      alignSelf="flex-start"
      paddingVertical={8}
      fontSize={13}
      fontWeight="700"
      color="$primary"
      accessibilityRole="link"
      pressStyle={{ opacity: 0.6 }}
      onPress={onPress}
    >
      {children}
    </Text>
  );
}
