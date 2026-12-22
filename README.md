# iziFood

O cliente pede pelo catálogo da loja, a loja aceita e chama um entregador, e o primeiro entregador online da cidade que aceitar busca e entrega. Cada etapa avisa quem precisa saber.

| Endereço | Para quem |
| --- | --- |
| `/` | cliente: lista de lojas |
| `/loja/nome-da-loja` | cliente: cardápio e sacola, é o link que a loja divulga |
| `/pedido/...` | cliente: acompanha o pedido, sem precisar de conta |
| `/painel` | loja e entregador, com login |
| `/admin` | quem opera o iziFood: aprova e bloqueia cadastros |

## Como funciona

| Etapa | Quem faz | Quem é avisado |
| --- | --- | --- |
| `recebido` | cliente pede pelo catálogo, ou loja registra à mão | loja, se veio do catálogo |
| `buscando` | loja chama entregador | entregadores online da cidade |
| `aceito` | entregador aceita | loja |
| `na_loja` | entregador chega para coletar | loja |
| `coletado` | entregador sai com o pedido | loja |
| `entregue` ou `nao_entregue` | entregador encerra | loja |
| `cancelado` | loja cancela, até a coleta | entregador |

Pedido do catálogo espera a loja aceitar ou recusar. Até lá, o cliente pode cancelar, e o painel aberto toca de tempos em tempos.

No Pix, o cliente recebe o código com o valor pronto quando a loja aceita, e o dinheiro cai direto na chave da loja. A loja confere no banco dela e toca em "Recebi o Pix". Só depois disso pode chamar o entregador.

A loja também pode marcar o pedido como pronto (avisa o entregador), e o entregador pode desistir até a coleta (avisa a loja e chama outros).

Antes de aceitar, o entregador vê só a loja, o bairro, a taxa e a forma de pagamento. Nome, telefone e endereço do cliente aparecem no aceite e somem quando a entrega termina.

## Tecnologia

- App: React, TypeScript e Vite, instalável no celular (PWA)
- Banco, login e tempo real: Supabase
- Notificação com o app fechado: Web Push, enviada pela função `enviar-push`

As regras ficam em `supabase/migrations`. O app nunca escreve direto em `pedidos`, só chama funções como `aceitar_pedido`. Quem não tem login não lê nenhuma tabela, só usa as funções públicas do catálogo.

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
6. No Supabase, em Authentication > URL Configuration, coloque em Site URL o endereço publicado com `/painel` no final.

A hospedagem precisa devolver `index.html` para qualquer caminho. Para Vercel e Netlify isso já está configurado no repositório.

O e-mail padrão do Supabase tem limite baixo de envio. Antes de abrir para o público, configure um SMTP próprio em Authentication.

## Aprovar cadastros

Loja só aparece no catálogo, e entregador só recebe entrega, depois de aprovado em `/admin`. Para liberar a sua conta, crie o login no app e rode no SQL Editor:

```sql
insert into privado.administradores select id from auth.users where email = 'SEU_EMAIL';
```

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

## Ainda não tem

- Confirmação automática do Pix e cartão pelo app: a loja confere o Pix, e o cartão passa na entrega. Automatizar exige conta em um provedor de pagamento.
- Aviso para o cliente com a página fechada: ele acompanha pelo link do pedido.
- Repasse da taxa ao entregador: a loja acerta com ele por fora.
