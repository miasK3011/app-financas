import { CreditCard, Zap } from 'lucide-react-native';
import { XStack } from 'tamagui';

import { CardAvatar, type CardBrand } from '@/components/CardAvatar';
import { colors } from '@/theme/colors';

import { TransactionAvatar, type TransactionAvatarProps } from './TransactionAvatar';

export type FormaPagamento = 'CARTAO' | 'PIX';
type CardBrandRef = CardBrand;

/** Selo pequeno sobreposto ao avatar indicando a forma de pagamento (FR-011). */
export function PaymentMethodBadge({
  formaPagamento,
  marcaCartao,
  size = 18,
}: {
  formaPagamento: FormaPagamento;
  /** FR-059: com logotipo ou cor, o selo de cartão mostra a marca do cartão usado. */
  marcaCartao?: CardBrandRef | null;
  size?: number;
}) {
  if (formaPagamento === 'CARTAO' && (marcaCartao?.logoCachePath || marcaCartao?.cor)) {
    return (
      <XStack
        position="absolute"
        right={-3}
        bottom={-3}
        borderRadius={size / 2}
        borderWidth={1.5}
        borderColor="$surface"
        backgroundColor="$surface"
      >
        <CardAvatar card={marcaCartao} size={size - 3} />
      </XStack>
    );
  }

  const Icon = formaPagamento === 'CARTAO' ? CreditCard : Zap;
  const bg = formaPagamento === 'CARTAO' ? colors.primaryLight : colors.infoBg;
  const fg = formaPagamento === 'CARTAO' ? colors.primaryDark : colors.infoDark;

  return (
    <XStack
      position="absolute"
      right={-3}
      bottom={-3}
      width={size}
      height={size}
      borderRadius={size / 2}
      backgroundColor={bg}
      borderWidth={1.5}
      borderColor="$surface"
      alignItems="center"
      justifyContent="center"
    >
      <Icon size={size * 0.6} color={fg} strokeWidth={2.4} />
    </XStack>
  );
}

export type PurchaseAvatarProps = TransactionAvatarProps & {
  formaPagamento: FormaPagamento;
  marcaCartao?: CardBrandRef | null;
};

/** `TransactionAvatar` (já existente) + `PaymentMethodBadge` sobreposto — usado nas listas da tela Compras. */
export function PurchaseAvatar({
  formaPagamento,
  marcaCartao,
  ...avatarProps
}: PurchaseAvatarProps) {
  return (
    <XStack position="relative">
      <TransactionAvatar {...avatarProps} />
      <PaymentMethodBadge formaPagamento={formaPagamento} marcaCartao={marcaCartao} />
    </XStack>
  );
}
