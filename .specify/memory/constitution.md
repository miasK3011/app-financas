# App de Finanças Pessoais Constitution

## Core Principles

### I. Offline-First (Núcleo Sempre Funcional Sem Rede)
O app é utilizável 100% sem conexão de rede, para uso individual do dono do dispositivo. Toda
funcionalidade essencial — registrar compras, calcular faturas, acompanhar saldo do mês,
assinaturas, reservas e o backup/restauração local — DEVE continuar funcionando integralmente
sem internet e sem nenhuma integração configurada. O banco local do dispositivo é a única fonte
da verdade: NÃO DEVE existir cópia do histórico financeiro em servidor, sincronização
multi-dispositivo, nem conta ou login para usar o app.

Dois tipos de uso de rede são permitidos.

**Enriquecimento** (ex.: buscar o logotipo oficial de uma marca): chamadas best-effort que não
usam credencial nem identidade do usuário, com resultado em cache local.

**Integrações opcionais**, restritas a esta lista fechada:

- **Open Finance via Pluggy**: leitura das contas do próprio usuário, com credenciais dele, por um
  servidor pessoal que só repassa os dados: NÃO DEVE armazená-los nem registrá-los em log;
- **Caixa de entrada para agentes de IA (MCP)**: servidor pessoal do próprio usuário que guarda
  somente lançamentos pendentes e os nomes de cartões e categorias. Histórico, saldos e faturas
  NÃO DEVEM sair do dispositivo, e um lançamento é apagado do servidor após gravado no app.

Toda integração opcional DEVE:

- vir desligada por padrão e só ser ativada por ação explícita do usuário;
- poder ser desligada a qualquer momento, sem perda dos dados já gravados no app;
- falhar sem bloquear nem atrasar o uso do app, informando o problema na própria tela dela;
- guardar credenciais somente no armazenamento seguro do dispositivo ou, quando a integração usar
  servidor pessoal, no cofre de segredos dele; NUNCA no banco, no arquivo de backup, em logs, no
  código ou no repositório.

**Servidor pessoal** é o publicado pelo próprio usuário, na conta dele. NÃO DEVE existir servidor
compartilhado entre usuários do app.

O uso de rede, de qualquer tipo, NUNCA é pré-requisito de outra funcionalidade. Uma integração
fora da lista acima é rejeitada por padrão e exige nova emenda.

### II. Stack Tecnológica Fixa
A stack do projeto é: React Native com Expo (managed workflow), Tamagui como biblioteca
de componentes de UI, e Drizzle ORM sobre `expo-sqlite` para persistência local. Nenhuma
biblioteca concorrente nessas categorias (outro UI kit, outro ORM, outro driver de banco)
deve ser introduzida sem uma emenda explícita a esta constituição justificando a troca.
Manter a stack fixa reduz retrabalho e mantém a base de código coesa para um projeto
mantido por uma única pessoa.

### III. Android-Only Nesta Fase
Android é a única plataforma suportada. Suporte a iOS está fora de escopo e NÃO DEVE
influenciar decisões de arquitetura, UI ou empacotamento nesta fase. Código que dependa
de comportamento específico de iOS não deve ser escrito preventivamente; se o suporte a
iOS for adotado no futuro, isso exigirá uma emenda a este princípio.

### IV. Integridade e Portabilidade dos Dados (NÃO-NEGOCIÁVEL)
Os dados financeiros do usuário são o ativo mais importante do sistema. Toda mudança de
schema do banco local DEVE ser versionada via migration e NUNCA DEVE ser destrutiva sem
um caminho de migração explícito preservando os dados existentes. A funcionalidade de
exportação e importação de um backup local completo dos dados é um requisito de primeira
classe do produto — não uma feature opcional a ser adiada — precisamente porque o app
não possui login nem sincronização em nuvem, tornando o backup local a única proteção
contra perda de dados ao trocar ou reinstalar o aplicativo.

Dados vindos de fonte externa (arquivo importado, Open Finance ou agente de IA) complementam os
dados do usuário e nunca os substituem:

- NUNCA sobrescrevem nem apagam, sem confirmação, o que o usuário registrou ou editou;
- a origem de cada lançamento DEVE ser identificável, e o que uma sincronização criou DEVE poder
  ser desfeito;
- em caso de dúvida se dois lançamentos são o mesmo, o app DEVE perguntar em vez de decidir.

### V. Simplicidade e Escopo Enxuto (YAGNI)
O projeto evita abstrações especulativas além do que foi explicitamente combinado. NÃO DEVE haver
scraping de extratos, sincronização multi-dispositivo, ou motores de automação em background que
dependam do app rodando 24/7. As integrações opcionais do Princípio I sincronizam quando o app é
aberto ou quando o usuário pede. Quando uma feature futura é planejada mas ainda não implementada
(ex.: aplicação automática mensal de rendimento sobre reservas de dinheiro guardado), o modelo
de dados pode antecipar essa necessidade, mas a lógica de execução automática só é
construída quando a feature for formalmente especificada e priorizada.

## Technology Stack Constraints

- Runtime: Expo (managed workflow); evitar ejetar para bare workflow ou introduzir
  dependências nativas que exijam dev client customizado, a menos que estritamente
  necessário e justificado no plano técnico da feature correspondente.
- UI: Tamagui é a única biblioteca de componentes; estilização deve seguir o sistema de
  tokens/temas do Tamagui em vez de estilos ad-hoc dispersos.
- Persistência: Drizzle ORM + `expo-sqlite`. Migrations são geradas via `drizzle-kit` e
  aplicadas no boot do app antes de renderizar a navegação principal.
- Nenhuma dependência de serviço externo para telemetria, analytics, crash reporting remoto ou
  feature flags remotos pode ser adicionada — isso violaria o Princípio I.
- O uso de rede só é permitido nos dois casos do Princípio I (enriquecimento e integrações
  opcionais da lista fechada) e DEVE ser justificado no plano técnico (`plan.md`) da feature
  correspondente antes de ser implementado.
- O repositório é público: dados financeiros reais, credenciais e respostas reais de serviços
  externos NÃO DEVEM ser commitados; fixtures de teste são sempre anonimizadas.

## Development Workflow

Este é um projeto de uso pessoal, mantido por uma única pessoa (o próprio usuário/dono
do app), sem equipe, sem processo formal de release ou revisão por terceiros. O fluxo de
trabalho é spec-driven usando o GitHub Spec Kit: toda feature nova passa por
`/speckit-specify` (especificação funcional) e `/speckit-plan` (plano técnico) antes de
`/speckit-implement`. Mudanças que contradigam algum dos Princípios I-V acima exigem uma
emenda explícita a esta constituição antes de prosseguir.

## Governance

Esta constituição tem precedência sobre qualquer prática de desenvolvimento ad-hoc.
Emendas são feitas pelo próprio usuário/mantenedor via `/speckit-constitution`, incluem
justificativa da mudança e atualizam o número de versão conforme versionamento semântico:
MAJOR para remoção ou redefinição incompatível de um princípio existente; MINOR para
adição de um novo princípio ou expansão material de uma seção existente; PATCH para
esclarecimentos, correções de texto ou refinamentos não-semânticos. Especificações
(`spec.md`) e planos técnicos (`plan.md`) gerados pelo Spec Kit devem ser consistentes
com os princípios aqui definidos; qualquer inconsistência descoberta durante
`/speckit-analyze` deve ser resolvida atualizando a spec/plano ou emendando esta
constituição, nunca ignorada silenciosamente.

**Version**: 2.1.0 | **Ratified**: 2026-09-15 | **Last Amended**: 2026-12-26
