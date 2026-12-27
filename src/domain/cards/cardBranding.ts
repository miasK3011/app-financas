/**
 * FR-058: marca do cartão — paleta fixa de cores, atalhos de emissores
 * comuns e a cor de texto legível sobre a cor escolhida.
 *
 * A cor é sempre escolhida pelo usuário (ou vem destes atalhos): a
 * única API do Brandfetch que devolve cores tem cota gratuita de 100
 * requisições que não renova, então ela nunca é buscada na rede.
 */

/** Paleta oferecida em Novo/Editar cartão (`null` = aparência padrão do app). */
export const CARD_COLOR_OPTIONS = [
  '#820AD1', // roxo
  '#FF7A00', // laranja
  '#00B1EA', // azul-claro
  '#242424', // preto
  '#CC092F', // vermelho
  '#EC7000', // laranja-escuro
  '#005CA9', // azul
  '#21C25E', // verde
  '#F2C230', // amarelo
  '#B4235A', // vinho
  '#2E6F55', // verde do app
] as const;

export type CardBrandPreset = { nome: string; dominio: string; cor: string };

/** Atalhos de Novo/Editar cartão: preenchem domínio e cor sem chamada de rede. */
export const CARD_BRAND_PRESETS: readonly CardBrandPreset[] = [
  { nome: 'Nubank', dominio: 'nubank.com.br', cor: '#820AD1' },
  { nome: 'Inter', dominio: 'inter.co', cor: '#FF7A00' },
  { nome: 'Mercado Pago', dominio: 'mercadopago.com.br', cor: '#00B1EA' },
  { nome: 'C6 Bank', dominio: 'c6bank.com.br', cor: '#242424' },
  { nome: 'Itaú', dominio: 'itau.com.br', cor: '#EC7000' },
];

export const CARD_TEXT_DARK = '#1C1C1E';
export const CARD_TEXT_LIGHT = '#FFFFFF';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export function isHexColor(value: string): boolean {
  return HEX_COLOR.test(value);
}

/** Luminância relativa (WCAG 2.x) de uma cor `#RRGGBB`. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/**
 * Texto/ícone sobre a cor do cartão: branco se ele atingir 4,5:1,
 * senão o texto escuro do app — o que tiver mais contraste.
 */
export function readableTextColor(background: string): string {
  if (contrastRatio(background, CARD_TEXT_LIGHT) >= 4.5) return CARD_TEXT_LIGHT;
  return contrastRatio(background, CARD_TEXT_DARK) >= contrastRatio(background, CARD_TEXT_LIGHT)
    ? CARD_TEXT_DARK
    : CARD_TEXT_LIGHT;
}
