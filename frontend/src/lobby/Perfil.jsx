import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { mensagemErro } from "../services/api";
import Avatar from "./Avatar";
import { lobby } from "./LobbyService";
import { NOME_STATUS, fundoBanner } from "./utils";
import Icone from "./Icones";

export function SeloElite({ titulo = "ARENA Elite" }) {
  return (
    <span className="lb-selo-elite" data-dica={titulo} aria-label={titulo} role="img">
      <Icone nome="diamante" tamanho={12} />
    </span>
  );
}

export function SeloEquipe() {
  return (
    <span className="lb-selo-equipe" data-dica="Equipe ARENA" aria-label="Equipe ARENA" role="img">
      <Icone nome="escudo" tamanho={12} />
    </span>
  );
}

// Nome com o estilo escolhido no Elite (neon, gradiente…).
export function NomeEstilizado({ nome, estilo }) {
  if (!estilo || estilo === "padrao") return nome;
  return (
    <span className="lb-nome-estilo" data-estilo={estilo}>
      {nome}
    </span>
  );
}

// Efeito animado sobre o cartão do perfil (só enfeite).
export function EfeitoPerfil({ efeito }) {
  if (!efeito || efeito === "nenhum") return null;
  return <div className="lb-efeito-perfil" data-efeito={efeito} aria-hidden="true" />;
}


const dataCurta = (valor) =>
  valor ? new Date(valor).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" }) : "";

// Cartão de perfil (abre ao clicar no nome ou na foto de alguém).
export function CartaoPerfil({ usuarioId, app, onFechar, onMensagem, onLigar }) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const ref = useRef(null);
  const eu = app.estado.eu;

  useEffect(() => {
    const controle = new AbortController();
    lobby
      .perfil(usuarioId, controle.signal)
      .then(setDados)
      .catch((error) => !controle.signal.aborted && setErro(mensagemErro(error)));
    return () => controle.abort();
  }, [usuarioId]);

  useEffect(() => {
    const anterior = document.activeElement;
    ref.current?.focus();
    const tecla = (e) => e.key === "Escape" && onFechar();
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("keydown", tecla);
      if (anterior instanceof HTMLElement) anterior.focus();
    };
  }, [onFechar]);

  const p = dados?.perfil;
  const presenca = dados?.presenca ?? "offline";
  const souEu = usuarioId === eu.id;
  const bloqueado = app.bloqueados.has(usuarioId);

  // Moderação: vale para o servidor aberto na tela.
  const { pathname } = useLocation();
  const servidorAberto = /^\/lobby\/s\/(\d+)/.exec(pathname)?.[1];
  const servidor = servidorAberto ? app.servidores[Number(servidorAberto)]?.servidor : null;
  const membro = servidor?.membros.find((m) => m.id === usuarioId);
  const meuPapel = servidor?.papel;
  const podeModerar =
    !souEu && membro && (meuPapel === "dono" ? membro.papel !== "dono" : meuPapel === "moderador" && membro.papel === "membro");
  const [banindo, setBanindo] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [feito, setFeito] = useState("");
  const [nota, setNota] = useState(null); // null = ainda não mexeu
  const notaSalva = useRef(null);

  async function salvarNota() {
    const texto = (nota ?? "").trim();
    if (nota === null || texto === (notaSalva.current ?? dados?.perfil?.nota ?? "")) return;
    try {
      await lobby.salvarNota(usuarioId, texto);
      notaSalva.current = texto;
    } catch (error) {
      setErro(mensagemErro(error));
    }
  }

  async function acao(fn) {
    setErro("");
    try {
      const r = await fn();
      setFeito(r?.mensagem ?? "Pronto.");
      return true;
    } catch (error) {
      setErro(mensagemErro(error));
      return false;
    }
  }

  async function adicionar() {
    try {
      await lobby.pedirAmizade(usuarioId);
      setDados((d) => ({ ...d, perfil: { ...d.perfil, amizade: "pendente" } }));
    } catch (error) {
      setErro(mensagemErro(error));
    }
  }

  return (
    <div className="lb-modal-fundo" onPointerDown={(e) => e.target === e.currentTarget && onFechar()}>
      <div
        className="lb-cartao-perfil"
        role="dialog"
        aria-modal="true"
        aria-label={p ? `Perfil de ${p.nome}` : "Perfil"}
        tabIndex={-1}
        ref={ref}
        style={{ "--lb-destaque-perfil": p?.corDestaque ?? "#6b4ef0" }}
      >
        <div className="lb-perfil-banner" style={{ background: fundoBanner(p) }} />
        {p?.elite && <EfeitoPerfil efeito={p.efeito} />}
        <button type="button" className="lb-icone lb-perfil-fechar" onClick={onFechar} aria-label="Fechar">
          <Icone nome="fechar" tamanho={18} />
        </button>
        {!p && !erro && <p className="lb-vazio" role="status">Carregando perfil…</p>}
        {erro && <p className="lb-aviso-inline" role="alert">{erro}</p>}
        {p && (
          <>
            <div className="lb-perfil-avatar">
              <Avatar usuario={p} tamanho={84} presenca={presenca} decoracao={p.elite ? p.decoracao : "nenhuma"} />
            </div>
            <div className="lb-perfil-corpo">
              <h2>
                <NomeEstilizado nome={p.nome} estilo={p.elite ? p.estiloNome : null} />{" "}
                {p.equipe && <SeloEquipe />}
                {p.elite && <SeloElite titulo={`ARENA Elite desde ${dataCurta(p.eliteDesde)}`} />}
              </h2>
              <p className="lb-perfil-tag">
                {p.nome}#{p.id}
                {p.pronomes && ` · ${p.pronomes}`} · {NOME_STATUS[presenca] ?? "Offline"}
              </p>
              {(p.statusEmoji || p.statusTexto) && (
                <p className="lb-perfil-status">
                  {p.statusEmoji} {p.statusTexto}
                </p>
              )}
              {p.bio && (
                <>
                  <h3>Sobre mim</h3>
                  <p className="lb-perfil-bio">{p.bio}</p>
                </>
              )}
              <h3>Membro do ARENA desde</h3>
              <p>{dataCurta(p.membroDesde)}</p>
              {p.servidoresEmComum.length > 0 && (
                <>
                  <h3>Servidores em comum ({p.servidoresEmComum.length})</h3>
                  <p>{p.servidoresEmComum.map((s) => s.nome).join(", ")}</p>
                </>
              )}
              {!souEu && (
                <>
                  <h3>
                    <label htmlFor="lb-nota-perfil">Nota (visível apenas para você)</label>
                  </h3>
                  <textarea
                    id="lb-nota-perfil"
                    className="lb-nota"
                    rows={2}
                    maxLength={256}
                    placeholder="Clique para adicionar uma nota"
                    value={nota ?? p.nota ?? ""}
                    onChange={(e) => setNota(e.target.value)}
                    onBlur={salvarNota}
                  />
                </>
              )}
              {!souEu && (
                <div className="lb-perfil-acoes">
                  {p.amizade === "aceita" && (
                    <>
                      <button type="button" className="lb-botao" onClick={() => onMensagem?.(usuarioId)}>
                        Mensagem
                      </button>
                      <button type="button" className="lb-botao lb-ok" onClick={() => onLigar?.(usuarioId)}>
                        Ligar
                      </button>
                    </>
                  )}
                  {p.amizade === "pendente" && <span className="lb-dica">Pedido de amizade pendente</span>}
                  {!p.amizade && !bloqueado && (
                    <button type="button" className="lb-botao" onClick={adicionar}>
                      Adicionar amigo
                    </button>
                  )}
                  <button
                    type="button"
                    className={`lb-botao ${bloqueado ? "lb-botao-secundario" : "lb-perigo-suave"}`}
                    onClick={() => acao(() => (bloqueado ? lobby.desbloquear(usuarioId) : lobby.bloquear(usuarioId)))}
                  >
                    {bloqueado ? "Desbloquear" : "Bloquear"}
                  </button>
                </div>
              )}
              {podeModerar && (
                <section className="lb-perfil-moderacao" aria-label={`Moderação em ${servidor.nome}`}>
                  <h3>Moderação em {servidor.nome}</h3>
                  <div className="lb-perfil-acoes">
                    {meuPapel === "dono" && (
                      <button
                        type="button"
                        className="lb-botao lb-botao-secundario"
                        onClick={() => acao(() => lobby.mudarPapel(servidor.id, usuarioId, membro.papel === "moderador" ? "membro" : "moderador"))}
                      >
                        {membro.papel === "moderador" ? "Tirar de moderador" : "Tornar moderador"}
                      </button>
                    )}
                    <button type="button" className="lb-botao lb-botao-secundario" onClick={() => acao(() => lobby.expulsar(servidor.id, usuarioId))}>
                      Expulsar
                    </button>
                    <button type="button" className="lb-botao lb-perigo-suave" onClick={() => setBanindo((v) => !v)} aria-expanded={banindo}>
                      Banir…
                    </button>
                  </div>
                  {banindo && (
                    <form
                      className="lb-banir"
                      onSubmit={(e) => {
                        e.preventDefault();
                        acao(() => lobby.banir(servidor.id, usuarioId, motivo.trim())).then((ok) => ok && setBanindo(false));
                      }}
                    >
                      <label htmlFor="lb-motivo-ban">Motivo (opcional, só a moderação vê)</label>
                      <input id="lb-motivo-ban" value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} />
                      <button type="submit" className="lb-botao lb-perigo">Banir de {servidor.nome}</button>
                    </form>
                  )}
                </section>
              )}
              {feito && <p className="lb-dica" role="status">{feito}</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// Editar o próprio perfil do Lobby (bio e status para todos; o resto é Elite).
