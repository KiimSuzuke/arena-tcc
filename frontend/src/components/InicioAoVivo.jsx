import { useEffect, useState } from "react";
import { API_URL } from "../services/api";
import { IconeArena } from "./IdentidadeArena";
import { carregarCampeoes } from "../services/CampeoesService";
import "./InicioExtras.css";

const indicadores = [
  {
    chave: "jogadores",
    titulo: "Jogadores registrados",
    icone: "grupo",
  },
  {
    chave: "partidas",
    titulo: "Partidas disputadas",
    icone: "painel",
  },
  {
    chave: "times",
    titulo: "Times cadastrados",
    icone: "grupo",
  },
  {
    chave: "divisoes",
    titulo: "Divisões ativas",
    icone: "trofeu",
  },
  {
    chave: "temporadas",
    titulo: "Temporadas disputadas",
    icone: "trofeu",
  },
];

const inteiro = new Intl.NumberFormat("pt-BR");

const decimal = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 2,
});

function ImagemCampeao({ campeao, nome }) {
  // Guarda a URL que falhou: uma imagem nova volta a ser tentada.
  const [falhouEm, setFalhouEm] = useState(null);
  const falhou = Boolean(campeao?.imagem) && falhouEm === campeao.imagem;

  if (!campeao?.imagem || falhou) {
    return (
      <span
        className="in-avatar-fallback"
        role="img"
        aria-label={`Campeão: ${nome}`}
      >
        {nome?.slice(0, 2).toUpperCase() || "?"}
      </span>
    );
  }

  return (
    <img
      className="in-avatar-campeao"
      src={campeao.imagem}
      alt={campeao.nome}
      width="76"
      height="76"
      loading="lazy"
      onError={() => setFalhouEm(campeao.imagem)}
    />
  );
}

export default function InicioAoVivo() {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [atualizadoEm, setAtualizadoEm] = useState(null);
  const [campeoes, setCampeoes] = useState({});
  const [erroCampeoes, setErroCampeoes] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let ativo = true;

    carregarCampeoes()
      .then((catalogo) => {
        if (ativo) {
          setCampeoes(catalogo);
          setErroCampeoes(false);
        }
      })
      .catch(() => {
        if (ativo) setErroCampeoes(true);
      });

    return () => {
      ativo = false;
    };
  }, [tentativa]);

  useEffect(() => {
    const controller = new AbortController();
    let timer;
    let ativo = true;

    async function atualizar() {
      try {
        const resposta = await fetch(
          `${API_URL}/inicio`,
          {
            signal: controller.signal,
            cache: "no-store",
          }
        );

        if (!resposta.ok) {
          throw new Error(`HTTP ${resposta.status}`);
        }

        const resultado = await resposta.json();

        if (
          !resultado?.numeros ||
          !Array.isArray(resultado.destaques)
        ) {
          throw new Error("Resposta inesperada.");
        }

        if (ativo) {
          setDados(resultado);
          setAtualizadoEm(new Date());
          setErro("");
        }
      } catch (error) {
        if (ativo && error.name !== "AbortError") {
          setErro(
            "Não foi possível atualizar os números. Tentaremos novamente automaticamente."
          );
        }
      } finally {
        if (ativo) {
          timer = window.setTimeout(atualizar, 3000);
        }
      }
    }

    atualizar();

    return () => {
      ativo = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [tentativa]);

  return (
    <div className="in-extras">
      <section
        className="in-bloco"
        aria-labelledby="in-numeros-titulo"
      >
        <header className="in-titulo">
          <p className="in-eyebrow">NOSSA COMUNIDADE EM NÚMEROS</p>
          <h2 id="in-numeros-titulo">O competitivo acontece aqui</h2>

          <p className="in-sincronizacao" role="status">
            {erro
              ? "Atualização indisponível"
              : atualizadoEm
                ? `Atualizado às ${atualizadoEm.toLocaleTimeString("pt-BR")}`
                : "Carregando números..."}
          </p>
        </header>

        {erro && (
          <div className="in-aviso" role="alert">
            <p>
              {erro}
              {dados && " Os últimos dados recebidos continuam visíveis."}
            </p>

            <button
              type="button"
              className="botao-secundario"
              onClick={() => setTentativa((valor) => valor + 1)}
            >
              Tentar agora
            </button>
          </div>
        )}

        <div className="in-numeros">
          {indicadores.map((item) => (
            <article className="in-numero" key={item.chave}>
              <IconeArena nome={item.icone} width="26" height="26" />

              <strong>
                {dados
                  ? inteiro.format(dados.numeros[item.chave])
                  : "—"}
              </strong>

              <span>{item.titulo}</span>
            </article>
          ))}
        </div>
      </section>

      <section
        className="in-bloco"
        aria-labelledby="in-destaques-titulo"
      >
        <header className="in-titulo">
          <p className="in-eyebrow">
            {dados?.temporada || "COMPETITIVO ARENA"}
          </p>

          <h2 id="in-destaques-titulo">
            Destaques da Temporada
          </h2>

          <p>
            Mínimo de 3 Games. Ordem por Win Rate, KDA e Games.
          </p>
        </header>

        {!dados ? (
          <p className="in-vazio">
            {erro
              ? "Os destaques estão temporariamente indisponíveis."
              : "Consultando os destaques..."}
          </p>
        ) : !dados.temporada ? (
          <p className="in-vazio">
            A próxima temporada ainda não foi anunciada.
          </p>
        ) : dados.destaques.length === 0 ? (
          <p className="in-vazio">
            Os destaques aparecerão quando houver jogadores com
            pelo menos três partidas finalizadas e estatísticas registradas.
          </p>
        ) : (
          <div className="in-destaques">
            {dados.destaques.map((jogador) => {
              const campeao = campeoes[jogador.campeaoId];
              const nomeCampeao =
                campeao?.nome || jogador.campeaoId;

              return (
                <article
                  key={jogador.usuarioId}
                  className="in-destaque"
                  data-posicao={jogador.posicao}
                >
                  <strong className="in-posicao">
                    #{jogador.posicao}
                  </strong>

                  <ImagemCampeao
                    campeao={campeao}
                    nome={nomeCampeao}
                  />

                  <h3>{jogador.nome}</h3>

                  <div className="in-linha-jogador">
                    <span className="in-lane">{jogador.lane}</span>
                    <span>{jogador.equipe}</span>
                  </div>

                  <dl className="in-metricas">
                    <div>
                      <dt>Win Rate</dt>
                      <dd>{decimal.format(jogador.winRate)}%</dd>
                    </div>

                    <div>
                      <dt>KDA</dt>
                      <dd>{decimal.format(jogador.kda)}</dd>
                    </div>

                    <div>
                      <dt>Games</dt>
                      <dd>{inteiro.format(jogador.games)}</dd>
                    </div>
                  </dl>

                  <p className="in-main">Main: {nomeCampeao}</p>
                </article>
              );
            })}
          </div>
        )}

        {erroCampeoes && (
          <p className="in-nota">
            As imagens dos campeões estão temporariamente indisponíveis.
          </p>
        )}
      </section>
    </div>
  );
}