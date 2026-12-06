import { Link } from "react-router";
import "../GestaoArena.css";

// Textos escritos a partir dos dados que o ARENA realmente coleta e das
// funcionalidades existentes. Projeto acadêmico: revise com o orientador
// antes de uma publicação aberta ao público.
const ATUALIZACAO = "6 de dezembro de 2026";

const privacidade = [
  {
    titulo: "1. Quem somos",
    paragrafos: [
      "O ARENA é uma plataforma de e-sports desenvolvida como Trabalho de Conclusão de Curso em Ciência da Computação. Ela organiza contas de jogadores, equipes, campeonatos, partidas, Drafts e estatísticas de League of Legends.",
      "Dúvidas e pedidos sobre seus dados podem ser enviados pela página de Contato.",
    ],
  },
  {
    titulo: "2. Dados que coletamos",
    itens: [
      "Conta: nome, e-mail e senha. A senha é guardada apenas como hash; nunca armazenamos a senha original.",
      "Perfil (opcional): sobrenome, telefone, Discord, biografia, Riot ID e foto PNG.",
      "Atividade na plataforma: equipes, candidaturas, inscrições, partidas, Drafts, campeões favoritos e estatísticas de jogo (campeão, lane, abates, mortes e assistências).",
      "Mensagens enviadas pelo formulário de Contato.",
      "Recuperação de senha: um código temporário (guardamos apenas o hash) com validade de 1 hora.",
    ],
  },
  {
    titulo: "3. Para que usamos",
    itens: [
      "Criar e manter sua conta e sua sessão de acesso (execução do serviço).",
      "Exibir equipes, campeonatos, confrontos, Drafts, classificação e rankings.",
      "Responder às mensagens de contato e enviar o link de redefinição de senha, quando solicitado.",
      "Proteger a plataforma contra abusos, por exemplo limitando tentativas de login.",
    ],
  },
  {
    titulo: "4. O que fica público",
    paragrafos: [
      "Seu perfil público mostra nome, foto, biografia, Riot ID, equipes, posição no elenco, campeonatos e estatísticas de partidas. E-mail, telefone e Discord nunca aparecem no perfil público.",
      "Organizadores de campeonatos veem o e-mail dos demais organizadores do mesmo campeonato.",
    ],
  },
  {
    titulo: "5. Cookies",
    paragrafos: [
      "Usamos apenas um cookie essencial de sessão (Arena.Sessao), protegido contra acesso por scripts, que expira em 2 horas. Não usamos cookies de publicidade nem de rastreamento.",
    ],
  },
  {
    titulo: "6. Compartilhamento e serviços de terceiros",
    paragrafos: [
      "Não vendemos nem compartilhamos seus dados pessoais. As imagens e informações dos campeões são carregadas do Riot Data Dragon, o serviço público da Riot Games; ao exibir essas imagens, o seu navegador acessa os servidores da Riot. As posições dos campeões são obtidas pelo nosso servidor a partir de dados públicos da Meraki Analytics, sem envio de dados seus.",
    ],
  },
  {
    titulo: "7. Por quanto tempo guardamos",
    paragrafos: [
      "Os dados ficam guardados enquanto a conta estiver ativa. Ao excluir a conta em Minha conta, apagamos os dados do perfil (nome, contatos, biografia, Riot ID e foto), removemos você das equipes e das organizações e impedimos novos acessos. Resultados e estatísticas de partidas já disputadas permanecem, sem o seu nome, para não alterar a classificação dos campeonatos.",
    ],
  },
  {
    titulo: "8. Seus direitos (LGPD, art. 18)",
    itens: [
      "Confirmar se tratamos seus dados e acessá-los.",
      "Corrigir dados incompletos ou desatualizados — a maior parte pode ser editada em Minha conta.",
      "Pedir a eliminação dos dados: use Excluir conta em Minha conta ou fale conosco.",
      "Obter informações sobre o uso e o compartilhamento dos seus dados.",
    ],
  },
  {
    titulo: "9. Segurança",
    paragrafos: [
      "Senhas e códigos de recuperação são guardados como hash, as sessões antigas são encerradas quando a senha muda e as ações que alteram dados exigem confirmação da origem da requisição. Nenhum sistema é totalmente imune a falhas; se identificarmos um incidente relevante, os usuários afetados serão avisados.",
    ],
  },
];

const termos = [
  {
    titulo: "1. Sobre o serviço",
    paragrafos: [
      "O ARENA é um projeto acadêmico gratuito para organizar equipes e campeonatos amadores de League of Legends. O serviço é oferecido como está e pode passar por mudanças, interrupções ou ser encerrado ao fim do projeto.",
    ],
  },
  {
    titulo: "2. Sua conta",
    itens: [
      "Informe dados verdadeiros e mantenha sua senha em segredo.",
      "Você é responsável pelo que for feito com a sua conta.",
      "Uma pessoa, uma conta: contas falsas ou criadas para burlar regras podem ser desativadas.",
    ],
  },
  {
    titulo: "3. Equipes e campeonatos",
    itens: [
      "O capitão responde pelo elenco, pelas posições e pelas inscrições da equipe.",
      "Organizadores definem regras, datas, confrontos, Drafts e resultados dos seus campeonatos e devem registrar somente resultados e estatísticas reais.",
      "Administradores podem corrigir campeonatos, permissões e dados de campeões para manter a plataforma funcionando.",
    ],
  },
  {
    titulo: "4. Conduta",
    paragrafos: [
      "Não é permitido usar nomes, siglas, biografias ou mensagens ofensivas, discriminatórias ou que violem direitos de terceiros, nem tentar acessar áreas sem permissão, sobrecarregar o serviço ou manipular resultados. Conteúdos e contas que violem estas regras podem ser removidos.",
    ],
  },
  {
    titulo: "5. League of Legends e Riot Games",
    paragrafos: [
      "O ARENA não é endossado pela Riot Games e não reflete as opiniões da Riot Games nem de ninguém oficialmente envolvido na produção ou no gerenciamento de suas propriedades. Riot Games, League of Legends e todas as propriedades associadas são marcas comerciais ou registradas da Riot Games, Inc.",
      "O Draft do ARENA é uma ferramenta de preparação: os campeões escolhidos precisam ser selecionados manualmente no cliente do jogo. O ARENA não controla o cliente do League of Legends.",
    ],
  },
  {
    titulo: "6. Privacidade",
    paragrafos: [
      "O tratamento dos seus dados segue a Política de Privacidade, que faz parte destes termos.",
    ],
  },
];

function Secoes({ secoes }) {
  return secoes.map((secao) => (
    <section key={secao.titulo} className="gs-painel" style={{ borderTopWidth: 1 }}>
      <h2 style={{ fontSize: "1.15rem" }}>{secao.titulo}</h2>
      {secao.paragrafos?.map((texto) => (
        <p key={texto} style={{ lineHeight: 1.8 }}>{texto}</p>
      ))}
      {secao.itens && (
        <ul style={{ color: "#b5b7c5", lineHeight: 1.8, paddingLeft: 20, margin: 0 }}>
          {secao.itens.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </section>
  ));
}

export default function PaginaLegal({ tipo }) {
  const politica = tipo === "privacidade";

  return (
    <main className="conteudo" style={{ maxWidth: 880 }}>
      <div className="titulo-pagina">
        <p className="categoria">ARENA</p>
        <h1>{politica ? "Política de Privacidade" : "Termos de Uso"}</h1>
        <p>Última atualização: {ATUALIZACAO}.</p>
      </div>

      <Secoes secoes={politica ? privacidade : termos} />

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
