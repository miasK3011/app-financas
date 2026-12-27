# Contrato: sincronização no app

## Domínio (`src/domain/openFinance/`, funções puras)

```ts
/** Dia no Brasil: `00:00:00.000Z` é dia puro; outro horário converte para UTC-3. */
function bankDay(iso: string): Date;

/**
 * Pagamento de fatura → DESCARTAR; sem valor em reais → ADIAR (fica de fora e
 * é contado, até o banco converter); estorno positivo → REVISAR. Outros
 * créditos → LANCAR, com valor negativo (research R9).
 */
function classifyTransaction(tx: BankTransaction): 'LANCAR' | 'DESCARTAR' | 'REVISAR' | 'ADIAR';

/** Casa o que chegou com o já recebido, mesmo com id trocado (research R7). */
function matchKnownEntries(incoming: BankEntry[], known: KnownEntry[]): {
  conhecidos: { entry: BankEntry; knownId: string; mudou: ('VALOR' | 'DATA' | 'ID')[] }[];
  duvidas: { entry: BankEntry; knownId: string }[];
  novos: BankEntry[];
  ausentes: string[];
};

/** Junta parcelas da mesma compra (research R8). */
function groupInstallments(entries: BankEntry[]): { grupos: BankEntry[][]; ambiguos: BankEntry[] };

/** FR-024: 3 sincronizações com sucesso e 7 dias. */
function shouldWarnMissing(ausencias: number, ausenteDesde: Date, today: Date): boolean;
```

## Fluxo por conta

1. Buscar a conexão. Se `situacao` não for `OK`, registrar o motivo e parar. **Nada é marcado como
   ausente.**
2. Buscar todas as páginas em memória. Falha em qualquer uma → parar, sem gravar.
3. Descartar o que é anterior à data inicial e os pagamentos de fatura.
4. Numa única transação: `matchKnownEntries` → `groupInstallments` → conciliador da 004 → gravar.
5. Registrar a sincronização, com contagens.

| Situação | Efeito |
|---|---|
| Mudou só o id ou a situação no banco | Atualiza o lançamento; a compra não muda |
| Mudou valor ou data, compra criada pelo banco e não editada | Atualiza a compra |
| Mudou valor ou data, compra manual, de CSV ou editada | Revisão: "O banco mudou o valor". A data só pergunta se levar a compra para outra fatura |
| Mudou id e valor juntos | Dúvida: "É a mesma" troca o registro antigo pelo novo e oferece o valor do banco |
| Parcela nova de compra que o usuário excluiu ou ignorou | Herda a decisão: não volta |
| Sumiu | Conta ausência; após o prazo, pergunta se quer remover. Nunca apaga |
| Decisão anterior `IGNORADO` ou `EXCLUIDO` | Continua valendo |

"Editada" usa a mesma regra de `planUndo`.

## Quando sincroniza

- Ao abrir, em segundo plano, se a última com sucesso tiver mais de 12 horas; e pelo botão.
- Depois de `generatePendingCharges`, na mesma fila. Uma chamada por vez.
- Tempo limite de 20 s por chamada ao servidor.

## Repositórios

```ts
// serverCredentials (expo-secure-store)
getServerAccess(): Promise<{ url: string; token: string } | null>;
getOrCreateToken(): Promise<string>;       // gerada uma vez, antes do endereço
saveServerUrl(url: string): Promise<void>; // só depois do teste; recusa o que não for https
clearServerAccess(): Promise<void>;

// openFinanceRepository
addConnection(itemId: string): Promise<AddConnectionResult>; // avisa se o banco já existe com outro código
replaceConnection(conexaoId: string, nova: Connection): Promise<void>;
saveAccountLinks(links: AccountLink[]): Promise<void>; // todas juntas; cartão nulo = não usar
syncAll(opts: { forcar: boolean }): Promise<SyncSummary | null>;
undoSync(sincronizacaoId: string, mode: UndoMode): Promise<void>;
bringBack(sincronizacaoId: string): Promise<SyncSummary | null>;
disconnect(): Promise<void>; // apaga acesso e conexões; compras ficam
```

## Telas (prévia HTML aprovada antes)

| Tela | Conteúdo |
|---|---|
| **Open Finance** (`/open-finance`) | Desligado: o que faz, o que é preciso e "Começar". Ligado: bancos, última sincronização, erro com instrução, "Sincronizar", "Desconectar" |
| **Configurar servidor** | Passos: publicar, gerar e copiar a chave, colar o endereço, testar |
| **Adicionar banco** | Onde achar o `itemId`, campo e resultado |
| **Associar cartões** | Cada cartão do banco: escolher um meu, criar novo ou não usar; data inicial |

- Mais → Dados ganha "Open Finance".
- Revisar e Importações passam a incluir lançamentos e sincronizações do banco.
- O detalhe da compra mostra "Veio do banco" quando for o caso.
- Listas planas, sem cards; resposta imediata no toque.
