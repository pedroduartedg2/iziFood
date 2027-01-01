import { type ReactNode, useEffect } from "react";
import { Link } from "react-router";
import { LinksLegais, Marca } from "../componentes/Base";
import { lerPedidos } from "../lib/aparelho";
import { ATUALIZADO_EM, DOCUMENTO, EMAIL, EMPRESA } from "../lib/legal";
import { ApagarDados } from "./cliente/ApagarDados";

const contato = EMAIL
  ? <>pelo e-mail <a href={`mailto:${EMAIL}`}>{EMAIL}</a></>
  : "pelos canais de atendimento do iziFood";

type Secao = [titulo: string, corpo: ReactNode];

function Documento({ titulo, intro, secoes }: { titulo: string; intro: ReactNode; secoes: Secao[] }) {
  useEffect(() => {
    const antes = document.title;
    document.title = `${titulo} | iziFood`;
    window.scrollTo(0, 0);
    return () => void (document.title = antes);
  }, [titulo]);
  return (
    <div className="painel">
      <header className="topo">
        <Link className="logo" to="/"><Marca /></Link>
      </header>
      <main className="estreito documento">
        <h1>{titulo}</h1>
        <small>Atualizado em {ATUALIZADO_EM}. {EMPRESA}{DOCUMENTO && `, ${DOCUMENTO}`}</small>
        {intro}
        {secoes.map(([nome, corpo]) => (
          <section key={nome}>
            <h2>{nome}</h2>
            {corpo}
          </section>
        ))}
        <LinksLegais />
      </main>
    </div>
  );
}

export function Termos() {
  return (
    <Documento
      titulo="Termos de uso"
      intro={
        <p>
          O iziFood liga quem quer pedir, as lojas e quem entrega. Ele é oferecido por {EMPRESA}. Ao criar uma conta ou
          fazer um pedido, você concorda com estes termos. O uso dos seus dados está na{" "}
          <Link to="/privacidade">Política de privacidade</Link>.
        </p>
      }
      secoes={[
        ["O papel de cada um", (
          <ul>
            <li><b>A loja</b> vende, prepara e responde pelos produtos, preços, prazos e pela nota fiscal.</li>
            <li><b>O entregador</b> busca o pedido na loja e leva até o cliente. Ele trabalha por conta própria, escolhe quando fica online e quais entregas aceita.</li>
            <li><b>O iziFood</b> oferece o catálogo, os pedidos e os avisos. Não prepara, não vende e não transporta os produtos.</li>
          </ul>
        )],
        ["Para quem faz um pedido", (
          <ul>
            <li>Não precisa criar conta. Se quiser, com ela seus pedidos e seus endereços aparecem em qualquer aparelho. Informe nome, celular e endereço corretos, para o pedido chegar. Se a loja aceitar retirada, você pode buscar no balcão, sem taxa.</li>
            <li>O pedido vale depois que a loja aceita. Até lá, você pode cancelar pelo app. Se ela não responder em 15 minutos, ou até 15 minutos antes da hora marcada, ele é cancelado sozinho.</li>
            <li>Quando a loja usa o pagamento automático, você paga ao fechar o pedido, e ele só vai para a loja depois disso. Sem o pagamento em 20 minutos, ele é cancelado sozinho.</li>
            <li>Na entrega feita por um entregador, diga o código de 4 números que aparece no seu pedido. Só diga quando o pedido estiver na sua mão.</li>
            <li>Uma loja pode deixar de aceitar seus pedidos pelo app, por exemplo depois de pedidos falsos ou não pagos.</li>
            <li>Depois que a loja aceita, combine o cancelamento direto com ela. O telefone está na página do pedido.</li>
            <li>Se um item acabar, a loja pode tirar só ele. Seu total diminui, e você pode aceitar ou cancelar o pedido pelo app.</li>
            <li>A hora prometida é uma previsão da loja. Se ela mudar, o app avisa.</li>
            <li>Se a loja aceitar hora marcada, o horário que você escolhe é uma previsão. Quem cumpre é a loja.</li>
            <li>No cartão fidelidade, contam os pedidos entregues com o mesmo celular, na mesma loja. O prêmio vale uma vez, por 60 dias, só nos produtos.</li>
            <li>Cupons são criados pela loja, valem para os produtos e seguem as regras mostradas na sacola.</li>
            <li>Depois de receber, você pode dar uma nota à loja e outra à entrega. Com 5 notas ou mais, a média aparece no app. O comentário só a loja vê.</li>
            <li>Problemas com o pedido, trocas e devoluções são resolvidos com a loja. Se não conseguir, fale com a gente.</li>
            <li>Seus direitos pelo Código de Defesa do Consumidor continuam valendo.</li>
          </ul>
        )],
        ["Pagamento do pedido", (
          <ul>
            <li>Você paga direto à loja: por Pix, com cartão de crédito no app, se ela aceitar, ou na entrega com cartão ou dinheiro. O dinheiro não passa pelo iziFood.</li>
            <li>No Pix, a loja confere o pagamento antes de seguir com o pedido. Se ela ligou o Mercado Pago, você paga ao fechar o pedido e a confirmação é automática. Se a loja recusar ou não responder, a devolução é pedida na hora. Confira o nome de quem recebe antes de pagar.</li>
            <li>No cartão pelo app, o valor fica reservado quando você fecha o pedido, e a cobrança, à vista, só sai quando a loja aceita. Se ela recusar ou não responder, nada é cobrado, e o seu banco libera o valor reservado no prazo dele. Quem processa é o Mercado Pago, e o seu banco pode pedir uma confirmação.</li>
            <li>Se um pedido já pago for cancelado, ou se você tirar um item que faltou, quem devolve o valor é a loja. Com o Mercado Pago, a devolução é pedida na hora, e o app avisa se ela não der certo. No cartão, o valor pode aparecer só na próxima fatura.</li>
            <li>Com uma conta, você pode guardar o cartão para a próxima compra na mesma loja. O código de segurança é pedido sempre. Para apagar, abra Perfil, Meus cartões.</li>
          </ul>
        )],
        ["Para lojas", (
          <ul>
            <li>O cadastro passa por uma conferência antes de a loja aparecer no catálogo.</li>
            <li>Mantenha preços, fotos, horários e disponibilidade corretos, e use só fotos que você pode usar.</li>
            <li>Siga as regras sanitárias, fiscais e de defesa do consumidor. Bebida alcoólica só para maiores de 18 anos.</li>
            <li>O desconto dos cupons que você cria e do cartão fidelidade fica por sua conta. A taxa do entregador não diminui.</li>
            <li>O valor da entrega é pago pela loja ao entregador, do jeito que os dois combinarem.</li>
            <li>Você também pode levar o pedido por conta própria. Nesse caso, a taxa fica com você, e a entrega e quem a faz são responsabilidade sua.</li>
            <li>Quando o cliente paga em dinheiro na entrega, o entregador desconta a taxa dele e devolve o resto, com o troco que você mandou. Confirme no app assim que receber.</li>
            <li>A média das notas dos clientes aparece no seu catálogo a partir de 5 notas.</li>
            <li>Quem é dono da loja responde pelas pessoas que convida para a equipe.</li>
            <li>Se você combinar horário fixo, escala ou exclusividade com um entregador, isso pode virar vínculo de emprego entre vocês.</li>
            <li>Use os dados dos clientes só para atender os pedidos.</li>
            <li>Você pode bloquear uma pessoa, e ela deixa de pedir na sua loja pelo app. Use só com motivo, nunca por discriminação.</li>
          </ul>
        )],
        ["Para entregadores", (
          <ul>
            <li>É preciso ter 18 anos ou mais e, para carro ou moto, habilitação e documentos em dia.</li>
            <li>Você trabalha por conta própria: não tem horário, escala nem exclusividade, e pode recusar entregas sem punição.</li>
            <li>O valor da entrega aparece antes de você aceitar. Quem paga é a loja.</li>
            <li>Quando o cliente paga em dinheiro, esse dinheiro é da loja, menos a sua taxa. O app mostra quanto devolver. Até devolver, você só pode aceitar entregas da mesma loja.</li>
            <li>O iziFood registra o acerto, mas não guarda nem movimenta o dinheiro. Se você e a loja discordarem, fale com a gente.</li>
            <li>Quem recebe o pedido pode dar uma nota à entrega. Ela só informa: não bloqueia ninguém nem muda as entregas que você recebe.</li>
            <li>Você leva até 3 entregas ao mesmo tempo, ou 6 da loja em que é entregador fixo. Se você não aparecer ou não der notícia, a loja pode chamar outra pessoa ou encerrar a entrega.</li>
            <li>Peça ao cliente o código de 4 números na entrega. Se ele não tiver, o app permite encerrar sem o código, e a loja e o cliente ficam sabendo.</li>
            <li>Siga as leis de trânsito e as regras da sua cidade para entregas, use os equipamentos de segurança e cuide do pedido até a entrega.</li>
            <li>Hoje o iziFood não oferece seguro de acidentes. Recomendamos ter um e manter a contribuição ao INSS em dia, como MEI ou autônomo.</li>
            <li>Use o endereço e o telefone do cliente só para fazer aquela entrega.</li>
          </ul>
        )],
        ["Acidentes durante a entrega", (
          <ul>
            <li>Primeiro, peça socorro: SAMU 192 ou Bombeiros 193.</li>
            <li>Depois, avise a loja, para ela falar com o cliente, e a nossa equipe. Podemos avisar o contato de emergência do seu cadastro.</li>
            <li>Guarde o boletim de ocorrência e os documentos médicos. Eles são pedidos pelo INSS e pela seguradora.</li>
            <li>Nada nestes termos tira direitos que a lei garante a quem se acidenta.</li>
          </ul>
        )],
        ["Planos e cobrança das lojas", (
          <ul>
            <li>Pedir e entregar pelo iziFood é grátis.</li>
            <li>A loja pode pagar mensalidade, comissão sobre os pedidos entregues que vieram da lista de lojas do iziFood, ou as duas. Os valores e o período grátis aparecem no painel, em Plano e faturas.</li>
            <li>A comissão é só sobre os produtos, já com o desconto do cupom. Taxa de entrega, pedidos feitos pelo link da loja ou pelo QR Code da mesa e pedidos registrados à mão ou no balcão não entram.</li>
            <li>Um pedido é da lista quando a pessoa abriu a loja na lista ou na busca do iziFood. A loja vê quais são na planilha de vendas.</li>
            <li>Mudanças de preço são avisadas com pelo menos 30 dias de antecedência.</li>
            <li>A fatura fecha no começo do mês e é paga por Pix, no painel. O dono da loja recebe avisos antes do vencimento.</li>
            <li>O plano anual é pago de uma vez, vale 12 meses e cobre só a mensalidade. O dono recebe avisos antes do fim e, sem a renovação, a loja para de receber pedidos novos até renovar. Os dados não são perdidos.</li>
            <li>A renovação automática é opcional. Com ela ligada, cobramos todo mês, no cartão de crédito cadastrado, as faturas em aberto e a renovação do plano anual, pelo valor em vigor. O dono recebe o valor por aviso antes da cobrança e pode desligar quando quiser em Plano e faturas. Quem guarda os dados do cartão é o Mercado Pago.</li>
            <li>Se a fatura passar do prazo, o catálogo da loja fecha até o pagamento. Os dados não são perdidos.</li>
          </ul>
        )],
        ["Sua conta", (
          <ul>
            <li>As informações do cadastro devem ser verdadeiras e atuais.</li>
            <li>Não compartilhe sua senha. Se desconfiar de acesso indevido, troque a senha e avise a gente.</li>
            <li>Você pode excluir a conta quando quiser: toque na sua foto, no alto do painel, ou abra Perfil, na área de quem pede. Antes, termine os pedidos em andamento. Se a loja não tiver outro dono, ela fecha junto. Faturas em aberto continuam valendo.</li>
          </ul>
        )],
        ["O que não pode", (
          <>
            <ul>
              <li>Fazer pedidos falsos ou se passar por outra pessoa.</li>
              <li>Vender produto proibido, vencido ou diferente do anunciado.</li>
              <li>Usar dados de clientes, lojas ou entregadores para propaganda ou contato sem relação com o pedido. A exceção é o cliente que ligou "Receber ofertas" daquela loja. Se ele pedir para parar, a loja para.</li>
              <li>Tentar acessar dados de outras pessoas ou atrapalhar o funcionamento do app.</li>
            </ul>
            <p>Podemos suspender quem descumprir estes termos, com aviso prévio sempre que possível.</p>
          </>
        )],
        ["Funcionamento e responsabilidade", (
          <>
            <p>
              Trabalhamos para manter o app no ar, mas podem acontecer falhas e manutenções. Os avisos dependem da
              internet e do aparelho de cada um, por isso confira também o painel ou a página do pedido.
            </p>
            <p>
              Para lojas e entregadores, na extensão que a lei permitir, nossa responsabilidade fica limitada ao valor
              pago ao iziFood nos últimos 12 meses. Esse limite não vale para direitos que a lei não deixa afastar, como
              os do consumidor.
            </p>
          </>
        )],
        ["Mudanças e contato", (
          <p>
            Podemos atualizar estes termos. A data no topo mostra a versão atual, e mudanças importantes são avisadas no
            app. Valem as leis do Brasil. Dúvidas e reclamações: fale com a gente {contato}.
          </p>
        )],
      ]}
    />
  );
}

export function Privacidade() {
  return (
    <Documento
      titulo="Política de privacidade"
      intro={
        <p>
          Aqui está quais dados o iziFood usa, para quê, quem vê e como pedir para corrigir ou apagar, conforme a Lei
          Geral de Proteção de Dados (LGPD). Vale para quem pede, para as lojas e para quem entrega.
        </p>
      }
      secoes={[
        ["Quem cuida dos dados", (
          <p>
            {EMPRESA} responde pelos dados usados para o iziFood funcionar. Cada loja também responde pelos dados dos
            pedidos que recebe e deve usá-los só para atender você.
          </p>
        )],
        ["Quais dados usamos", (
          <ul>
            <li><b>De quem pede:</b> nome, celular, endereço, itens, observações, valor, forma de pagamento, cupom usado e, se quiser, as notas da loja e da entrega e o comentário. Se a loja tiver cartão fidelidade, contamos seus pedidos nela pelo celular. Se você criar uma conta, também o e-mail, a senha e quais pedidos são dela. Se guardar um cartão, também a bandeira, os 4 últimos números e a validade dele. Se entrar com o Google, o Facebook ou a Apple, recebemos deles seu nome, seu e-mail e o endereço da sua foto, e nunca a sua senha.</li>
            <li><b>De quem cuida de uma loja:</b> e-mail, senha, nome, telefone e endereço da loja, cardápio, fotos, chave Pix, faturas, qual representante apresentou o iziFood, se houver, os 4 últimos números do cartão da renovação automática, se ligar, e, se ligar o Mercado Pago, o número da conta e a autorização de acesso.</li>
            <li><b>De quem entrega:</b> e-mail, senha, nome, celular, cidade, veículo, placa, CNH digital (o arquivo, com os dados e a foto que estão nela), categoria e validade, contato de emergência, se está online, as entregas feitas, as notas recebidas e os acertos em dinheiro com as lojas. Se quiser, também o CNPJ do MEI e o seguro.</li>
            <li><b>Se quiser:</b> sua foto, para aparecer na sua conta, para a loja saber quem pediu e, se você entrega, para quem pediu ver quem está levando.</li>
            <li><b>Do aparelho:</b> endereço IP e tipo de navegador, nos registros de segurança dos servidores. Pelo endereço IP descobrimos a cidade aproximada, para já mostrar as lojas de perto. Ela não fica guardada. Se você permitir, usamos também a localização do aparelho para acertar a cidade e para avisar quando você pede para um endereço longe de onde está: a conta é feita nele, e a localização não é enviada para nós. Só guardamos um local se você marcar o seu endereço no mapa: ele fica junto do endereço e vai com o pedido, para quem entrega achar o lugar. Marcar é opcional. O que você marcou antes de 27 de dezembro de 2026 não vai. Quem entrega também pode mandar, ao tocar em Entreguei, o local daquela porta, para a próxima entrega no mesmo endereço. Se você ativar os avisos, também o código que permite enviar a notificação.</li>
          </ul>
        )],
        ["O que não coletamos", (
          <p>
            Não acompanhamos onde você está, não recebemos nem guardamos o número inteiro nem o código de segurança do seu cartão, e não usamos rastreadores nem anúncios.
            Anotamos só por qual link você chegou a uma loja, por exemplo uma campanha no Instagram, para ela saber qual divulgação deu certo. A loja vê a soma, não quem clicou.
          </p>
        )],
        ["Para que usamos", (
          <ul>
            <li>Fazer o pedido chegar e avisar cada pessoa do andamento, para cumprir o que foi contratado.</li>
            <li>Conferir cadastros e habilitação, avisar o contato de emergência se for preciso, evitar pedidos falsos e proteger o app, por legítimo interesse.</li>
            <li>Cobrar as lojas e cumprir obrigações da lei.</li>
            <li>Enviar notificações no aparelho, só com a sua permissão.</li>
            <li>Deixar uma loja mandar ofertas no seu WhatsApp, só se você ligar isso na página do pedido. Dá para desligar lá mesmo ou pedindo para a loja.</li>
          </ul>
        )],
        ["Quem vê o quê", (
          <ul>
            <li><b>A loja</b> vê os dados do pedido que você fez nela, com as notas e o comentário, e o nome, celular, veículo, placa e média das notas de quem entrega. Se você pediu com a sua conta e tem foto, a loja vê a foto enquanto o pedido está em andamento.</li>
            <li><b>Sua equipe</b> vê seu nome e sua foto. Quem é entregador fixo de uma loja aparece para a equipe dela. A foto abre para quem tiver o endereço dela, e você pode tirar quando quiser.</li>
            <li><b>Só quem opera o iziFood</b> vê a CNH, o contato de emergência, o MEI e o seguro de quem entrega. As lojas não veem.</li>
            <li><b>O entregador</b> vê só o bairro, e a cidade quando é outra, antes de aceitar. Depois de aceitar, vê seu nome, celular, endereço e os detalhes do pedido. Quando a entrega termina, o app deixa de mostrar esses dados a ele. Se a loja usa entregador próprio, pode mandar a ele um link com esses mesmos dados, que para de abrir quando a loja encerra a entrega, ou em 12 horas.</li>
            <li><b>O cliente</b> vê o telefone da loja e o primeiro nome e o veículo de quem entrega. A foto e a média das notas aparecem só enquanto a pessoa está com o pedido.</li>
            <li><b>O representante do iziFood</b> que apresentou o app a uma loja vê o nome, a cidade, a data do cadastro e em que fase ela está. Não vê telefone, vendas nem clientes.</li>
            <li><b>Qualquer pessoa</b> vê o catálogo: nome, cidade, cardápio, fotos e média das notas das lojas, e o endereço de quem aceita retirada.</li>
            <li><b>Quem tiver o link do pedido</b> vê os itens, o valor, o andamento e as suas notas, mas não seu endereço nem seu celular. Compartilhe só com quem quiser.</li>
          </ul>
        )],
        ["Empresas que ajudam o app a funcionar", (
          <>
            <p>Não vendemos dados. Usamos estes serviços:</p>
            <ul>
              <li><b>Supabase:</b> banco de dados, login, fotos e a CNH de quem entrega, com servidores em São Paulo.</li>
              <li><b>Vercel:</b> hospedagem do app e cidade aproximada do acesso.</li>
              <li><b>Mercado Pago:</b> só nas lojas que ligaram a conta, para cobrar e confirmar o pagamento. Também recebe as faturas das lojas e, na renovação automática, o e-mail e o cartão de quem cadastra. Recebe o número e o valor do pedido. Seu nome, celular e endereço não são enviados. Se você pagar com cartão pelo app, digita os dados num formulário deles, que também recebe seu e-mail, seu CPF e dados do navegador, para evitar fraude. O número do cartão vai direto para eles. O e-mail e o CPF passam pelo nosso servidor só para a cobrança, sem ficar guardados. Se você escolher guardar o cartão, ele fica com o Mercado Pago, no cadastro da loja em que você comprou, com o e-mail da sua conta. Quando você apaga o cartão ou exclui a conta, pedimos para eles apagarem também. Se a loja se desligar do iziFood ou do Mercado Pago antes disso, peça a ela para apagar. As faturas das lojas também são pagas por ele, e vão só o mês e o valor.</li>
              <li><b>Apple, Google, Mozilla e Microsoft:</b> entrega das notificações, conforme o seu navegador. O conteúdo vai criptografado.</li>
              <li><b>Resend:</b> envio dos e-mails da conta para quem tem loja, entrega ou trabalha no iziFood. Recebe seu e-mail e o texto da mensagem. Não vai nenhum dado de quem fez um pedido.</li>
              <li><b>Google, Facebook e Apple:</b> para entrar na conta, só se você escolher entrar por eles.</li>
              <li><b>OpenFreeMap:</b> o mapa em que você marca o endereço. Só quando ele abre. Recebe o endereço IP e a região que aparece na tela, sem nome, celular nem o que você escreveu.</li>
              <li><b>BrasilAPI e ViaCEP:</b> só quando alguém digita um CEP para preencher o endereço. Recebem o CEP, sem nome nem celular.</li>
              <li><b>Anthropic:</b> só quando uma loja manda a foto do próprio cardápio para o app montar os itens. Recebe a foto, sem dados de clientes.</li>
              <li><b>WhatsApp (Meta):</b> se você pedir os avisos do pedido por lá, usamos seu número só para mandar esses avisos, e ele é apagado quando o pedido termina. A conversa é com a loja, e o iziFood não guarda o que você escreve.</li>
              <li><b>Google Maps e WhatsApp:</b> só quando alguém toca para abrir a rota ou a conversa.</li>
            </ul>
            <p>Algumas dessas empresas são estrangeiras e podem tratar dados fora do Brasil.</p>
          </>
        )],
        ["O que fica no seu aparelho", (
          <p>
            A sacola, seu nome, celular e endereços, os últimos 10 pedidos, o prêmio do cartão fidelidade, a cidade escolhida, a mesa em que você está quando lê o QR Code de uma loja, por qual link você chegou a cada loja e o login ficam guardados no seu navegador,
            para você não digitar tudo de novo. Para apagar, limpe os dados do site no navegador.
          </p>
        )],
        ["Por quanto tempo guardamos", (
          <ul>
            <li>Dados da conta: enquanto ela existir.</li>
            <li>CNH de quem entrega: enquanto a conta existir. Ao enviar outra, a anterior é apagada.</li>
            <li>Pedidos: ficam no histórico da loja até você apagar seus dados ou a loja sair do iziFood. Depois disso, o que sobra (itens, valores, bairro e datas) não tem o seu nome.</li>
            <li>Local dos endereços em que a loja já entregou: até você apagar seus dados, ou depois de 180 dias sem entrega ali.</li>
            <li>Código de notificação de quem pediu: até o pedido terminar.</li>
            <li>Sua escolha de receber ofertas de uma loja: até você desligar, apagar seus dados ou a loja sair do iziFood.</li>
            <li>Celular e nome de quem uma loja bloqueou: até a loja desbloquear ou sair do iziFood.</li>
            <li>Loja que fechou a conta e tem cobrança registrada: guardamos o contato e as faturas.</li>
            <li>O que a lei mandar guardar, como registros de cobrança, fica pelo prazo legal.</li>
          </ul>
        )],
        ["Seus direitos", (
          <>
            <ul>
              <li><b>Fez um pedido:</b> abra esta página no aparelho em que pediu e toque em Apagar meus dados, logo abaixo. Se você entrou na conta, saem também os dados dos pedidos dela e os endereços guardados.</li>
              <li><b>Tem conta:</b> toque na sua foto, no alto da tela. No painel ou em Perfil, abra os dados da conta e toque em Excluir minha conta.</li>
            </ul>
            {lerPedidos().length > 0 && <ApagarDados />}
            <p>
              Você também pode pedir para ver, corrigir, levar ou apagar seus dados, saber com quem foram compartilhados e retirar
              uma permissão. As notificações e a localização você desliga nas configurações do aparelho. Respondemos em até 15 dias. Para
              proteger você, podemos confirmar que o pedido é seu antes de atender.
            </p>
          </>
        )],
        ["Segurança", (
          <p>
            A conexão é sempre criptografada, a senha não é guardada em texto legível, e o banco de dados só entrega a
            cada pessoa o que ela pode ver. Se algo grave acontecer com seus dados, avisamos você e a autoridade
            responsável.
          </p>
        )],
        ["Contato", (
          <p>
            Fale com o encarregado pelos dados {contato}. Você também pode reclamar à Autoridade Nacional
            de Proteção de Dados (ANPD). Quando esta política mudar, a data no topo muda junto.
          </p>
        )],
      ]}
    />
  );
}
