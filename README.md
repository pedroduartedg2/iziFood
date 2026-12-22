# iziFood

App que liga o negócio ao entregador. A loja registra o pedido e chama; o primeiro entregador online da cidade que aceitar busca na loja e leva ao cliente. Cada etapa avisa o outro lado na hora.

Este é o primeiro passo. O próximo é o catálogo, onde o cliente final faz o pedido.

## Como funciona

| Etapa | Quem faz | Quem é avisado |
| --- | --- | --- |
| `recebido` | loja salva o pedido | ninguém |
| `buscando` | loja chama entregador | entregadores online da cidade |
| `aceito` | entregador aceita | loja |
| `na_loja` | entregador chega para coletar | loja |
| `coletado` | entregador sai com o pedido | loja |
| `entregue` ou `nao_entregue` | entregador encerra | loja |
| `cancelado` | loja cancela, até a coleta | entregador |

A loja também pode marcar o pedido como pronto (avisa o entregador), e o entregador pode desistir até a coleta (avisa a loja e chama outros).

Antes de aceitar, o entregador vê só a loja, o bairro, a taxa e a forma de pagamento. Nome, telefone e endereço do cliente aparecem no aceite e somem quando a entrega termina.

## Tecnologia

- App: React, TypeScript e Vite, instalável no celular (PWA)
- Banco, login e tempo real: Supabase
- Notificação com o app fechado: Web Push, enviada pela função `enviar-push`

As regras ficam em `supabase/migrations`. O app nunca escreve direto em `pedidos`, só chama funções como `aceitar_pedido`.

## Colocar no ar

1. Crie um projeto em https://supabase.com.
2. Envie o banco:

   ```bash
   npm install
   npx supabase login
   npx supabase link
   npx supabase db push
   ```

3. Copie `.env.example` para `.env.local` e preencha a URL e a chave pública do projeto.
4. Rode com `npm run dev`. Loja e entregador precisam de navegadores ou perfis separados para testar no mesmo computador.
5. Publique a pasta `dist` (gerada por `npm run build`) em qualquer hospedagem estática com HTTPS, com as mesmas variáveis do `.env.local`.
6. No Supabase, em Authentication > URL Configuration, coloque o endereço publicado em Site URL.

O e-mail padrão do Supabase tem limite baixo de envio. Antes de abrir para o público, configure um SMTP próprio em Authentication.

## Ligar o push

Sem esta parte, os avisos chegam só com o app aberto.

1. Gere as chaves:

   ```bash
   npx web-push generate-vapid-keys
   ```

2. Coloque a chave pública em `VITE_VAPID_PUBLICA` e gere o app de novo.
3. Invente um segredo longo e publique a função:

   ```bash
   npx supabase secrets set VAPID_PUBLICA=... VAPID_PRIVADA=... VAPID_CONTATO=mailto:voce@exemplo.com PUSH_SEGREDO=...
   npx supabase functions deploy enviar-push
   ```

4. No SQL Editor, conte ao banco onde está a função, com o mesmo segredo:

   ```sql
   select vault.create_secret('https://SEU-PROJETO.supabase.co/functions/v1/enviar-push', 'push_url');
   select vault.create_secret('O_MESMO_PUSH_SEGREDO', 'push_segredo');
   ```

No iPhone, notificação só funciona com o app adicionado à Tela de Início (iOS 16.4 ou mais novo).

## Testes

Com Docker instalado:

```bash
npm run banco
npm run banco:testar
```

## Para o catálogo

- Criar as tabelas de produtos e uma função que registre o pedido com `origem = 'catalogo'` e `status = 'recebido'`, avisando a loja.
- Daí em diante o fluxo já existe: a loja toca em "Chamar entregador".
