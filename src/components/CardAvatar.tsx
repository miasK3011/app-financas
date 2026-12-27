import { CreditCard } from 'lucide-react-native';
import { useState } from 'react';
import { Image } from 'react-native';
import { XStack } from 'tamagui';

import { readableTextColor } from '@/domain/cards/cardBranding';
import { colors } from '@/theme/colors';

export type CardBrand = { logoCachePath: string | null; cor: string | null };

type Props = {
  card: CardBrand | null | undefined;
  size?: number;
  /** `square` = cantos arredondados (lista de Cartões, Melhor cartão); `circle` nos demais. */
  shape?: 'circle' | 'square';
  /** Anel branco em volta — usado sobre fundos coloridos (plástico do cartão, chip selecionado). */
  ring?: boolean;
};

/**
 * FR-059: identidade visual do cartão — logotipo baixado; sem logotipo,
 * o ícone de cartão sobre a cor escolhida; sem nenhum dos dois, a
 * aparência padrão do app. Se o arquivo do logotipo sumir, `onError`
 * cai no respaldo (e `refreshMissingLogos` o rebaixa depois).
 */
export function CardAvatar({ card, size = 42, shape = 'circle', ring = false }: Props) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const radius = shape === 'circle' ? size / 2 : Math.round(size * 0.29);
  const uri = card?.logoCachePath ?? null;
  const ringStyle = ring ? { borderWidth: 2, borderColor: 'rgba(255,255,255,0.8)' } : null;

  if (uri && uri !== failedUri) {
    return (
      <Image
        source={{ uri }}
        style={[{ width: size, height: size, borderRadius: radius }, ringStyle]}
        onError={() => setFailedUri(uri)}
        accessibilityIgnoresInvertColors
      />
    );
  }

  const background = card?.cor ?? colors.primaryLight;
  const foreground = card?.cor ? readableTextColor(card.cor) : colors.primaryDark;
  return (
    <XStack
      width={size}
      height={size}
      borderRadius={radius}
      backgroundColor={background}
      alignItems="center"
      justifyContent="center"
      {...(ring ? { borderWidth: 2, borderColor: 'rgba(255,255,255,0.8)' } : null)}
    >
      <CreditCard size={Math.round(size * 0.48)} color={foreground} />
    </XStack>
  );
}
