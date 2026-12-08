import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { mensagemErro } from "../../services/api";
import {
  adicionarOrganizador,
  consultarGestaoCampeonato,
  editarCampeonato,
  excluirCampeonato,
  gerarConfrontos,
  removerInscricao,
  removerOrganizador,
} from "../../services/GestaoService";
import { GestaoPlayoffs } from "./Chaveamento";
import "../../styles/GestaoArena.css";

const ABAS = [
  { id: "informacoes", nome: "Informações" },
  { id: "inscricoes", nome: "Inscrições" },
  { id: "confrontos", nome: "Confrontos" },
  { id: "playoffs", nome: "Mata-mata" },
  { id: "organizadores", nome: "Organizadores" },
];

// Converte uma data ISO para o valor de <input type="datetime-local">.
function paraCampoData(valor) {
  if (!valor) return "";
  const data = new Date(valor);
  const local = new Date(data.getTime() - data.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

// Painel exibido somente para organizadores do campeonato (ou administradores).
export default function GestaoCampeonato({ campeonatoId, onAlterado, jogo = "lol" }) {
  // No TFT, inscrições e rodadas ficam no painel do torneio.
  const abas = jogo === "tft" ? ABAS.filter((a) => a.id === "informacoes" || a.id === "organizadores") : ABAS;
  const [dados, setDados] = useState(null);
  const [aba, setAba] = useState("informacoes");
  const [erro, setErro] = useState("");

  const carregar = useCallback(
    async (signal) => {
      try {
        setDados(await consultarGestaoCampeonato(campeonatoId, signal));
        setErro("");
      } catch (error) {
        // Visitantes e jogadores sem permissão simplesmente não veem o painel.
        if (!signal?.aborted && error.status !== 401) setErro(mensagemErro(error));
      }
    },
    [campeonatoId]
  );

  useEffect(() => {
    const controller = new AbortController();

    consultarGestaoCampeonato(campeonatoId, controller.signal)
      .then((resposta) => {
        setDados(resposta);
        setErro("");
      })
      .catch((error) => {
        if (!controller.signal.aborted && error.status !== 401) setErro(mensagemErro(error));
      });

    return () => controller.abort();
  }, [campeonatoId]);

  if (erro) return <p className="gs-erro">{erro}</p>;
  if (!dados?.podeGerenciar) return null;

  async function recarregar() {
    await carregar();
    onAlterado?.();
  }

  return (
    <section className="gs-painel" aria-labelledby="gs-titulo">
      <h2 id="gs-titulo">Gestão do campeonato</h2>
      <p>Você é organizador deste campeonato.</p>

      <div className="gs-abas" role="tablist">
        {abas.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            className="gs-aba"
            aria-selected={aba === item.id}
            onClick={() => setAba(item.id)}
          >
            {item.nome}
          </button>
        ))}
      </div>

      {aba === "informacoes" && (
        <Informacoes dados={dados} campeonatoId={campeonatoId} onSalvo={recarregar} />
      )}
      {aba === "inscricoes" && (
        <Inscricoes dados={dados} campeonatoId={campeonatoId} onSalvo={recarregar} />
      )}
      {aba === "confrontos" && (
        <Confrontos dados={dados} campeonatoId={campeonatoId} onSalvo={recarregar} />
      )}
      {aba === "playoffs" && (
        <GestaoPlayoffs campeonatoId={campeonatoId} onSalvo={recarregar} />
      )}
      {aba === "organizadores" && (
        <Organizadores dados={dados} campeonatoId={campeonatoId} onSalvo={recarregar} />
      )}
    </section>
  );
}

function useEnvio() {
  const [ocupado, setOcupado] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");

  async function enviar(acao, aoConcluir) {
    setOcupado(true);
    setMensagem("");
    setErro("");

    try {
      const resposta = await acao();
      setMensagem(resposta?.mensagem ?? "Alterações salvas.");
      await aoConcluir?.(resposta);
    } catch (error) {
      setErro(mensagemErro(error));
    } finally {
      setOcupado(false);
    }
  }

  return { ocupado, mensagem, erro, enviar };
}

function Retorno({ mensagem, erro }) {
  return (
    <>
      {mensagem && <p className="gs-mensagem" role="status">{mensagem}</p>}
      {erro && <p className="gs-erro" role="alert">{erro}</p>}
    </>
  );
}

function Informacoes({ dados, campeonatoId, onSalvo }) {
  const navigate = useNavigate();
  const c = dados.campeonato;
  const { ocupado, mensagem, erro, enviar } = useEnvio();
  const [confirmacao, setConfirmacao] = useState("");

  const [campos, setCampos] = useState({
    nome: c.nome,
    limiteEquipes: String(c.limiteEquipes),
    status: c.status,
    descricao: c.descricao ?? "",
    formato: c.formato ?? "",
    inicioEm: paraCampoData(c.inicioEm),
    premiacao: c.premiacao ?? "",
    regulamento: c.regulamento ?? "",
    divisao: c.divisao ?? "",
    split: c.split ?? "",
  });

  const mudar = (evento) =>
    setCampos((atual) => ({ ...atual, [evento.target.name]: evento.target.value }));

  function salvar(evento) {
    evento.preventDefault();

    enviar(
      () =>
        editarCampeonato(campeonatoId, {
          ...campos,
          limiteEquipes: Number(campos.limiteEquipes),
          inicioEm: campos.inicioEm ? new Date(campos.inicioEm).toISOString() : null,
        }),
      onSalvo
    );
  }

  return (
    <>
      <form className="gs-formulario" onSubmit={salvar}>
        <div className="gs-campo">
          <label htmlFor="gs-nome">Nome</label>
          <input id="gs-nome" name="nome" value={campos.nome} onChange={mudar} minLength={3} maxLength={50} required />
        </div>

        <div className="gs-campo">
          <label htmlFor="gs-status">Situação</label>
          <select id="gs-status" name="status" value={campos.status} onChange={mudar}>
            {dados.situacoes.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
            {!dados.situacoes.includes(campos.status) && (
              <option value={campos.status}>{campos.status}</option>
            )}
          </select>
          <small>Somente "Inscrições abertas" aceita novas inscrições.</small>
        </div>

        <div className="gs-campo">
          <label htmlFor="gs-limite">{c.jogo === "Teamfight Tactics" ? "Vagas (jogadores)" : "Limite de equipes"}</label>
          <select id="gs-limite" name="limiteEquipes" value={campos.limiteEquipes} onChange={mudar}>
            {(c.jogo === "Teamfight Tactics" ? [8, 16, 24, 32, 48, 64] : [4, 8, 12, 16, 20]).map((n) => (
              <option key={n} value={n} disabled={n < c.equipesInscritas}>{n}</option>
            ))}
          </select>
          <small>
            {c.equipesInscritas} {c.jogo === "Teamfight Tactics" ? "jogador(es) inscrito(s)" : "equipe(s) inscrita(s)"}.
          </small>
        </div>

        <div className="gs-campo">
          <label htmlFor="gs-inicio">Início</label>
          <input id="gs-inicio" name="inicioEm" type="datetime-local" value={campos.inicioEm} onChange={mudar} />
        </div>

        <div className="gs-campo largo">
          <label htmlFor="gs-formato">Formato</label>
          <input id="gs-formato" name="formato" value={campos.formato} onChange={mudar} maxLength={120} placeholder="Ex.: pontos corridos, MD1, playoffs MD3" />
        </div>

        <div className="gs-campo largo">
          <label htmlFor="gs-descricao">Descrição</label>
          <textarea id="gs-descricao" name="descricao" value={campos.descricao} onChange={mudar} maxLength={2000} />
        </div>

        <div className="gs-campo">
          <label htmlFor="gs-divisao">Divisão (Rankings)</label>
          <select id="gs-divisao" name="divisao" value={campos.divisao} onChange={mudar}>
            <option value="">Sem divisão</option>
            {["S", "A", "B", "C", "D"].map((d) => <option key={d} value={d}>Divisão {d}</option>)}
          </select>
        </div>

        <div className="gs-campo">
          <label htmlFor="gs-split">Split / temporada</label>
          <input id="gs-split" name="split" value={campos.split} onChange={mudar} maxLength={20} placeholder="Ex.: 2026-1" />
        </div>

        <div className="gs-campo largo">
          <label htmlFor="gs-premiacao">Premiação</label>
          <textarea id="gs-premiacao" name="premiacao" value={campos.premiacao} onChange={mudar} maxLength={1000} />
        </div>

        <div className="gs-campo largo">
          <label htmlFor="gs-regulamento">Regulamento</label>
          <textarea id="gs-regulamento" name="regulamento" value={campos.regulamento} onChange={mudar} maxLength={8000} />
        </div>

        <Retorno mensagem={mensagem} erro={erro} />

        <div className="gs-acoes">
          <button type="submit" className="botao-primario" disabled={ocupado}>
            {ocupado ? "Salvando..." : "Salvar informações"}
          </button>
        </div>
      </form>

      <div className="gs-perigo">
        <h3>Excluir campeonato</h3>
        <p>
          {dados.totalPartidas > 0
            ? "Este campeonato já tem partidas e não pode ser excluído. Use a situação Encerrado."
            : "Remove o campeonato, as inscrições e os organizadores. Digite o nome do campeonato para confirmar."}
        </p>

        {dados.totalPartidas === 0 && (
          <div className="gs-acoes">
            <input
              className="lol-select"
              aria-label="Nome do campeonato para confirmar"
              value={confirmacao}
              onChange={(e) => setConfirmacao(e.target.value)}
              placeholder={c.nome}
            />
            <button
              type="button"
              className="botao-perigo"
              disabled={ocupado || confirmacao !== c.nome}
              onClick={() =>
                enviar(
                  () => excluirCampeonato(campeonatoId, confirmacao),
                  () => navigate("/campeonatos")
                )
              }
            >
              Excluir definitivamente
            </button>
          </div>
        )}
      </div>
    </>
  );
}

function Inscricoes({ dados, campeonatoId, onSalvo }) {
  const { ocupado, mensagem, erro, enviar } = useEnvio();

  return (
    <>
      <Retorno mensagem={mensagem} erro={erro} />

      {dados.inscricoes.length === 0 ? (
        <p className="estado-vazio">Nenhuma equipe inscrita.</p>
      ) : (
        <ul className="gs-lista">
          {dados.inscricoes.map((inscricao) => (
            <li key={inscricao.equipeId} className="gs-item">
              <div className="gs-item-info">
                <strong>
                  <Link to={`/equipes/${inscricao.equipeId}`}>
                    [{inscricao.sigla}] {inscricao.nome}
                  </Link>
                </strong>
                <small>
                  Capitão: {inscricao.capitaoNome} · inscrita em{" "}
                  {new Date(inscricao.criadoEm).toLocaleDateString("pt-BR")}
                </small>
              </div>

              <button
                type="button"
                className="botao-secundario"
                disabled={ocupado || inscricao.temPartidas}
                title={inscricao.temPartidas ? "A equipe já tem partidas neste campeonato." : undefined}
                onClick={() => {
                  if (window.confirm(`Remover a inscrição de ${inscricao.nome}?`)) {
                    enviar(() => removerInscricao(campeonatoId, inscricao.equipeId), onSalvo);
                  }
                }}
              >
                Remover inscrição
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Confrontos({ dados, campeonatoId, onSalvo }) {
  const { ocupado, mensagem, erro, enviar } = useEnvio();
  const [campos, setCampos] = useState({
    inicioEm: "",
    diasEntreRodadas: "7",
    formatoSerie: "MD1",
    idaEVolta: false,
  });

  const n = dados.inscricoes.length;
  const rodadas = n < 2 ? 0 : (n % 2 === 0 ? n - 1 : n) * (campos.idaEVolta ? 2 : 1);
  const partidas = n < 2 ? 0 : ((n * (n - 1)) / 2) * (campos.idaEVolta ? 2 : 1);

  return (
    <form
      className="gs-formulario"
      onSubmit={(evento) => {
        evento.preventDefault();
        enviar(
          () =>
            gerarConfrontos(campeonatoId, {
              inicioEm: new Date(campos.inicioEm).toISOString(),
              diasEntreRodadas: Number(campos.diasEntreRodadas),
              formatoSerie: campos.formatoSerie,
              idaEVolta: campos.idaEVolta,
            }),
          onSalvo
        );
      }}
    >
      <p className="gs-campo largo" style={{ color: "#b5b7c5", margin: 0 }}>
        Gera a tabela de pontos corridos: cada equipe enfrenta todas as outras.
        {dados.totalPartidas > 0
          ? " Este campeonato já tem partidas; cadastre novos confrontos manualmente na página de classificação."
          : ` Com ${n} equipes: ${partidas} partidas em ${rodadas} rodadas.`}
      </p>

      {dados.totalPartidas === 0 && (
        <>
          <div className="gs-campo">
            <label htmlFor="gs-g-inicio">Primeira rodada</label>
            <input
              id="gs-g-inicio"
              type="datetime-local"
              required
              value={campos.inicioEm}
              onChange={(e) => setCampos({ ...campos, inicioEm: e.target.value })}
            />
          </div>

          <div className="gs-campo">
            <label htmlFor="gs-g-dias">Dias entre rodadas</label>
            <input
              id="gs-g-dias"
              type="number"
              min="0"
              max="60"
              value={campos.diasEntreRodadas}
              onChange={(e) => setCampos({ ...campos, diasEntreRodadas: e.target.value })}
            />
          </div>

          <div className="gs-campo">
            <label htmlFor="gs-g-formato">Formato de cada partida</label>
            <select
              id="gs-g-formato"
              value={campos.formatoSerie}
              onChange={(e) => setCampos({ ...campos, formatoSerie: e.target.value })}
            >
              <option value="MD1">MD1</option>
              <option value="MD3">MD3</option>
              <option value="MD5">MD5</option>
            </select>
          </div>

          <label className="gs-campo" style={{ alignContent: "end" }}>
            <span>
              <input
                type="checkbox"
                checked={campos.idaEVolta}
                onChange={(e) => setCampos({ ...campos, idaEVolta: e.target.checked })}
                style={{ width: "auto", minHeight: 0, marginRight: 8 }}
              />
              Turno e returno (ida e volta)
            </span>
          </label>

          <Retorno mensagem={mensagem} erro={erro} />

          <div className="gs-acoes">
            <button type="submit" className="botao-primario" disabled={ocupado || n < 2}>
              {ocupado ? "Gerando..." : "Gerar confrontos"}
            </button>
          </div>
        </>
      )}

      <div className="gs-acoes">
        <Link to="/torneios/lol/classificacao" className="botao-secundario">
          Ver confrontos e classificação
        </Link>
        <Link to={`/drafts?campeonatoId=${campeonatoId}`} className="botao-secundario">
          Drafts do campeonato
        </Link>
      </div>
    </form>
  );
}

function Organizadores({ dados, campeonatoId, onSalvo }) {
  const { ocupado, mensagem, erro, enviar } = useEnvio();
  const [email, setEmail] = useState("");

  return (
    <>
      <ul className="gs-lista">
        {dados.organizadores.map((org) => (
          <li key={org.usuarioId} className="gs-item">
            <div className="gs-item-info">
              <strong>{org.nome}</strong>
              <small>{org.email}</small>
            </div>

            <button
              type="button"
              className="botao-secundario"
              disabled={ocupado || dados.organizadores.length <= 1}
              onClick={() => {
                if (window.confirm(`Remover ${org.nome} da organização?`)) {
                  enviar(() => removerOrganizador(campeonatoId, org.usuarioId), onSalvo);
                }
              }}
            >
              Remover
            </button>
          </li>
        ))}
      </ul>

      <form
        className="gs-formulario"
        style={{ marginTop: 16 }}
        onSubmit={(evento) => {
          evento.preventDefault();
          enviar(() => adicionarOrganizador(campeonatoId, email), async () => {
            setEmail("");
            await onSalvo();
          });
        }}
      >
        <div className="gs-campo">
          <label htmlFor="gs-org-email">E-mail da conta</label>
          <input
            id="gs-org-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        <div className="gs-acoes" style={{ gridColumn: "auto", alignSelf: "end" }}>
          <button type="submit" className="botao-primario" disabled={ocupado}>
            Adicionar organizador
          </button>
        </div>

        <Retorno mensagem={mensagem} erro={erro} />
      </form>
    </>
  );
}
