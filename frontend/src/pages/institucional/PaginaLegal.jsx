import { useEffect, useState } from "react";
import { Link } from "react-router";
import { consultarPlataforma } from "../../services/PlataformaService";
import "../../styles/GestaoArena.css";

// Textos escritos a partir dos dados que o ARENA realmente coleta e das
// funcionalidades existentes. Revise com um advogado antes de mudanças
// relevantes no negócio (pagamentos, novos parceiros, menores de idade).
const ATUALIZACAO = "7 de dezembro de 2026";

function identificacao(empresa) {
  const partes = [empresa?.razaoSocial, empresa?.cnpj && `CNPJ ${empresa.cnpj}`, empresa?.endereco].filter(Boolean);
  return partes.length
    ? `${empresa.nome} (${partes.join(", ")})`
    : `${empresa?.nome ?? "ARENA"} (dados empresariais em registro; serão publicados aqui assim que o CNPJ for emitido)`;
}

function privacidade(p) {
  const empresa = identificacao(p?.empresa);
  const email = p?.contato?.email ?? "o formulário de Contato";

  return [
    {
      titulo: "1. Quem é o controlador dos dados",
      paragrafos: [
        `O ARENA é uma plataforma de e-sports de League of Legends operada por ${empresa}. Somos o controlador dos dados pessoais tratados no site, nos termos da Lei Geral de Proteção de Dados (Lei 13.709/2018 — LGPD).`,
        `Encarregado pelo tratamento de dados (DPO) e canal de privacidade: ${email}.`,
      ],
    },
    {
      titulo: "2. Dados que coletamos",
      itens: [
        "Conta: nome, e-mail e senha. A senha é guardada apenas como hash; nunca armazenamos a senha original.",
        "Login com Google (opcional): identificador da conta Google, nome e e-mail. Não recebemos a sua senha do Google.",
        "Riot Sign On (opcional): identificador da conta Riot (PUUID) e Riot ID. Não recebemos a sua senha da Riot.",
        "Perfil (opcional): sobrenome, telefone, Discord, biografia, Riot ID e foto.",
        "Atividade: equipes, candidaturas, inscrições, partidas, Drafts, campeões favoritos, estatísticas de jogo, progresso na Academia e notificações.",
        "Coaching: Riot ID, elo, Discord, objetivos e disponibilidade informados no pedido de sessão.",
        "Atendimento: mensagens enviadas pelo Contato e pelo chat de suporte (com o e-mail que você informar, se pedir resposta fora do horário) e as respostas da equipe.",
        "Segurança: códigos de verificação de e-mail e de redefinição de senha (guardamos apenas o hash, com validade curta) e registros técnicos de acesso para evitar abusos.",
      ],
    },
    {
      titulo: "3. Para que usamos e com qual base legal",
      itens: [
        "Criar e manter a conta, a sessão e as funcionalidades da plataforma — execução de contrato (art. 7º, V).",
        "Confirmar o e-mail, enviar códigos, avisos de candidaturas, partidas, Drafts e respostas ao atendimento — execução de contrato.",
        "Organizar e prestar as sessões de coaching pedidas — execução de contrato e procedimentos preliminares.",
        "Enviar anúncios da plataforma dentro do site (notificações) — legítimo interesse (art. 7º, IX), com opção de marcar como lidas.",
        "Prevenir fraudes e abusos, como limitar tentativas de login — legítimo interesse e cumprimento de obrigação legal.",
        "Quando exigido, guardar registros de acesso pelo prazo do Marco Civil da Internet (Lei 12.965/2014, art. 15) — obrigação legal.",
      ],
    },
    {
      titulo: "4. O que fica público",
      paragrafos: [
        "O perfil público mostra nome, foto, biografia, Riot ID, equipes, posição no elenco, campeonatos e estatísticas de partidas. E-mail, telefone e Discord nunca aparecem no perfil público.",
        "Organizadores de um campeonato veem o e-mail dos demais organizadores do mesmo campeonato.",
      ],
    },
    {
      titulo: "5. Com quem compartilhamos (operadores)",
      itens: [
        "Hospedagem do site: Render (Estados Unidos).",
        "Banco de dados: Neon (Estados Unidos).",
        "Envio de e-mails transacionais: o provedor de e-mail configurado na plataforma (por exemplo, Brevo), apenas com o endereço e o conteúdo de cada mensagem.",
        "Google e Riot Games: somente quando você escolhe entrar ou vincular a conta com eles.",
        "Riot Data Dragon e Meraki Analytics: imagens e dados públicos de campeões. Ao exibir imagens, o seu navegador acessa os servidores da Riot.",
        "Chat de suporte: as mensagens que você escreve para a assistente virtual são enviadas a um provedor de inteligência artificial (por exemplo Google Gemini ou Groq, nos Estados Unidos) apenas para gerar a resposta. No plano gratuito do Google, o conteúdo pode ser usado pelo próprio Google para melhorar os produtos dele. Não envie senhas ou dados sensíveis no chat.",
        "Twitch e YouTube: ao assistir a uma transmissão incorporada, o player desses serviços é carregado no seu navegador e segue as políticas deles.",
      ],
      paragrafos: [
        "Esses serviços ficam fora do Brasil; a transferência internacional segue o art. 33 da LGPD, com garantias contratuais dos fornecedores. Não vendemos dados pessoais.",
      ],
    },
    {
      titulo: "6. Cookies e armazenamento local",
      paragrafos: [
        "Usamos apenas cookies essenciais: o cookie de sessão (Arena.Sessao), protegido contra acesso por scripts e válido por 2 horas, e um cookie temporário (10 minutos) que protege o login com Google ou Riot. O navegador também guarda os campeões fixados na página do Coach. Não usamos cookies de publicidade nem de rastreamento.",
      ],
    },
    {
      titulo: "7. Por quanto tempo guardamos",
      paragrafos: [
        "Os dados ficam guardados enquanto a conta estiver ativa. Ao excluir a conta em Minha conta, apagamos os dados do perfil, removemos você das equipes e impedimos novos acessos. Resultados e estatísticas de partidas já disputadas permanecem, sem o seu nome, para não alterar a classificação dos campeonatos. Mensagens de atendimento e pedidos de coaching são mantidos pelo tempo necessário para cumprir obrigações legais e resolver eventuais disputas.",
      ],
    },
    {
      titulo: "8. Seus direitos (LGPD, art. 18)",
      itens: [
        "Confirmar se tratamos seus dados e acessá-los.",
        "Corrigir dados incompletos ou desatualizados — a maior parte pode ser editada em Minha conta.",
        "Pedir anonimização, bloqueio ou eliminação de dados desnecessários.",
        "Pedir a portabilidade e informações sobre o compartilhamento.",
        "Revogar o consentimento e se opor a tratamentos baseados em legítimo interesse.",
        "Reclamar à Autoridade Nacional de Proteção de Dados (ANPD).",
      ],
      paragrafos: [`Pedidos: ${email}. Respondemos em até 15 dias.`],
    },
    {
      titulo: "9. Segurança e incidentes",
      paragrafos: [
        "Senhas e códigos são guardados como hash, a conexão é sempre criptografada (HTTPS), as sessões antigas são encerradas quando a senha muda e as ações que alteram dados exigem confirmação da origem da requisição. Se houver um incidente que possa causar risco ou dano relevante, avisaremos os titulares afetados e a ANPD.",
      ],
    },
    {
      titulo: "10. Crianças e adolescentes",
      paragrafos: [
        "O League of Legends tem classificação indicativa própria. Menores de 18 anos só podem usar o ARENA com autorização e acompanhamento dos pais ou responsáveis, que podem pedir a exclusão dos dados a qualquer momento pelo canal acima.",
      ],
    },
  ];
}

function termos(p) {
  const empresa = identificacao(p?.empresa);
  const horario = p?.contato?.horario ?? "dias úteis";

  return [
    {
      titulo: "1. Quem somos e o que é o serviço",
      paragrafos: [
        `O ARENA é uma plataforma de e-sports operada por ${empresa}. Reúne contas de jogadores, equipes, campeonatos, Drafts, estatísticas, transmissões, blog, a Academia ARENA e serviços de coaching de League of Legends.`,
        "Ao criar uma conta ou usar o site você concorda com estes Termos e com a Política de Privacidade.",
      ],
    },
    {
      titulo: "2. Conta",
      itens: [
        "Informe dados verdadeiros, confirme o seu e-mail e mantenha a senha em segredo.",
        "Você responde pelo uso da sua conta. Avise-nos se suspeitar de acesso indevido.",
        "Uma pessoa, uma conta. Contas falsas ou criadas para burlar regras podem ser suspensas.",
        "Menores de 18 anos precisam de autorização dos pais ou responsáveis.",
      ],
    },
    {
      titulo: "3. Equipes, campeonatos e transmissões",
      itens: [
        "O capitão responde pelo elenco, pelas posições e pelas inscrições da equipe.",
        "Organizadores definem regras, datas, confrontos, Drafts e resultados e devem registrar somente resultados e estatísticas reais.",
        "Premiações de campeonatos são de responsabilidade de quem as anuncia, conforme o regulamento de cada campeonato.",
        "Transmissões cadastradas devem pertencer a quem as cadastra ou ter autorização do titular do canal.",
      ],
    },
    {
      titulo: "4. Coaching",
      itens: [
        "O pedido de sessão não é uma compra: o coach confirma data, duração e valor antes da sessão.",
        "Quando houver pagamento, as condições (valor, forma de pagamento, remarcação e reembolso) são informadas por escrito antes da confirmação.",
        "Nas contratações feitas pela internet, você pode desistir em até 7 dias da contratação, com reembolso integral, desde que a sessão ainda não tenha acontecido (Código de Defesa do Consumidor, art. 49).",
        "Coaching é orientação: não garantimos subida de elo, vitórias ou resultados específicos.",
        "Nunca peça nem compartilhe senhas de contas de jogo. Serviços de elo boost ou compartilhamento de conta são proibidos.",
      ],
    },
    {
      titulo: "5. Conteúdo",
      paragrafos: [
        "Os textos do blog, da Academia e os guias do Coach pertencem ao ARENA ou aos seus autores e podem ser compartilhados com link para a fonte, mas não copiados integralmente sem autorização.",
        "O que você publica (nomes, siglas, biografias, mensagens) continua seu; você nos autoriza a exibi-lo na plataforma enquanto estiver publicado.",
      ],
    },
    {
      titulo: "6. Conduta",
      paragrafos: [
        "É proibido publicar conteúdo ofensivo, discriminatório, que viole direitos de terceiros ou a lei; tentar acessar áreas sem permissão; sobrecarregar o serviço; manipular resultados; e praticar trapaças ou assédio. Conteúdos e contas que violarem estas regras podem ser removidos ou suspensos.",
      ],
    },
    {
      titulo: "7. League of Legends e Riot Games",
      paragrafos: [
        "ARENA isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.",
        "Em português: o ARENA não é endossado pela Riot Games. League of Legends e as marcas associadas pertencem à Riot Games, Inc. O Draft do ARENA é uma ferramenta de preparação; os campeões precisam ser escolhidos no cliente do jogo.",
      ],
    },
    {
      titulo: "8. Disponibilidade e responsabilidade",
      paragrafos: [
        "Trabalhamos para manter o ARENA no ar, mas podem ocorrer manutenções e interrupções. Não respondemos por falhas de serviços de terceiros (Riot, Twitch, YouTube, Google, provedores de hospedagem e de e-mail), nem por decisões tomadas por organizadores e capitães.",
      ],
    },
    {
      titulo: "9. Atendimento, mudanças e foro",
      paragrafos: [
        `Atendimento pelo Contato — ${horario}. Mudanças relevantes nestes Termos serão anunciadas no site com antecedência. Fica eleito o foro do domicílio do consumidor, conforme o Código de Defesa do Consumidor.`,
      ],
    },
  ];
}

function Secoes({ secoes }) {
  return secoes.map((secao) => (
    <section key={secao.titulo} className="gs-painel" style={{ borderTopWidth: 1 }}>
      <h2 style={{ fontSize: "1.15rem" }}>{secao.titulo}</h2>
      {secao.itens && (
        <ul style={{ color: "#b5b7c5", lineHeight: 1.8, paddingLeft: 20, margin: "0 0 12px" }}>
          {secao.itens.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
      {secao.paragrafos?.map((texto) => (
        <p key={texto} style={{ lineHeight: 1.8 }}>{texto}</p>
      ))}
    </section>
  ));
}

export default function PaginaLegal({ tipo }) {
  const politica = tipo === "privacidade";
  const [plataforma, setPlataforma] = useState(null);

  useEffect(() => {
    consultarPlataforma().then(setPlataforma).catch(() => null);
  }, []);

  return (
    <main className="conteudo" style={{ maxWidth: 880 }}>
      <div className="titulo-pagina">
        <p className="categoria">ARENA</p>
        <h1>{politica ? "Política de Privacidade" : "Termos de Uso"}</h1>
        <p>Última atualização: {ATUALIZACAO}.</p>
      </div>

      <Secoes secoes={politica ? privacidade(plataforma) : termos(plataforma)} />

      <p style={{ marginTop: 24, color: "#b5b7c5" }}>
        {politica ? (
          <>Veja também os <Link to="/termos">Termos de Uso</Link>.</>
        ) : (
          <>Veja também a <Link to="/privacidade">Política de Privacidade</Link>.</>
        )}{" "}
        Dúvidas: <Link to="/contato">fale com o ARENA</Link>.
      </p>
    </main>
  );
}
