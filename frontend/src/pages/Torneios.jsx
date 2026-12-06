import { useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import IconeServico from "../components/IconeServico";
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
    ativo: false,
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

const acessos = [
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

const estados = {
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

  const [detalhesAbertos, setDetalhesAbertos] = useState(
    () => location.state?.reabrirDetalhes === true
  );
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

  function alternarDetalhes() {
    setDetalhesAbertos((atual) => !atual);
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
                  jogo.ativo ? detalhesAbertos : undefined
                }
                aria-controls={
                  jogo.ativo ? "detalhes-lol" : undefined
                }
                onClick={
                  jogo.ativo ? alternarDetalhes : undefined
                }
              >
                {jogo.ativo ? (
                  <>
                    <span
                      className="tr-seta"
                      data-aberta={detalhesAbertos}
                    >
                      <IconeServico nome="seta" />
                    </span>

                    {detalhesAbertos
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
        id="detalhes-lol"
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
            aria-labelledby="titulo-lol"
          >
            <header className="tr-titulo">
              <h2 id="titulo-lol">League of Legends</h2>
              <p>
                Seu ponto de encontro com o competitivo do ARENA.
              </p>
            </header>

            <div className="tr-acessos">
              {acessos.map((acesso) => (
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