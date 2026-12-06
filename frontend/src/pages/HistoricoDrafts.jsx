import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { mensagemErro } from "../services/api";
import { listarCampeoesArena } from "../services/CampeoesService";
import { listarDrafts } from "../services/DraftService";
import "../LolArena.css";

const STATUS = {
  preparando: "Em preparação",
  em_andamento: "Ao vivo",
  pausado: "Pausado",
  concluido: "Concluído",
};

export default function HistoricoDrafts() {
  const [parametros] = useSearchParams();
  const campeonatoId = parametros.get("campeonatoId") ?? "";
  const equipeId = parametros.get("equipeId") ?? "";

  const [drafts, setDrafts] = useState(null);
  const [imagens, setImagens] = useState({});
  const [erro, setErro] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    Promise.all([
      listarDrafts({ campeonatoId, equipeId }, controller.signal),
      listarCampeoesArena(controller.signal).catch(() => ({ campeoes: [] })),
    ])
      .then(([lista, catalogo]) => {
        setDrafts(lista);
        setImagens(Object.fromEntries(catalogo.campeoes.map((c) => [c.id, c.imagem])));
        setErro("");
      })
      .catch((error) => {
        if (!controller.signal.aborted) setErro(mensagemErro(error));
      });

    return () => controller.abort();
  }, [campeonatoId, equipeId]);

  const filtro = useMemo(() => {
    if (!drafts?.length) return "";
    if (campeonatoId) return ` · ${drafts[0].campeonato.nome}`;
    return "";
  }, [drafts, campeonatoId]);

  return (
    <main className="lol-pagina">
      <div className="titulo-pagina">
        <p className="categoria">LEAGUE OF LEGENDS</p>
        <h1>Drafts{filtro}</h1>
        <p>Composições, bans e picks registrados nas partidas do ARENA.</p>
      </div>

      {(campeonatoId || equipeId) && (
        <p>
          <Link to="/drafts" className="botao-secundario">Ver todos os Drafts</Link>
        </p>
      )}

      {erro && <p className="lol-erro" role="alert">{erro}</p>}
      {!drafts && !erro && <p role="status">Carregando Drafts...</p>}

      {drafts?.length === 0 && (
        <p className="estado-vazio">
          Nenhum Draft registrado ainda. Os organizadores abrem o Draft na página
          de cada partida do campeonato.
        </p>
      )}

      <div className="dr-historico">
        {drafts?.map((draft) => {
          const lado = (codigo) => draft.picks.filter((p) => p.lado === codigo);

          return (
            <Link key={draft.id} to={`/drafts/${draft.id}`} className="dr-historico-item">
              <div className="dr-historico-lado">
                <span className="dr-vez azul">{draft.azul.sigla}</span>
                {lado("AZUL").map((pick) => (
                  <img key={pick.campeaoId} src={imagens[pick.campeaoId]} alt={pick.campeaoId} title={pick.campeaoId} />
                ))}
              </div>

              <div className="dr-historico-meio">
                <strong>
                  {draft.azul.sigla} × {draft.vermelho.sigla}
                </strong>
                {draft.campeonato.nome} · Rodada {draft.rodada} · Jogo {draft.jogoNumero}
                <span>
                  {STATUS[draft.status]}
                  {draft.vencedoraId
                    ? ` · Vitória ${draft.vencedoraId === draft.azul.id ? draft.azul.sigla : draft.vermelho.sigla}`
                    : ""}
                </span>
              </div>

              <div className="dr-historico-lado vermelho">
                {lado("VERMELHO").map((pick) => (
                  <img key={pick.campeaoId} src={imagens[pick.campeaoId]} alt={pick.campeaoId} title={pick.campeaoId} />
                ))}
                <span className="dr-vez vermelho">{draft.vermelho.sigla}</span>
              </div>
            </Link>
          );
        })}
      </div>
    </main>
  );
}
