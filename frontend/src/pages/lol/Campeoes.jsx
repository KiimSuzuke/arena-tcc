import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import GradeCampeoes from "../../components/lol/GradeCampeoes";
import { useConta } from "../../context/ContaContext";
import { mensagemErro } from "../../services/api";
import {
  CLASSES,
  POSICOES,
  detalharCampeao,
  favoritarCampeao,
  listarCampeoesArena,
  salvarPosicoesCampeao,
  sincronizarCampeoes,
} from "../../services/CampeoesService";
import "../../styles/LolArena.css";

const TECLAS = ["Q", "W", "E", "R"];

// Remove marcações do Data Dragon (<br>, <mainText>...) sem interpretar HTML.
function textoLimpo(valor = "") {
  return valor
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export default function Campeoes() {
  const { usuario } = useConta();

  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [tentativa, setTentativa] = useState(0);
  const [aberto, setAberto] = useState(null);
  const [aviso, setAviso] = useState("");
  const [parametros, setParametros] = useSearchParams();

  // /campeoes?campeao=Ahri (vindo da busca) abre a ficha direto.
  const pedido = parametros.get("campeao")?.toLowerCase();
  const campeaoAberto =
    aberto ??
    (pedido && dados?.campeoes.find((campeao) => campeao.id.toLowerCase() === pedido)) ??
    null;

  useEffect(() => {
    const controller = new AbortController();

    listarCampeoesArena(controller.signal)
      .then((resposta) => {
        setDados(resposta);
        setErro("");
      })
      .catch((error) => {
        if (!controller.signal.aborted) setErro(mensagemErro(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setCarregando(false);
      });

    return () => controller.abort();
  }, [tentativa, usuario?.id]);

  function atualizarCampeao(id, mudancas) {
    setDados((atual) => ({
      ...atual,
      campeoes: atual.campeoes.map((campeao) =>
        campeao.id === id ? { ...campeao, ...mudancas } : campeao
      ),
    }));

    setAberto((atual) => (atual?.id === id ? { ...atual, ...mudancas } : atual));
  }

  async function sincronizar() {
    setAviso("");

    try {
      const resposta = await sincronizarCampeoes();
      setAviso(resposta.mensagem);
      setTentativa((valor) => valor + 1);
    } catch (error) {
      setAviso(mensagemErro(error));
    }
  }

  return (
    <main className="lol-pagina">
      <div className="titulo-pagina">
        <p className="categoria">LEAGUE OF LEGENDS</p>
        <h1>Biblioteca de Campeões</h1>
        <p>
          Todos os campeões oficiais, com imagens e dados do Riot Data Dragon
          {dados?.versao ? ` (versão ${dados.versao})` : ""}.
        </p>
        <p>
          Procurando Teamfight Tactics? <Link to="/tft">Veja as unidades, traços e itens do TFT</Link>.
        </p>
      </div>

      {dados?.podeEditar && (
        <div className="lol-linha-acoes" style={{ marginBottom: 16 }}>
          <button type="button" className="botao-secundario" onClick={sincronizar}>
            Sincronizar com o Data Dragon
          </button>
          {aviso && <span role="status">{aviso}</span>}
        </div>
      )}

      {carregando && <p role="status">Carregando campeões...</p>}

      {erro && (
        <div className="lol-erro" role="alert">
          <p>{erro}</p>
          <button
            type="button"
            className="botao-secundario"
            onClick={() => {
              setCarregando(true);
              setTentativa((valor) => valor + 1);
            }}
          >
            Tentar novamente
          </button>
        </div>
      )}

      {dados && (
        <GradeCampeoes
          campeoes={dados.campeoes}
          onEscolher={setAberto}
          mostrarFavoritos={Boolean(usuario)}
        />
      )}

      {campeaoAberto && dados && (
        <DetalheCampeao
          campeao={campeaoAberto}
          versao={dados.versao}
          podeFavoritar={Boolean(usuario)}
          podeEditar={dados.podeEditar}
          onFechar={() => {
            setAberto(null);
            if (pedido) setParametros({}, { replace: true });
          }}
          onAtualizar={atualizarCampeao}
        />
      )}
    </main>
  );
}

function DetalheCampeao({ campeao, versao, podeFavoritar, podeEditar, onFechar, onAtualizar }) {
  const [detalhe, setDetalhe] = useState(null);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [posicoes, setPosicoes] = useState(campeao.posicoes);
  const [mensagem, setMensagem] = useState("");
  const fecharRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();

    detalharCampeao(versao, campeao.id, controller.signal)
      .then(setDetalhe)
      .catch((error) => {
        if (!controller.signal.aborted) setErro(mensagemErro(error));
      });

    return () => controller.abort();
  }, [versao, campeao.id]);

  useEffect(() => {
    fecharRef.current?.focus();

    function tecla(evento) {
      if (evento.key === "Escape") onFechar();
    }

    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [onFechar]);

  async function alternarFavorito() {
    setSalvando(true);

    try {
      await favoritarCampeao(campeao.id, !campeao.favorito);
      onAtualizar(campeao.id, { favorito: !campeao.favorito });
    } catch (error) {
      setMensagem(mensagemErro(error));
    } finally {
      setSalvando(false);
    }
  }

  async function salvarPosicoes() {
    setSalvando(true);
    setMensagem("");

    try {
      const resposta = await salvarPosicoesCampeao(campeao.id, posicoes);
      onAtualizar(campeao.id, { posicoes, posicoesManuais: posicoes.length > 0 });
      setMensagem(resposta.mensagem);
    } catch (error) {
      setMensagem(mensagemErro(error));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div
      className="lol-detalhe"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lol-detalhe-titulo"
      onPointerDown={(evento) => {
        if (evento.target === evento.currentTarget) onFechar();
      }}
    >
      <article className="lol-detalhe-cartao">
        <header
          className="lol-detalhe-capa"
          style={{
            backgroundImage: `url(https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${campeao.id}_0.jpg)`,
          }}
        >
          <button
            ref={fecharRef}
            type="button"
            className="botao-secundario lol-detalhe-fechar"
            onClick={onFechar}
          >
            Fechar
          </button>
          <h2 id="lol-detalhe-titulo">{campeao.nome}</h2>
          <p>{campeao.titulo}</p>
        </header>

        <div className="lol-detalhe-corpo">
          <div className="lol-linha-acoes">
            {campeao.tags.map((tag) => (
              <span key={tag} className="lol-chip" aria-pressed="false">
                {CLASSES[tag] ?? tag}
              </span>
            ))}
            {campeao.posicoes.map((posicao) => (
              <span key={posicao} className="lol-tag-posicao">
                {posicao}
              </span>
            ))}
            {podeFavoritar && (
              <button
                type="button"
                className="botao-secundario"
                disabled={salvando}
                onClick={alternarFavorito}
              >
                {campeao.favorito ? "★ Remover dos favoritos" : "☆ Adicionar aos favoritos"}
              </button>
            )}
          </div>

          {campeao.posicoes.length === 0 && (
            <p>
              Ainda não há posições registradas para este campeão. Ele aparece
              em todas as buscas sem filtro de posição.
            </p>
          )}

          {erro && <p className="lol-erro">{erro}</p>}

          {detalhe && (
            <>
              <section>
                <h3>História</h3>
                <p>{textoLimpo(detalhe.lore || detalhe.blurb)}</p>
              </section>

              <section>
                <h3>Habilidades</h3>
                <ul className="lol-habilidades">
                  <li className="lol-habilidade">
                    <img
                      src={`https://ddragon.leagueoflegends.com/cdn/${versao}/img/passive/${detalhe.passive.image.full}`}
                      alt=""
                    />
                    <div>
                      <small>PASSIVA</small>
                      <strong>{detalhe.passive.name}</strong>
                      <p>{textoLimpo(detalhe.passive.description)}</p>
                    </div>
                  </li>

                  {detalhe.spells.map((spell, indice) => (
                    <li key={spell.id} className="lol-habilidade">
                      <img
                        src={`https://ddragon.leagueoflegends.com/cdn/${versao}/img/spell/${spell.image.full}`}
                        alt=""
                      />
                      <div>
                        <small>{TECLAS[indice]}</small>
                        <strong>{spell.name}</strong>
                        <p>{textoLimpo(spell.description)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}

          {!detalhe && !erro && <p role="status">Carregando habilidades...</p>}

          {podeEditar && (
            <section>
              <h3>Posições (administração)</h3>
              <p>
                {campeao.posicoesManuais
                  ? "Posições definidas manualmente."
                  : "Posições automáticas, calculadas pela taxa de jogo em cada rota."}{" "}
                Marque todas as rotas em que o campeão é jogado.
              </p>

              <div className="lol-chips" role="group" aria-label="Posições do campeão">
                {POSICOES.map((item) => (
                  <button
                    key={item.codigo}
                    type="button"
                    className="lol-chip"
                    aria-pressed={posicoes.includes(item.codigo)}
                    onClick={() =>
                      setPosicoes((atuais) =>
                        atuais.includes(item.codigo)
                          ? atuais.filter((p) => p !== item.codigo)
                          : [...atuais, item.codigo]
                      )
                    }
                  >
                    {item.nome}
                  </button>
                ))}
              </div>

              <div className="lol-linha-acoes" style={{ marginTop: 12 }}>
                <button
                  type="button"
                  className="botao-primario"
                  disabled={salvando}
                  onClick={salvarPosicoes}
                >
                  Salvar posições
                </button>
              </div>
            </section>
          )}

          {mensagem && <p role="status">{mensagem}</p>}
        </div>
      </article>
    </div>
  );
}
