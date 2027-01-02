/**
 * Prefixos de maquininha/intermediador ("PG *PADARIA") — não identificam
 * a loja. Marcas que aparecem no mesmo formato (UBER, IFOOD, GOOGLE)
 * ficam de fora de propósito: ali o prefixo É o nome.
 */
export const GATEWAY_PREFIX =
  /^\s*(?:pg|mp|pag|pagseguro|picpay|ec|sumup|stone|ton|dl|ebn|htm|zp)\s*\*\s*/i;

const MIN_LENGTH = 4;

/** Palavras que não distinguem uma loja de outra (research R5). */
const GENERIC_WORDS = new Set([
  'mercado',
  'supermercado',
  'loja',
  'lojas',
  'posto',
  'farmacia',
  'drogaria',
  'restaurante',
  'lanchonete',
  'padaria',
  'pagamento',
  'compra',
  'importada',
]);

/** Nome comparável: sem prefixo de maquininha, acento, caixa ou pontuação. */
export function normalizeDescription(raw: string): string {
  return raw
    .replace(GATEWAY_PREFIX, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Palavras de 4+ caracteres, com alguma letra, que identificam a loja. */
function distinctiveWords(normalized: string): string[] {
  return normalized
    .split(' ')
    .filter((word) => word.length >= MIN_LENGTH && /[a-z]/.test(word) && !GENERIC_WORDS.has(word));
}

const CONNECTIVES = new Set(['de', 'do', 'da', 'dos', 'das', 'ltda', 'me', 'sa']);

/**
 * Se o nome INTEIRO serve de padrão "contém": "PADARIA DO ZE" serve,
 * "PADARIA" não. Menos exigente que `distinctiveWords`, que compara
 * palavras soltas.
 */
export function isSpecificName(raw: string): boolean {
  const normalized = normalizeDescription(raw);
  return (
    normalized.length >= MIN_LENGTH &&
    normalized
      .split(' ')
      .some(
        (word) =>
          word.length >= 2 &&
          /[a-z]/.test(word) &&
          !GENERIC_WORDS.has(word) &&
          !CONNECTIVES.has(word),
      )
  );
}

const MIN_TRUNCATED_LENGTH = 8;

/**
 * Mesmo nome, ou um é o começo do outro: há banco que corta o nome da 2ª
 * parcela em diante ("COMERCIO DE ALIMEN" → "COMERCIO DE A").
 */
export function isSameNameTruncated(a: string, b: string): boolean {
  const left = normalizeDescription(a);
  const right = normalizeDescription(b);
  if (left === right) return true;
  const [shorter, longer] = left.length < right.length ? [left, right] : [right, left];
  return shorter.length >= MIN_TRUNCATED_LENGTH && longer.startsWith(shorter);
}

/** Um nome contido no outro, ou ao menos uma palavra não genérica em comum. */
export function isNameCompatible(a: string, b: string): boolean {
  const left = normalizeDescription(a);
  const right = normalizeDescription(b);
  const leftWords = distinctiveWords(left);
  const rightWords = distinctiveWords(right);

  if (leftWords.some((word) => rightWords.includes(word))) return true;

  // "Netflix" × "NETFLIXCOM": só o lado contido precisa ser distintivo.
  const [shorter, longer, shorterWords] =
    left.length <= right.length ? [left, right, leftWords] : [right, left, rightWords];
  if (shorterWords.length > 0 && longer.includes(shorter)) return true;

  // Nomes iguais valem mesmo genéricos ("Padaria"), menos o texto que o
  // próprio app põe em linhas sem descrição.
  return left !== '' && left === right && left !== 'compra importada';
}
