# Feature Specification: Open Finance pelo servidor pessoal

**Feature Branch**: `005-open-finance-servidor-pessoal`

**Created**: 2026-12-26

**Status**: Draft

**Input**: "pode seguir com o plano do servidor próprio"

Esta feature entrega as **US3 (conectar o banco) e US4 (compras do cartão chegam sozinhas)** da
[spec 004](../004-open-finance-conciliacao/spec.md). As histórias, os cenários, os casos de borda e
os requisitos FR-015 a FR-027, FR-032, FR-033 e FR-034 a FR-038 continuam valendo como escritos lá. Aqui ficam só as
diferenças trazidas pela decisão de usar um servidor.

**Fora de escopo**: US5 (conferir fatura, sugestões) e US6 (conta corrente), que terão plano próprio
depois do uso real; caixa de entrada MCP, que é outra feature e reutiliza o servidor.

## Clarifications

### Session 2026-12-26

- Q: Conexão direta ou servidor pessoal? → A: Servidor pessoal. Cada pessoa que quiser Open Finance
  publica o seu; quem não quiser usa o app sem servidor.

## Diferenças de requisitos

- **FR-016 (substitui o da 004)**: a credencial da Pluggy DEVE ficar só no cofre de segredos do
  servidor pessoal e nunca chegar ao celular. A chave que liga o app ao servidor DEVE ficar só no
  armazenamento seguro do celular. Nenhuma das duas aparece em backup, registro ou repositório.
- **FR-039**: O servidor NÃO DEVE guardar dados financeiros: responde e esquece. NÃO DEVE registrar em
  log endereço de consulta, cabeçalhos ou conteúdo.
- **FR-040**: O servidor DEVE recusar toda chamada sem a chave correta e só aceitar leitura.
- **FR-041**: O servidor DEVE enviar ao app apenas os campos usados, descartando CPF, CNPJ, agência,
  conta e dados de quem paga ou recebe (cumpre a FR-032 antes de o dado chegar ao celular).
- **FR-042**: O app DEVE distinguir, com instrução para resolver: servidor fora do ar, chave do app
  recusada, credencial da Pluggy recusada ou vencida, e autorização do banco vencida.
- **FR-043**: Desfazer uma sincronização NÃO DEVE ser anulado pela sincronização seguinte; o usuário
  DEVE poder pedir para trazer de novo.
- **FR-044**: O guia de configuração DEVE poder ser seguido por quem não programa, sem custo.

## Success Criteria

Valem SC-001 a SC-006 e SC-008 da 004, e mais:

- **SC-009**: Uma pessoa sem experiência em programação conclui a configuração em até 20 minutos.
- **SC-010**: Com o servidor desligado, nenhuma tela fora de Open Finance muda ou fica mais lenta.

## Assumptions

- O custo é zero no plano gratuito da Cloudflare. A gratuidade do acesso pessoal da Pluggy não está
  declarada na documentação lida; confirmar ao criar o acesso.
- A data inicial padrão é o começo da fatura aberta, e compras novas sem parecidas entram direto,
  marcadas como vindas do banco (padrões propostos na 004).
