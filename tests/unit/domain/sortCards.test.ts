import { sortCards } from '@/domain/cards/sortCards';

const card = (id: string, nome: string, arquivado = false) => ({
  id,
  nome,
  arquivadoEm: arquivado ? new Date('2026-01-01') : null,
});

const cards = [
  card('mp', 'Mercado Pago'),
  card('old', 'Antigo', true),
  card('nu', 'nubank'),
  card('it', 'Itaú'),
];
const totals = { mp: 8900, nu: 128490, it: 0 };
const usage = { mp: 12, nu: 3, it: 12, old: 99 };
const ids = (list: { id: string }[]) => list.map((c) => c.id);

describe('sortCards', () => {
  it('por nome, sem diferenciar maiúsculas/acentos, arquivados no fim', () => {
    expect(ids(sortCards(cards, 'NOME', totals, usage))).toEqual(['it', 'mp', 'nu', 'old']);
  });

  it('por maior fatura aberta', () => {
    expect(ids(sortCards(cards, 'MAIOR_FATURA', totals, usage))).toEqual(['nu', 'mp', 'it', 'old']);
  });

  it('por mais usado, empate desfeito pelo nome', () => {
    expect(ids(sortCards(cards, 'MAIS_USADO', totals, usage))).toEqual(['it', 'mp', 'nu', 'old']);
  });

  it('não altera a lista original', () => {
    const copy = [...cards];
    sortCards(cards, 'NOME', totals, usage);
    expect(cards).toEqual(copy);
  });
});
