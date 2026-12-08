import { useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import IconeServico from "../../components/ui/IconeServico";
import "./Torneios.css";

const jogos = [
  {
    id: "lol",
    nome: "League of Legends",
    sigla: "LOL",
    descricao:
      "Forme seu time e prepare-se para os próximos desafios em Summoner’s Rift.",
    ativo: true,
  },
  {
    id: "valorant",
    nome: "Valorant",
    sigla: "VAL",
    descricao:
      "Estratégia, precisão e trabalho em equipe. Novas competições em breve.",
    ativo: false,
  },
  {
    id: "tft",
    nome: "Teamfight Tactics",
    sigla: "TFT",
    descricao:
      "Monte sua composição e encontre a estratégia para chegar ao topo.",
    ativo: true,
  },
  {
    id: "overwatch",
    nome: "Overwatch",
    sigla: "OW",
    descricao:
      "Escolha seu herói e prepare sua equipe para disputar os objetivos.",
    ativo: false,
  },
];

const acessosLol = [
  {
    id: "classificacao",
    titulo: "Classificação",
    icone: "trofeu",
    texto:
      "Consulte as equipes inscritas e acompanhe a classificação conforme os resultados forem publicados.",
    acao: "Ver classificação",
    cor: "dourado",
    destino: "/torneios/lol/classificacao",
  },
  {
    id: "inscricao",
    titulo: "Formulário de Inscrição",
    icone: "escudo",
    texto:
      "Confira as informações e preencha a inscrição do seu time.",
    acao: "Acessar formulário",
    cor: "verde",
    destino: "/torneios/lol/inscricao",
  },
  {
    id: "regras",
    titulo: "Regras Oficiais",
    icone: "academia",
    texto:
      "Consulte os critérios de participação e o regulamento.",
    acao: "Ver regulamento",
    cor: "dourado",
  },
  {
    id: "rankings",
    titulo: "Rankings & Stats",
    icone: "grafico",
    texto:
      "Veja os rankings e as estatísticas publicados pela organização.",
    acao: "Ver rankings",
    cor: "lilas",
    destino: "/rankings",
  },
  {
    id: "draft",
    titulo: "Draft 5v5",
    icone: "controle",
    texto:
      "Acompanhe o Champion Select das partidas e consulte as composições, bans e picks já registrados.",
    acao: "Ver Drafts",
    cor: "verde",
    destino: "/drafts",
  },
  {
    id: "campeoes",
    titulo: "Biblioteca de Campeões",
    icone: "escudo",
    texto:
      "Pesquise os campeões oficiais por nome, posição e classe, com habilidades e imagens do Data Dragon.",
    acao: "Ver campeões",
    cor: "dourado",
    destino: "/campeoes",
  },
];

// Mesmas seções do LoL, adaptadas ao TFT: inscrição individual, lobbies de
// 8, Montador de composições no lugar do Draft e biblioteca do set atual.
const acessosTft = [
  {
    id: "classificacao",
    titulo: "Classificação",
    icone: "trofeu",
    texto: "Pontos por colocação em cada lobby, rodadas e a tabela de cada torneio de TFT.",
    acao: "Ver classificação",
    cor: "dourado",
    destino: "/torneios/tft/classificacao",
  },
  {
    id: "inscricao",
    titulo: "Formulário de Inscrição",
    icone: "escudo",
    texto: "No TFT a inscrição é individual: escolha o torneio e informe o seu Riot ID.",
    acao: "Acessar formulário",
    cor: "verde",
    destino: "/torneios/tft/inscricao",
  },
  {
    id: "regras-tft",
    titulo: "Regras Oficiais",
    icone: "academia",
    texto: "Pontuação, desempate e como os lobbies são montados.",
    acao: "Ver regulamento",
    cor: "dourado",
  },
  {
    id: "rankings",
    titulo: "Rankings & Stats",
    icone: "grafico",
    texto: "Ranking geral de quem já jogou: pontos, top 4, vitórias e média de colocação.",
    acao: "Ver rankings",
    cor: "lilas",
    destino: "/torneios/tft/classificacao#ranking",
  },
  {
    id: "montador",
    titulo: "Montador de Composições",
    icone: "controle",
    texto: "Monte o tabuleiro, veja os traços ativos e compartilhe a composição com o seu time.",
    acao: "Abrir Montador",
    cor: "verde",
    destino: "/tft/montador",
  },
  {
    id: "biblioteca",
    titulo: "Biblioteca do TFT",
    icone: "escudo",
    texto: "Unidades, traços e itens do set atual, com a tabela de receitas dos itens.",
    acao: "Ver biblioteca",
    cor: "dourado",
    destino: "/tft",
  },
];

const DETALHES = {
  lol: {
    titulo: "League of Legends",
    texto: "Seu ponto de encontro com o competitivo do ARENA.",
    acessos: acessosLol,
  },
  tft: {
    titulo: "Teamfight Tactics",
    texto: "Lobbies de 8, pontos por colocação e as ferramentas para montar a sua composição.",
    acessos: acessosTft,
  },
};

const estados = {
  "regras-tft": {
    titulo: "Regras Oficiais — TFT",
    texto:
      "Pontos por colocação: 1º = 8, 2º = 7, 3º = 6, 4º = 5, 5º = 4, 6º = 3, 7º = 2 e 8º = 1. Desempate: mais vezes no top 4, depois mais vitórias e, por fim, a melhor colocação na última partida. A 1ª rodada sorteia os lobbies; as seguintes montam os lobbies pela classificação (serpentina). O regulamento específico de cada torneio aparece na página dele.",
  },
  regras: {
    titulo: "Regras Oficiais",
    texto:
      "A consulta de regulamentos nesta seção será integrada em breve. Por enquanto, selecione um campeonato no formulário de inscrição para consultar suas regras, quando publicadas.",
  },
  rankings: {
    titulo: "Rankings & Stats",
    texto: "Ainda não há estatísticas publicadas nesta seção.",
  },
};

export default function Torneios() {
  const location = useLocation();

  const [jogoAberto, setJogoAberto] = useState(() =>
    location.state?.reabrirDetalhes === true
      ? "lol"
      : location.state?.reabrirDetalhes === "tft"
        ? "tft"
        : null
  );
  const [jogoExibido, setJogoExibido] = useState(jogoAberto ?? "lol");
  const detalhesAbertos = jogoAberto !== null;
  const detalhes = DETALHES[jogoExibido];
  const [painel, setPainel] = useState(null);

  const detalhesRef = useRef(null);
  const informacoes = estados[painel];

  useLayoutEffect(() => {
    window.scrollTo({
      top: 0,
      left: 0,
      behavior: "instant",
    });
  }, []);

  function alternarDetalhes(jogo) {
    setPainel(null);
    setJogoAberto((atual) => (atual === jogo ? null : jogo));
    setJogoExibido(jogo);
  }

  function terminouAnimacao(evento) {
    if (
      evento.target !== evento.currentTarget ||
      evento.propertyName !== "grid-template-rows" ||
      !detalhesAbertos
    ) {
      return;
    }

    const reduzirMovimento = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    detalhesRef.current?.scrollIntoView({
      behavior: reduzirMovimento ? "instant" : "smooth",
      block: "start",
    });
  }

  return (
    <main className="tr-pagina">
      <header className="tr-titulo">
        <h1>Torneios</h1>
        <p>Escolha seu jogo e entre na competição.</p>
      </header>

      <div className="tr-jogos">
        {jogos.map((jogo) => (
          <article
            key={jogo.id}
            className={`tr-jogo tr-jogo-${jogo.id}`}
            data-ativo={jogo.ativo}
          >
            <div className="tr-jogo-capa">
              <span
                className="tr-jogo-sigla"
                aria-hidden="true"
              >
                {jogo.sigla}
              </span>

              <h2>{jogo.nome}</h2>

              <span className="tr-status">
                {jogo.ativo ? "DISPONÍVEL" : "EM BREVE"}
              </span>
            </div>

            <div className="tr-jogo-corpo">
              <p>{jogo.descricao}</p>

              <button
                type="button"
                className={
                  jogo.ativo
                    ? "botao-primario"
                    : "botao-secundario"
                }
                disabled={!jogo.ativo}
                aria-expanded={
                  jogo.ativo ? jogoAberto === jogo.id : undefined
                }
                aria-controls={
                  jogo.ativo ? "detalhes-jogo" : undefined
                }
                onClick={
                  jogo.ativo ? () => alternarDetalhes(jogo.id) : undefined
                }
              >
                {jogo.ativo ? (
                  <>
                    <span
                      className="tr-seta"
                      data-aberta={jogoAberto === jogo.id}
                    >
                      <IconeServico nome="seta" />
                    </span>

                    {jogoAberto === jogo.id
                      ? "Ocultar detalhes"
                      : "Ver detalhes"}
                  </>
                ) : (
                  "Em breve"
                )}
              </button>
            </div>
          </article>
        ))}
      </div>

      <div
        id="detalhes-jogo"
        className="tr-expansao"
        data-aberta={detalhesAbertos}
        aria-hidden={!detalhesAbertos}
        inert={!detalhesAbertos}
        onTransitionEnd={terminouAnimacao}
      >
        <div className="tr-expansao-interno">
          <section
            className="tr-detalhes"
            ref={detalhesRef}
            aria-labelledby="titulo-jogo"
          >
            <header className="tr-titulo">
              <h2 id="titulo-jogo">{detalhes.titulo}</h2>
              <p>{detalhes.texto}</p>
            </header>

            <div className="tr-acessos">
              {detalhes.acessos.map((acesso) => (
                <article
                  key={acesso.id}
                  className={`tr-acesso tr-${acesso.cor}`}
                >
                  <span className="tr-acesso-icone">
                    <IconeServico
                      nome={acesso.icone}
                      width="34"
                      height="34"
                    />
                  </span>

                  <h3>{acesso.titulo}</h3>
                  <p>{acesso.texto}</p>

                  {acesso.destino ? (
                    <Link
                      to={acesso.destino}
                      className="tr-acao"
                    >
                      {acesso.acao} →
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className="tr-acao"
                      aria-expanded={painel === acesso.id}
                      aria-controls="tr-painel-informacoes"
                      onClick={() =>
                        setPainel((atual) =>
                          atual === acesso.id ? null : acesso.id
                        )
                      }
                    >
                      {acesso.acao} →
                    </button>
                  )}
                </article>
              ))}
            </div>

            <div
              id="tr-painel-informacoes"
              aria-live="polite"
            >
              {informacoes && (
                <section className="tr-informacoes">
                  <h3>{informacoes.titulo}</h3>
                  <p>{informacoes.texto}</p>
                </section>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}