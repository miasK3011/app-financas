import { Button, type ButtonProps } from 'tamagui';

const VARIANTS = {
  outline: { backgroundColor: '$surface', borderColor: '$border', color: '$text' },
  danger: { backgroundColor: 'transparent', borderColor: '$error', color: '$errorDark' },
  plain: { backgroundColor: 'transparent', borderColor: 'transparent', color: '$textSecondary' },
} as const;

/** Ações ao lado da principal; reage no toque, como `PrimaryButton`. */
export function SecondaryButton({
  tone = 'outline',
  ...props
}: Omit<ButtonProps, 'variant'> & { tone?: keyof typeof VARIANTS }) {
  return (
    <Button
      {...VARIANTS[tone]}
      borderWidth={1}
      borderRadius={999}
      fontWeight="700"
      pressStyle={{ opacity: 0.6, backgroundColor: VARIANTS[tone].backgroundColor }}
      {...props}
    />
  );
}
