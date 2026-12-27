# Servidor pessoal do Trocadin

Liga o app ao seu banco pelo Open Finance. Fica na **sua** conta da Cloudflare, guarda a sua
credencial da Pluggy e só repassa dados ao seu celular: não armazena nem registra nada. O app funciona
normalmente sem ele.

> **Nunca** cole credenciais em conversa, issue ou commit. O arquivo `.dev.vars` é ignorado pelo Git.

## 1. Acesso à Pluggy

1. Entre em [meu.pluggy.ai](https://meu.pluggy.ai) e conecte o seu banco.
2. Em **Acesso à API**, ative o acesso e escolha as conexões liberadas.
3. Tenha à mão o **Client ID**, o **Client Secret** e o código (`itemId`) de cada banco.

O Client Secret vence em 180 dias. Depois disso, gere outro e repita o passo de segredos.

## 2. Conferir o formato dos dados

No computador, com [Node](https://nodejs.org) 22.19 ou mais novo, dentro desta pasta:

```bash
cp .dev.vars.example .dev.vars   # e preencha o Client ID e o Client Secret
npm run probe -- CODIGO_DO_BANCO
```

O resultado mostra só contagens e nomes de campos: nenhum valor, nome, data ou código.

## 3. Publicar na Cloudflare

No app, abra **Mais → Open Finance → Começar** e toque em **Copiar** para ter a chave do app. Passe-a
para o computador por um meio privado, como o seu gerenciador de senhas.

Ative antes a verificação em duas etapas da sua conta. O plano gratuito é suficiente.

```bash
npm ci
npx wrangler login
npx wrangler secret put PLUGGY_CLIENT_ID
npx wrangler secret put PLUGGY_CLIENT_SECRET
npx wrangler secret put APP_TOKEN        # a chave gerada pelo app
npm run deploy
```

O último comando mostra o endereço do servidor, terminado em `.workers.dev`.

## 4. Ligar o app

1. Cole o endereço em **Mais → Open Finance** e toque em **Testar conexão**.
2. Cole o código do banco (`itemId`).
3. Escolha qual cartão do app recebe cada cartão do banco e desde quando buscar.

## Se algo der errado

| Situação | O que fazer |
|---|---|
| Perdi o celular | Troque `APP_TOKEN` na Cloudflare |
| A credencial da Pluggy vazou ou venceu | Gere outra na Pluggy e troque o segredo |
| Quero parar de usar | Desconecte no app, apague o Worker e revogue o acesso na Pluggy |
