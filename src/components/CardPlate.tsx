import type { ReactNode } from 'react';
import { XStack, YStack } from 'tamagui';

import { readableTextColor } from '@/domain/cards/cardBranding';
import { colors } from '@/theme/colors';

/** Cores do "plástico": fundo = cor do cartão (ou o verde do app) e texto legível sobre ele. */
export function cardPlateColors(cor: string | null | undefined) {
  const background = cor ?? colors.primary;
  const foreground = readableTextColor(background);
  const isLightText = foreground === '#FFFFFF';
  return {
    background,
    foreground,
    /** Fundo translúcido para pílulas/botões sobre o plástico. */
    overlay: isLightText ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.55)',
    divider: isLightText ? 'rgba(255,255,255,0.28)' : 'rgba(28,28,30,0.18)',
  };
}

type Props = {
  cor: string | null | undefined;
  children: ReactNode;
  padding?: number;
  minHeight?: number;
  gap?: number;
};

/**
 * FR-059: bloco na cor do cartão (detalhe do cartão, total da fatura,
 * prévia em Novo/Editar cartão). Os filhos usam `cardPlateColors` para
 * o texto.
 */
export function CardPlate({ cor, children, padding = 18, minHeight, gap = 10 }: Props) {
  const { background } = cardPlateColors(cor);
  return (
    <YStack
      backgroundColor={background}
      borderRadius="$lg"
      padding={padding}
      minHeight={minHeight}
      gap={gap}
      overflow="hidden"
      justifyContent="space-between"
    >
      {/* Círculo translúcido no canto superior direito — o "charme" do plástico. */}
      <XStack
        position="absolute"
        top={-70}
        right={-50}
        width={200}
        height={200}
        borderRadius={100}
        backgroundColor="rgba(255,255,255,0.10)"
        pointerEvents="none"
      />
      {children}
    </YStack>
  );
}
