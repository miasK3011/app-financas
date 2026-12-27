import type { Connection } from './types';

/** Pelo Meu Pluggy todo banco chega com o nome do conector, não o do banco. */
export function isGenericBankName(name: string): boolean {
  return ['meupluggy', 'banco'].includes(name.replace(/\s/g, '').toLowerCase());
}

/** Nome para mostrar. Sem o do banco, o dos cartões; `null` se nem isso veio. */
export function bankName({ instituicao, contas }: Connection): string | null {
  if (!isGenericBankName(instituicao)) return instituicao;
  const [first, ...others] = contas.filter((conta) => conta.tipo === 'CARTAO');
  if (!first) return null;
  const name = first.final ? `${first.nome}, final ${first.final}` : first.nome;
  return others.length > 0 ? `${name} e mais ${others.length}` : name;
}
