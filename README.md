# iziFood

O cliente pede pelo catálogo da loja, a loja aceita e chama um entregador, e o primeiro entregador online da cidade que aceitar busca e entrega. Cada etapa avisa quem precisa saber.

| Endereço | Para quem |
| --- | --- |
| `/` | cliente: busca, pedidos recentes e lojas da cidade |
| `/buscar`, `/pedidos`, `/perfil` | cliente: lojas e itens, pedidos feitos, conta opcional e dados de entrega |
| `/nome-da-loja` | cliente: cardápio e sacola, é o link que a loja divulga |
| `/sobre` | página para divulgar: explica o iziFood para loja, entregador e cliente |
| `/representante` | leva a `vendas.izifood.app`, a área do representante, com login: documentos, links e preços. Quem opera libera o e-mail, escolhe as cidades de cada um e envia os PDFs em `/admin`, aba Representantes. As demonstrações abrem na cidade escolhida: `/demo?cidade=tombos-mg` |
| `/apresentar` | representante: prepara a visita e apresenta com o nome, o logo e a cor da loja. Fica só no aparelho dele |
| `/pedido/...` | cliente: acompanha o pedido, sem precisar de conta |
| `/painel` | loja e entregador, com login |
| `/convite/...` | quem foi chamado para a equipe ou para ser entregador fixo |
| `/admin` | quem opera o iziFood: vê o movimento do dia e os pedidos parados, acha um pedido pelo número, aprova cadastros e cuida da cobrança |

## Como funciona

| Etapa | Quem faz | Quem é avisado |
| --- | --- | --- |
| `recebido` | cliente pede pelo catálogo, ou loja registra à mão ou no balcão | loja, se veio do catálogo; o resto da equipe, se veio do balcão |
| `buscando` | loja chama entregador | entregadores online da cidade |
| `aceito` | entregador aceita | loja |
| `na_loja` | entregador chega para coletar | loja |
| `coletado` | entregador ou a própria loja sai com o pedido | loja, se foi o entregador |
| `entregue` ou `nao_entregue` | quem levou encerra | loja, se foi o entregador |
| `cancelado` | loja cancela, até a coleta | entregador |

Quem escolhe buscar na loja não paga taxa nem passa por entregador: a loja marca "Pronto para retirar", o cliente é avisado, e ela encerra em "Cliente retirou". A loja liga a retirada em Entrega e retirada.

Pedido do catálogo espera a loja aceitar ou recusar. Até lá, o cliente pode cancelar, e o painel aberto toca de tempos em tempos.

Quem pediu pode ligar os avisos na página do pedido, sem conta, e recebe o andamento com o app fechado. O aparelho sai do banco quando o pedido termina.

No Pix, o cliente recebe o código com o valor pronto quando a loja aceita, e o dinheiro cai direto na chave da loja. A loja confere no banco dela e toca em "Recebi o Pix". Só depois disso pode chamar o entregador. Se a loja ligar a conta dela do Mercado Pago, a pessoa paga ao fechar o pedido, ele só chega na loja depois de pago, e o valor volta sozinho se ela recusar, cancelar ou não responder. Veja [Pix automático e cartão](#pix-automático-e-cartão).

A entrega só aparece para os entregadores quando a loja toca em "Pronto, chamar entregador". Assim ninguém fica esperando na porta. O entregador pode desistir até a coleta (avisa a loja e chama outros).

A loja também pode levar por conta própria. Em Loja > Entrega e retirada, ela escolhe quem leva os pedidos. Com "A própria loja", o botão principal do pedido vira "Saiu para entrega", e ela mesma encerra em "Entreguei". Nas outras, "Nós vamos levar" aparece em cada pedido, inclusive depois de já ter chamado entregador e ninguém ter aceitado. A taxa fica com a loja, e não há acerto de dinheiro.

No cadastro, a loja diz quem entrega. Se for ela mesma, os botões de chamar entregador do iziFood somem, e o banco também recusa. Os entregadores que ela convidou para a equipe continuam podendo ser chamados. Dá para mudar em Entrega, nos ajustes da loja.

Em "Novo pedido", a loja escolhe os produtos do catálogo, e o total soma os itens e a entrega. Dá para mudar o total ou escrever à mão o que não está no catálogo.

Antes de aceitar, o entregador vê só a loja, o bairro (e a cidade, se for outra), a taxa e a forma de pagamento. Nome, telefone e endereço do cliente aparecem no aceite e somem quando a entrega termina.

## Lojas

- **Link próprio:** quem chega por `/nome-da-loja` vê só aquela loja, com logo e sem caminho para as concorrentes. A loja baixa o QR Code pronto para imprimir. No WhatsApp e nas redes, o link aparece com nome, descrição e logo (função `api/previa.ts`, só na Vercel).
- **Unidades:** um login cuida de várias. Cada unidade tem endereço, pedidos, link e fatura próprios, e pode nascer com o cardápio copiado.
- **Equipe:** opcional. O padrão é só o dono. Atendente cuida dos pedidos, abre a loja e marca produto em falta. Gerente também muda cardápio e preços. Chave Pix, equipe e cobrança são só do dono.
- **Vendas:** na aba Vendas, dono e gerente veem hoje, 7 dias e o mês, com o total por dia e os produtos que mais saem. Conta o que foi entregue, no fuso da loja. Atendente vê só o dia.
- **Baixa em vários:** em Pedidos, com dois ou mais em aberto, a equipe marca os que já foram entregues, confere quanto entrou em dinheiro e no cartão e encerra todos com uma confirmação (`dar_baixa`). Vale também para quem saiu sem ninguém marcar. O que outro aparelho já encerrou, ou ainda falta pagar, fica de fora.
- **Três jeitos de ver os pedidos:** Quadro (colunas), Lista (um por linha, com o próximo passo e a caixa para dar baixa em vários) e Saídas. O aparelho lembra a escolha. Em Saídas, os pedidos para levar ficam juntos por bairro: a equipe marca, diz quem leva (`sair_em_grupo`, que guarda o nome em `pedidos.levado_por`) ou chama entregadores do app para todos (`chamar_em_grupo`). Na rua, cada pessoa aparece com os pedidos, o dinheiro para trazer, já somado ao troco que levou, e um botão para dar baixa em tudo na volta. O nome só aparece para a equipe da loja.
- **Rotas:** com o local da loja marcado (`marcar_loja`), Saídas sugere quais pedidos levar juntos e em que ordem (`src/lib/rota.ts`: distância em linha reta corrigida, com peso para quem espera há mais tempo). A equipe pode mudar a ordem. O local de cada endereço não usa mapa pago: vem do cliente, quando ele marca que está lá (`marcar_local`), ou da porta, quando quem leva toca em Entreguei (`privado.locais`, com uma chave no lugar do endereço escrito). Sem local exato, vale o meio das entregas do bairro; sem isso, a tela pede para conferir a ordem. Quem leva sem usar o app abre `/rota/:saida` pelo link do WhatsApp, sem conta, e marca cada entrega (`marcar_parada`). O cliente vê se é a próxima parada, e o pedido só encerra quando a loja dá baixa. A rota abre inteira no Google Maps, em partes de quatro paradas, que é o limite dele no navegador do celular.
- **Campanhas:** em Vendas > Campanhas, dono e gerente veem de onde vêm os pedidos do cardápio e quanto cada campanha vendeu. O app lê `utm_source`, `utm_medium`, `utm_campaign`, `utm_content` e `utm_term`, os códigos de clique do Google e do TikTok, o site de onde a pessoa veio e o navegador do Instagram, do Facebook e do TikTok (`src/lib/origem.ts`). Quem clica e pede em até 7 dias, no mesmo aparelho, conta para a campanha. A tela cria a campanha, dá um link para cada lugar, faz o QR Code do panfleto e compara o que foi gasto com o que vendeu. O banco guarda as visitas somadas por dia e a origem de cada pedido, sem dizer quem clicou.
- **Cupons:** dono e gerente criam um código com desconto em porcentagem ou em reais, com mínimo, prazo e limite de usos opcionais. O desconto é só nos produtos, e o banco confere tudo de novo na hora do pedido. Pedido cancelado devolve o uso.
- **Avaliações:** depois da entrega, quem pediu dá de 1 a 5 estrelas na página do pedido, por até 30 dias. A média e os comentários ficam na aba Vendas, só para a loja.
- **Cidades:** nos cadastros, estado e cidade são listas com busca e todos os municípios do Brasil (`src/lib/cidades.json`). Na página inicial aparecem só as cidades com loja ou onde alguma loja entrega, já na de quem acessa: `api/local` usa a cidade que a Vercel descobre pelo IP e, se lá não houver loja, a mais perto em até 100 km. Se a pessoa permitir a localização do aparelho, ela acerta a cidade; a conta é feita no navegador (`src/lib/coordenadas.ts`). Nada é guardado.
- **Entrega em outras cidades:** em Loja > Entrega e retirada, a loja soma cidades de até 100 km, cada uma com uma taxa só ou com taxa por bairro, como na cidade dela. Quem mora na vizinha acha a loja na página inicial, confirma a cidade ao pedir e paga a taxa de lá, que o banco confere. Quem entrega continua sendo da cidade da loja, onde é a coleta, e vê a cidade do cliente antes de aceitar.
- **Cor da loja:** cada loja escolhe a cor da página dela e da página do pedido, ou usa a cor que o app acha no logo. O tema inteiro sai dessa cor, sempre com contraste para ler (`src/lib/cores.ts`).
- **Comanda:** o ícone de impressora no pedido abre a impressão do aparelho, com letras grandes, para papel de 58 ou 80 mm. Em Loja > Impressão da comanda, o computador da cozinha pode imprimir sozinho cada pedido que entra em preparo. Para não abrir a janela de confirmação, o Chrome precisa ser aberto com `--kiosk-printing`.
- **Conta de quem pede:** opcional. Os pedidos feitos com a conta aberta ficam nela, os que já estavam no aparelho entram junto, e o endereço vai para `privado.clientes`. Loja e entregador não veem de que conta o pedido veio. Ao sair, tudo isso deixa o aparelho; ao excluir a conta, os dados saem também dos pedidos.
- **Busca:** acha lojas e itens de todas elas, sem ligar para acento, pontuação ou plural (`buscar_produtos`).
- **Hora marcada:** com o horário automático ligado, o cliente pode escolher um horário nos próximos 7 dias, mesmo com a loja fechada. O banco lembra a loja 50 minutos antes (`pg_cron`, a cada 5 minutos).
- **Celular e computador:** as telas mudam de forma a partir de 960 px. No computador, a sacola fica ao lado do cardápio, os pedidos da loja viram três colunas (novos, em preparo, prontos e a caminho) e o QR Code do Pix já aparece aberto.
- **Cartão fidelidade:** a cada tantos pedidos entregues com o mesmo celular, o cliente ganha um cupom de uso único, que entra sozinho na próxima sacola.
- **Balcão:** para quem atende na loja. A pessoa toca nos produtos, escolhe o pagamento e o pedido vai direto para o preparo, com comanda e tudo, mesmo com o catálogo fechado. Dá para deixar para receber na hora de entregar, e o Pix mostra o QR Code com o valor. O aparelho que ficou no Balcão abre direto nele. Entra em Vendas, sem comissão nem cartão fidelidade.
- **Planilha:** na aba Vendas, dono e gerente baixam os pedidos entregues de um mês em CSV, sem dados de quem pediu.
- **Achar um pedido:** a aba Vendas e a aba Ganhos têm busca nos pedidos encerrados, por nome de quem pediu ou por número.
- **Entregadores fixos:** entram por convite e a loja escolhe, em cada pedido, se chama os dela ou todos da cidade.

## Cobrança das lojas

Em `/admin`, na aba Cobrança, você define comissão, mensalidade ou as duas. Tudo começa em zero.

- A comissão é sobre os produtos de pedidos entregues ou retirados que vieram da lista de lojas do iziFood (quem tocou na loja na lista ou na busca), já com o desconto do cupom. Taxa de entrega, pedidos pelo link da loja ou pela mesa e pedidos registrados à mão ou no balcão não entram.
- Loja nova tem um período grátis, contado da aprovação. A mensalidade começa no primeiro mês inteiro depois dele.
- A fatura fecha sozinha no dia 1º. O dono é avisado ao fechar, 3 dias antes, no dia do vencimento e no último dia da tolerância.
- Plano anual: 12 meses de mensalidade pagos de uma vez. A loja assina em Plano e faturas, ou você registra no cadastro dela quando já recebeu por fora. Sem cartão, a renovação aparece 30 dias antes, os avisos vão 30, 15, 7, 3 e 1 dia antes e no último dia, e continuam por 30 dias depois. Vencido, a loja não recebe pedidos novos até renovar. Comissão e avisos no WhatsApp seguem na fatura do mês.
- Renovação automática: com o segredo `MP_PUBLIC_KEY`, a loja cadastra um cartão de crédito em Plano e faturas. Todo mês, no dia do vencimento (nunca antes do dia 5), o Mercado Pago cobra o que estiver em aberto, e o plano anual entra na última cobrança antes de vencer. A loja recebe o valor 3 dias antes (7 no anual), troca o cartão e desliga quando quiser. Se o cartão não passar, ela é avisada e paga com Pix. Cobrança a mais é devolvida sozinha.
- Com o segredo `MP_ACCESS_TOKEN` (veja Pix automático e cartão), a loja paga por Pix no painel, o dinheiro cai na sua conta do Mercado Pago e a fatura fica paga sozinha. Sem ele, a loja paga na sua chave Pix e toca em "Já paguei", e você confirma.
- Passado o vencimento mais a tolerância, o catálogo da loja fecha até ela pagar.
- Dá para combinar um preço diferente com uma loja, em Cadastros.

## Tecnologia

- App: React, TypeScript e Vite, instalável no celular (PWA)
- Banco, login e tempo real: Supabase
- Notificação com o app fechado: Web Push, enviada pela função `enviar-push`. Quem tem mais de um app no celular recebe cada aviso só no app dele

As regras ficam em `supabase/migrations`. O app nunca escreve direto em `pedidos`, só chama funções como `aceitar_pedido`. Quem não tem login não lê nenhuma tabela, só usa as funções públicas do catálogo.

## Colocar no ar

1. Crie um projeto em https://supabase.com.
2. Envie o banco:

   ```bash
   npm install
   npx supabase login
   npx supabase link
   npx supabase db push
   npx supabase functions deploy enviar-push link-senha pix emails
   ```

3. Coloque a URL e a chave pública do projeto em `src/projeto.ts`. Para usar outro projeto só no seu computador, copie `.env.example` para `.env.local`.
4. Rode com `npm run dev`. Loja e entregador precisam de navegadores ou perfis separados para testar no mesmo computador.
5. Publique a pasta `dist` (gerada por `npm run build`) em qualquer hospedagem estática com HTTPS.
6. No Supabase, em Authentication > URL Configuration, coloque em Site URL o endereço publicado com `/painel` no final e, em Redirect URLs, o mesmo endereço com `/**`.

A hospedagem precisa devolver `index.html` para qualquer caminho. Para Vercel e Netlify isso já está configurado no repositório. O endereço oficial é `https://izifood.app`, ligado na Vercel e liberado no Supabase (Authentication > URL Configuration). `izifood.vercel.app` continua abrindo o mesmo app.

São quatro apps no mesmo site, e o endereço diz qual é (`src/lib/apps.ts`):

| Endereço | App | Manifesto |
| --- | --- | --- |
| `izifood.app` | iziFood, para quem pede | `public/manifest.webmanifest` |
| `loja.izifood.app` | iziFood Loja | `public/loja.webmanifest` |
| `entrega.izifood.app` | iziFood Entrega | `public/entrega.webmanifest` |
| `vendas.izifood.app` | iziFood Vendas, a área do representante | `public/vendas.webmanifest` |

Cada um é instalado separado, com nome, ícone, login e avisos próprios. Na Vercel, cada endereço recebe a própria página, já com o nome certo para instalar (`vite.config.js` e `vercel.json`). Os quatro endereços ficam ligados ao mesmo projeto na Vercel, e os quatro entram em Redirect URLs no Supabase. No computador, use `localhost`, `loja.localhost`, `entrega.localhost` e `vendas.localhost`. Em qualquer outro endereço, tudo funciona junto, com o painel em `/painel`.

O e-mail padrão do Supabase só chega para quem é da equipe do projeto. Para outras pessoas criarem conta, configure um SMTP próprio em Authentication ou, só para testar, desligue a confirmação de e-mail. Os textos dos e-mails ficam em `supabase/templates` e são colados à mão em Authentication > Emails.

O botão do Google aparece quando o provedor e a confirmação de e-mail estão ligados no Supabase. Nos quatro endereços oficiais, o Google volta direto para o app, em `/entrar/google`, e por isso mostra o nosso domínio, não o do Supabase (`src/lib/google.ts`). Cada endereço precisa estar em Authorized redirect URIs, no Google Cloud, e o ID do cliente é o de `src/projeto.ts`. Em qualquer outro endereço, a volta passa pelo Supabase. Para testar em outro, use `VITE_GOOGLE_CLIENTE`.

## E-mails

As capas ficam em `public/emails`, feitas com os desenhos do site, e o desenho do e-mail na função `emails`. Os modelos de login (`supabase/templates`) usam o mesmo desenho.

Cadastro recebido, conta aprovada ou suspensa, faturas, plano anual, mudança de preço, equipe e WhatsApp desconectado também chegam por e-mail. Pedido novo só vai por e-mail quando nenhum celular da loja está com os avisos ligados, no máximo um por hora. O banco guarda a fila (`privado.emails`) e a função `emails` envia pelo Resend, de `avisos@izifood.app`, a cada minuto. Precisa do segredo `RESEND_API_KEY` em Edge Functions > Secrets, com permissão só de envio. Sem ele, a fila espera por até 2 dias.

## Aprovar cadastros

Loja só aparece no catálogo, e entregador só recebe entrega, depois de aprovado em `/admin`. Para liberar a sua conta, crie o login no app e rode no SQL Editor:

```sql
insert into privado.administradores select id from auth.users where email = 'SEU_EMAIL';
```

A loja que o representante usa para mostrar o app fica como demonstração: em `/admin`, abra a loja e toque em "Usar só para demonstração". Ela sai da lista, da busca e das cidades, e continua abrindo pelo link.

Entregador só aparece para aprovar depois de completar o cadastro: PDF da CNH digital (moto e carro), contato de emergência e o aceite de que trabalha por conta própria. MEI e seguro são opcionais. Com CNH vencida, ele não fica online nem aceita entrega. Quem opera o iziFood abre o PDF, que fica num balde privado, e confere: o app não consulta o Detran. Trocar a CNH leva o cadastro de volta para a aprovação.

## Conta de cada pessoa

O botão no canto do topo mostra quem entrou. Ali a pessoa muda nome, foto e senha, sai ou exclui a conta. O nome vale na equipe das lojas e no perfil de entregador. A foto fica no bucket público `pessoas`, com endereço aleatório, e só a própria pessoa troca ou apaga.

Enquanto está com o pedido, a foto do entregador aparece para quem pediu. Em Ganhos, ele vê os ganhos de hoje, dos últimos 7 dias e do mês. O que ele entregou em dinheiro aparece à parte, até a loja confirmar o acerto.

## Dinheiro da entrega

Pedido pago em dinheiro termina para o cliente na entrega, mas fica em aberto entre o entregador e a loja:

1. Ao pegar o pedido, o entregador diz se o troco é da loja ou dele.
2. Depois da entrega, o app mostra quanto devolver, já sem a taxa. Troco da loja: total mais troco menos taxa. Troco dele, ou sem troco: total menos taxa. Não entregou: só o troco da loja.
3. A loja toca em Recebi o dinheiro, e a taxa entra nos ganhos dele. Antes disso, ele pode avisar em Já devolvi.

Com dinheiro na mão, ele só aceita entregas da mesma loja. Avisar que devolveu libera, e a loja dizer que não recebeu trava de novo e avisa quem opera o iziFood. Em `/admin`, Entregadores, ficam os acertos contestados ou parados há mais de 3 horas.

## Avaliações

Quem recebeu dá uma nota à loja e, se houve entrega, outra a quem levou. A média aparece a partir de 5 notas: a da loja na lista e no catálogo; a de quem entrega para ele mesmo, para a loja e para quem está esperando o pedido. É só informação, nada é bloqueado por nota.

## Quem esqueceu a senha

Em `/admin`, o botão Nova senha gera um link para mandar pelo WhatsApp. Serve uma vez e vale 1 hora. Funciona sem e-mail configurado (função `link-senha`).

## Ligar o push

Sem esta parte, os avisos chegam só com o app aberto.

No SQL Editor, conte ao banco onde está a função e faça a primeira chamada, que cria as chaves:

```sql
select vault.create_secret('https://SEU-PROJETO.supabase.co/functions/v1/enviar-push', 'push_url');
select net.http_post(url := 'https://SEU-PROJETO.supabase.co/functions/v1/enviar-push');
```

A resposta "não autorizado" nessa chamada é esperada. Os segredos nascem no servidor e ficam no Vault, então não há nada para copiar.

### Instalar o app

É um PWA só, para quem pede, para a loja e para quem entrega. Chrome, Edge e Android instalam com um toque; no iPhone, no Safari do Mac e nos navegadores do Instagram e do Facebook, o app mostra o passo a passo (`src/lib/instalar.ts`). O convite flutua num canto, some por 14 dias se a pessoa fechar, e o botão fica sempre em Perfil e em Loja. Aberto pelo ícone, começa no painel para quem trabalha com o iziFood e na lista de lojas para os outros. No iPhone, o app instalado não enxerga o que está no Safari: por isso o painel usa `painel.webmanifest`, que já começa nele, e a pessoa entra de novo.

No iPhone, notificação só funciona com o app adicionado à Tela de Início (iOS 16.4 ou mais novo).

## Pix automático e cartão

Opcional. Cada loja liga a própria conta do Mercado Pago em Loja > Pix automático e cartão, e o dinheiro cai direto nela. Sem isso, o Pix continua conferido à mão, na chave da loja. O ajuste só aparece depois destes passos, feitos uma vez por quem opera o iziFood:

1. Em https://www.mercadopago.com.br/developers/panel/app, crie uma aplicação com Checkout Transparente e a API de Orders.
2. Nos detalhes da aplicação, coloque `https://SEU-PROJETO.supabase.co/functions/v1/pix` em URLs de redirecionamento e ligue o PKCE.
3. Em Webhooks, no modo de produção, coloque o mesmo endereço e marque o evento Order (Mercado Pago). Copie a assinatura secreta.
4. No Supabase, em Edge Functions > Secrets, crie `MP_CLIENT_ID`, `MP_CLIENT_SECRET` e `MP_WEBHOOK_SECRET`.
5. Para receber as faturas das lojas do mesmo jeito, crie também `MP_ACCESS_TOKEN`, com o Access Token de produção da aplicação. A conta precisa ter uma chave Pix. Com `MP_PUBLIC_KEY`, a Public Key de produção da mesma aplicação, as lojas também podem ligar a renovação automática no cartão.

A função `pix` é a única que fala com o Mercado Pago. Ela precisa ficar sem verificação de JWT, porque recebe os avisos dele, e confere a assinatura de cada um. O acesso de cada loja fica no Vault e é renovado sozinho. A cada 5 minutos o banco confere cobranças abertas e devoluções pendentes, para o caso de um aviso se perder. As rotinas usam `push_url` e `push_segredo`, então ligue o push antes.

O código do pedido vale 1 hora, o da fatura vale 1 dia, e a tela do cliente pede outro se vencer. Se o Mercado Pago recusar ou estiver fora do ar, aparece o Pix na chave da loja. O endereço do site e o do Mercado Pago estão no começo de `supabase/functions/pix/index.ts`.

### Pagar ao fechar o pedido

Com Pix automático ou cartão no app, o pedido nasce com `a_pagar`: a loja não vê, não é avisada e não conta no prazo dela. Quando o Pix cai ou o cartão é aprovado, `privado.mandar_para_loja` tira a marca, e ele vira um pedido novo. Sem pagamento em 20 minutos, é cancelado sozinho.

- **Pix:** cai na hora. Se a loja recusar ou não responder, a função `pix` devolve, e o dinheiro sai do saldo da loja no Mercado Pago. Se o código não puder ser gerado, o pedido vai para a loja assim mesmo, e a pessoa paga na chave dela depois do aceite.
- **Cartão:** o valor fica reservado (`capture_mode: manual`), e a situação da cobrança é `reservada`. A loja aceitou, a função cobra. Recusou ou não respondeu, ela libera. O Mercado Pago segura a reserva por 5 dias e só cobra o total: se faltar um item, cobra tudo e devolve a diferença. Se a reserva se perder depois do aceite, o pedido passa para a maquininha e a loja é avisada.
- **Como antes:** Pix conferido à mão, dinheiro, maquininha, balcão e pedido lançado pela loja.

### Cartão de crédito no app

Usa a mesma conta, e cada loja decide: o dono liga na mesma janela, depois de ler sobre a taxa e a contestação. É só crédito, à vista. A pessoa coloca o cartão ao fechar o pedido, no formulário do Mercado Pago (Card Payment Brick), que entra na página só nessa hora. O número do cartão vai do navegador direto para eles. A função `pix` recebe um código de uso único, o e-mail e o CPF, repassa e não guarda.

Se o banco pedir, a confirmação dele aparece dentro da tela do pedido. Recusado, a pessoa tenta outro cartão ou troca para Pix ou maquininha, até 5 tentativas por pedido. Compra contestada vira aviso para o dono.

**Cartão guardado:** quem entrou na conta pode marcar "Guardar este cartão" ao pagar. Na próxima compra na mesma loja, digita só o código de segurança, que o Mercado Pago pede sempre. O cartão fica no cadastro de clientes da conta da loja no Mercado Pago, então não serve em outra loja. Aqui ficam a bandeira, os 4 últimos números, a validade e o código deles (`privado.cartoes`), e só depois de um pagamento aprovado. A pessoa apaga em Perfil, Meus cartões. Apagar ou excluir a conta apaga também no Mercado Pago, e de hora em hora o banco tenta de novo o que falhou. Se a loja desligar o Mercado Pago, os cartões guardados nela somem do iziFood, mas o cadastro na conta dela continua lá.

## Testes

Com Docker instalado:

```bash
npm run banco
npm run banco:testar
```

O GitHub faz o mesmo a cada envio (`.github/workflows/testes.yml`): monta o app e testa o banco do zero.

## Ainda não tem

- Parcelar no app: é só crédito, à vista. O cartão guardado vale só na loja em que foi usado.
- Comissão retida na hora do pedido: ela vem na fatura do mês. Reter exige a divisão de pagamento do Mercado Pago.
- Repasse da taxa ao entregador: a loja acerta com ele por fora.
