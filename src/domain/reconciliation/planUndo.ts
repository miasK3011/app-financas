import { isSameDay } from 'date-fns';

export type UndoReason = 'EDITADA' | 'DIVIDIDA' | 'REEMBOLSO' | 'USADA_EM_OUTRA_IMPORTACAO';

type PurchaseSnapshot = { descricao: string; valorTotalOriginal: number; dataCompra: Date };

export type UndoPurchase = {
  compraId: string;
  atual: PurchaseSnapshot;
  /** Como a importação a criou; `null` em lotes anteriores à feature 004. */
  original: PurchaseSnapshot | null;
  /** Comentário, tags, categoria ou estabelecimento escolhidos pelo usuário. */
  temDadosDoUsuario: boolean;
  dividida: boolean;
  temReembolso: boolean;
  usadaEmOutraImportacao: boolean;
};

export type UndoBatch = {
  compras: UndoPurchase[];
  /** Lançamentos do lote que só foram ligados a compras já existentes. */
  lancamentosLigados: string[];
};

export type UndoPlan = {
  /** Compras intocadas desde a importação — removidas sem perguntar. */
  remover: string[];
  /** Ligações desfeitas; as compras continuam. */
  soltar: string[];
  /** Compras com algo a perder: o usuário escolhe. */
  comAlteracoes: { compraId: string; motivos: UndoReason[] }[];
};

function wasEdited({ atual, original, temDadosDoUsuario }: UndoPurchase): boolean {
  if (temDadosDoUsuario) return true;
  if (!original) return false;
  return (
    atual.descricao !== original.descricao ||
    atual.valorTotalOriginal !== original.valorTotalOriginal ||
    !isSameDay(atual.dataCompra, original.dataCompra)
  );
}

/** FR-013: o que desfazer uma importação remove, solta ou precisa perguntar. */
export function planUndo(batch: UndoBatch): UndoPlan {
  const plan: UndoPlan = { remover: [], soltar: [...batch.lancamentosLigados], comAlteracoes: [] };

  for (const purchase of batch.compras) {
    const motivos: UndoReason[] = [];
    if (wasEdited(purchase)) motivos.push('EDITADA');
    if (purchase.dividida) motivos.push('DIVIDIDA');
    if (purchase.temReembolso) motivos.push('REEMBOLSO');
    if (purchase.usadaEmOutraImportacao) motivos.push('USADA_EM_OUTRA_IMPORTACAO');

    if (motivos.length === 0) plan.remover.push(purchase.compraId);
    else plan.comAlteracoes.push({ compraId: purchase.compraId, motivos });
  }
  return plan;
}
