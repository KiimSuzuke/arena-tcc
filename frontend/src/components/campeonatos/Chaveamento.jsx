import { useEffect, useState } from "react";
import { Link } from "react-router";
import { mensagemErro } from "../../services/api";
import { avancarPlayoffs, consultarPlayoffs } from "../../services/GestaoService";

function nomeFase(quantidade) {
  if (quantidade === 1) return "Final";
  if (quantidade === 2) return "Semifinal";
  if (quantidade === 4) return "Quartas de final";
  if (quantidade === 8) return "Oitavas de final";
  return `Fase de ${quantidade * 2}`;
}

function Lado({ equipe, vencedora, gols }) {
  const venceu = vencedora === equipe.id;
  return (
    <div className="pf-lado" data-vencedora={venceu}>
      <span className="pf-sigla">{equipe.sigla}</span>
      <span className="pf-nome">{equipe.nome}</span>
      <strong>{gols}</strong>
    </div>
  );
}

// Chave do mata-mata, visível para todos na página do campeonato.
export default function Chaveamento({ campeonatoId, versao }) {
  const [dados, setDados] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    consultarPlayoffs(campeonatoId, controller.signal).then(setDados).catch(() => null);
    return () => controller.abort();
  }, [campeonatoId, versao]);

  if (!dados || dados.fases.length === 0) return null;

  return (
    <section className="gs-painel pf-painel" aria-labelledby="pf-titulo">
      <h2 id="pf-titulo">Mata-mata</h2>
      {dados.campeao && (
        <p className="pf-campeao">
          🏆 Campeão: <Link to={`/equipes/${dados.campeao.id}`}>{dados.campeao.nome}</Link>
        </p>
      )}
      <div className="pf-chave">
        {dados.fases.map((fase) => (
          <div key={fase.rodada} className="pf-fase">
            <h3>{nomeFase(fase.quantidade)}</h3>
            <ul>
              {fase.partidas.map((p) => (
                <li key={p.id}>
                  <Link className="pf-partida" to={`/campeonatos/${campeonatoId}/partidas/${p.id}`}>
                    <Lado equipe={p.equipeA} vencedora={p.vencedoraId} gols={p.placar.a} />
                    <Lado equipe={p.equipeB} vencedora={p.vencedoraId} gols={p.placar.b} />
                    <small>
                      {p.formatoSerie}
                      {p.status === "finalizada"
                        ? " · encerrada"
                        : p.inicioEm
                          ? ` · ${new Date(p.inicioEm).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}`
                          : " · a definir"}
                    </small>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

// Formulário do organizador (aba Mata-mata da gestão).
export function GestaoPlayoffs({ campeonatoId, onSalvo }) {
  const [dados, setDados] = useState(null);
  const [campos, setCampos] = useState({ equipes: "4", formatoSerie: "MD3", inicioEm: "" });
  const [estado, setEstado] = useState({ ocupado: false, mensagem: "", erro: "" });
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    consultarPlayoffs(campeonatoId, controller.signal).then(setDados).catch(() => null);
    return () => controller.abort();
  }, [campeonatoId, versao]);

  const comecou = (dados?.fases.length ?? 0) > 0;

  async function enviar(evento) {
    evento.preventDefault();
    setEstado({ ocupado: true, mensagem: "", erro: "" });

    try {
      const resposta = await avancarPlayoffs(campeonatoId, {
        equipes: Number(campos.equipes),
        formatoSerie: campos.formatoSerie,
        inicioEm: campos.inicioEm ? new Date(campos.inicioEm).toISOString() : null,
      });
      setEstado({ ocupado: false, mensagem: resposta.mensagem, erro: "" });
      setVersao((v) => v + 1);
      onSalvo?.();
    } catch (error) {
      setEstado({ ocupado: false, mensagem: "", erro: mensagemErro(error) });
    }
  }

  if (dados?.campeao) {
    return <p className="gs-mensagem">O campeonato terminou. Campeão: {dados.campeao.nome}.</p>;
  }

  return (
    <form className="gs-formulario" onSubmit={enviar}>
      <p className="gs-campo largo" style={{ color: "#b5b7c5", margin: 0 }}>
        {comecou
          ? "Quando todas as partidas da fase atual tiverem resultado, gere a próxima fase com as vencedoras."
          : "Quando a fase de grupos terminar, as melhores equipes da classificação entram no mata-mata (1º x último, 2º x penúltimo...). O mata-mata não soma pontos na classificação."}
      </p>

      {!comecou && (
        <div className="gs-campo">
          <label htmlFor="pf-equipes">Equipes no mata-mata</label>
          <select id="pf-equipes" value={campos.equipes} onChange={(e) => setCampos({ ...campos, equipes: e.target.value })}>
            <option value="2">2 (final direta)</option>
            <option value="4">4 (semifinal)</option>
            <option value="8">8 (quartas de final)</option>
          </select>
        </div>
      )}

      <div className="gs-campo">
        <label htmlFor="pf-formato">Formato das séries</label>
        <select id="pf-formato" value={campos.formatoSerie} onChange={(e) => setCampos({ ...campos, formatoSerie: e.target.value })}>
          <option value="MD1">MD1</option>
          <option value="MD3">MD3</option>
          <option value="MD5">MD5</option>
        </select>
      </div>

      <div className="gs-campo">
        <label htmlFor="pf-inicio">Data e hora (opcional)</label>
        <input id="pf-inicio" type="datetime-local" value={campos.inicioEm} onChange={(e) => setCampos({ ...campos, inicioEm: e.target.value })} />
      </div>

      <div className="gs-acoes largo">
        <button type="submit" className="botao-primario" disabled={estado.ocupado}>
          {comecou ? "Gerar próxima fase" : "Gerar mata-mata"}
        </button>
      </div>

      {estado.mensagem && <p className="gs-mensagem largo" role="status">{estado.mensagem}</p>}
      {estado.erro && <p className="gs-erro largo" role="alert">{estado.erro}</p>}
    </form>
  );
}
