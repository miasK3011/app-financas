/**
 * Respiro vertical do cabeçalho fixo, igual em cima e embaixo: ao rolar, o
 * conteúdo some antes de encostar nos botões (issue #9).
 */
export const HEADER_PADDING_VERTICAL = 12;

/**
 * Recuo do topo do conteúdo logo abaixo do cabeçalho. Somado ao respiro
 * de baixo dá 20, a mesma margem das laterais da tela.
 */
export const HEADER_CONTENT_TOP = 20 - HEADER_PADDING_VERTICAL;
