import { Check, ChevronDown, CreditCard } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, XStack, YStack } from 'tamagui';

import { CardAvatar } from '@/components/CardAvatar';
import type { Card } from '@/repositories/cardsRepository';
import { colors } from '@/theme/colors';

type Props = {
  cards: Card[];
  value: string | undefined;
  onChange: (cardId: string) => void;
  error?: boolean;
  /** Cartão sugerido para hoje (FR-025) — recebe o selo "Melhor hoje" na lista. */
  bestCardId?: string;
};

/**
 * FR-059: escolha do cartão em Nova/Editar compra — um campo com o
 * logotipo e o nome do cartão escolhido, que abre a lista de cartões
 * numa folha inferior (antes era uma fileira de botões, que ficava
 * amontoada com vários cartões).
 */
export function CardSelect({ cards, value, onChange, error, bestCardId }: Props) {
  const [mounted, setMounted] = useState(false);
  const [sheetHeight, setSheetHeight] = useState(600);
  const [progress] = useState(() => new Animated.Value(0));
  const insets = useSafeAreaInsets();
  const selected = cards.find((card) => card.id === value);

  // O fundo esmaece no lugar (opacidade) enquanto só a folha sobe —
  // com `animationType="slide"` do Modal, o esmaecimento subia junto.
  useEffect(() => {
    if (!mounted) return;
    Animated.timing(progress, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [mounted, progress]);

  const open = () => {
    progress.setValue(0);
    setMounted(true);
  };
  const close = (after?: () => void) => {
    Animated.timing(progress, {
      toValue: 0,
      duration: 200,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      setMounted(false);
      after?.();
    });
  };
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [sheetHeight, 0] });

  return (
    <>
      <XStack
        minHeight={56}
        alignItems="center"
        gap="$3"
        paddingLeft={8}
        paddingRight={12}
        backgroundColor="$surface"
        borderRadius="$md"
        borderWidth={error ? 2 : 1}
        borderColor={error ? '$error' : '$border'}
        pressStyle={{ opacity: 0.7 }}
        accessibilityRole="button"
        accessibilityLabel={selected ? `Cartão: ${selected.nome}` : 'Selecione um cartão'}
        onPress={open}
      >
        {selected ? (
          <CardAvatar card={selected} size={38} />
        ) : (
          <XStack
            width={38}
            height={38}
            borderRadius={19}
            backgroundColor="$bg"
            alignItems="center"
            justifyContent="center"
          >
            <CreditCard size={18} color={colors.textTertiary} />
          </XStack>
        )}
        <YStack flex={1}>
          {selected ? (
            <>
              <Text fontSize={15} fontWeight="600" color="$text" numberOfLines={1}>
                {selected.nome}
              </Text>
              <Text fontSize={12} color="$textTertiary">
                Fecha dia {selected.diaFechamento} · Vence dia {selected.diaVencimento}
              </Text>
            </>
          ) : (
            <Text fontSize={15} color="$textTertiary">
              Selecione um cartão
            </Text>
          )}
        </YStack>
        <ChevronDown size={18} color={colors.textTertiary} />
      </XStack>

      <Modal
        visible={mounted}
        transparent
        animationType="none"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => close()}
      >
        <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, { opacity: progress }]}>
          <Pressable style={styles.fill} onPress={() => close()} accessibilityLabel="Fechar" />
        </Animated.View>
        <Animated.View
          style={[styles.sheet, { transform: [{ translateY }] }]}
          onLayout={(event) => setSheetHeight(event.nativeEvent.layout.height)}
        >
          <YStack
            flexShrink={1}
            backgroundColor="$surface"
            borderTopLeftRadius={24}
            borderTopRightRadius={24}
            paddingTop={10}
            paddingHorizontal={20}
            paddingBottom={insets.bottom + 16}
          >
            <XStack
              width={40}
              height={4}
              borderRadius={2}
              backgroundColor="$border"
              alignSelf="center"
              marginBottom={14}
            />
            <Text
              fontFamily="$heading"
              fontSize={17}
              fontWeight="600"
              color="$text"
              marginBottom={4}
            >
              Escolha o cartão
            </Text>
            <ScrollView>
              {cards.map((card, index) => {
                const isSelected = card.id === value;
                return (
                  <XStack
                    key={card.id}
                    alignItems="center"
                    gap="$3"
                    paddingVertical={13}
                    borderTopWidth={index === 0 ? 0 : 1}
                    borderColor="$border"
                    pressStyle={{ opacity: 0.6 }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => {
                      onChange(card.id);
                      close();
                    }}
                  >
                    <CardAvatar card={card} size={38} />
                    <YStack flex={1}>
                      <Text fontSize={15} fontWeight="600" color="$text" numberOfLines={1}>
                        {card.nome}
                      </Text>
                      <Text fontSize={12} color="$textTertiary">
                        Fecha dia {card.diaFechamento} · Vence dia {card.diaVencimento}
                      </Text>
                    </YStack>
                    {card.id === bestCardId && (
                      <XStack
                        backgroundColor="$primaryLight"
                        borderRadius={999}
                        paddingHorizontal={8}
                        paddingVertical={3}
                      >
                        <Text fontSize={11} fontWeight="700" color="$primaryDark">
                          Melhor hoje
                        </Text>
                      </XStack>
                    )}
                    {isSelected && <Check size={19} strokeWidth={2.6} color={colors.primary} />}
                  </XStack>
                );
              })}
            </ScrollView>
          </YStack>
        </Animated.View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: 'rgba(20,20,22,0.38)' },
  fill: { flex: 1 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '75%' },
});
