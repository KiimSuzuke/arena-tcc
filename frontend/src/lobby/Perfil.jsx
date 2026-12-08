import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { mensagemErro } from "../services/api";
import Avatar from "./Avatar";
import { lobby } from "./LobbyService";
import { DECORACOES, NOME_STATUS, TEMAS } from "./utils";

export function SeloElite({ titulo = "ARENA Elite" }) {
  return (
    <span className="lb-selo-elite" title={titulo} aria-label={titulo} role="img">
      ◆
    </span>
  );
}

function fundoBanner(perfil) {
  if (perfil?.bannerDe || perfil?.bannerAte) {
    return `linear-gradient(135deg, ${perfil.bannerDe ?? perfil.bannerAte}, ${perfil.bannerAte ?? perfil.bannerDe})`;
  }
  return perfil?.corDestaque ?? "#3a3550";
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
        <button type="button" className="lb-icone lb-perfil-fechar" onClick={onFechar} aria-label="Fechar">
          ✕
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
                {p.nome} {p.elite && <SeloElite titulo={`ARENA Elite desde ${dataCurta(p.eliteDesde)}`} />}
              </h2>
              <p className="lb-perfil-tag">
                {p.nome}#{p.id} · {NOME_STATUS[presenca] ?? "Offline"}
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
export function EditarPerfil({ app, onFechar, onAbrirElite }) {
  const atual = app.meuPerfil ?? {};
  const elite = app.ehElite;
  const [bio, setBio] = useState(atual.bio ?? "");
  const [statusEmoji, setStatusEmoji] = useState(atual.statusEmoji ?? "");
  const [statusTexto, setStatusTexto] = useState(atual.statusTexto ?? "");
  const [corDestaque, setCorDestaque] = useState(atual.corDestaque ?? "#6b4ef0");
  const [bannerDe, setBannerDe] = useState(atual.bannerDe ?? "#6b4ef0");
  const [bannerAte, setBannerAte] = useState(atual.bannerAte ?? "#22c55e");
  const [decoracao, setDecoracao] = useState(atual.decoracao ?? "nenhuma");
  const [tema, setTema] = useState(atual.tema ?? "padrao");
  const [personalizar, setPersonalizar] = useState(Boolean(atual.bannerDe || atual.corDestaque));
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const primeiro = useRef(null);

  useEffect(() => {
    primeiro.current?.focus();
    const tecla = (e) => e.key === "Escape" && onFechar();
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [onFechar]);

  const previa = {
    ...app.estado.eu,
    bio,
    statusEmoji,
    statusTexto,
    elite,
    corDestaque: elite && personalizar ? corDestaque : null,
    bannerDe: elite && personalizar ? bannerDe : null,
    bannerAte: elite && personalizar ? bannerAte : null,
  };

  async function salvar(e) {
    e.preventDefault();
    setErro("");
    setOcupado(true);
    const perfil = {
      bio,
      statusTexto,
      statusEmoji,
      ...(elite
        ? {
            corDestaque: personalizar ? corDestaque : null,
            bannerDe: personalizar ? bannerDe : null,
            bannerAte: personalizar ? bannerAte : null,
            decoracao,
            tema,
          }
        : {}),
    };
    try {
      await lobby.salvarPerfil(perfil);
      await app.recarregarPerfil(app.estado.eu.id);
      onFechar();
    } catch (error) {
      setErro(mensagemErro(error));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="lb-modal-fundo" onPointerDown={(e) => e.target === e.currentTarget && onFechar()}>
      <form className="lb-modal lb-modal-largo" role="dialog" aria-modal="true" aria-labelledby="lb-perfil-titulo" onSubmit={salvar}>
        <header>
          <h2 id="lb-perfil-titulo">Meu perfil no Lobby</h2>
          <button type="button" className="lb-icone" onClick={onFechar} aria-label="Fechar">
            ✕
          </button>
        </header>

        <div className="lb-perfil-edicao">
          <div className="lb-perfil-campos">
            <label htmlFor="lb-bio">Sobre mim</label>
            <textarea id="lb-bio" ref={primeiro} value={bio} maxLength={190} rows={3} onChange={(e) => setBio(e.target.value)} />
            <small className="lb-dica">{190 - bio.length} caracteres restantes</small>

            <label htmlFor="lb-status-texto">Status personalizado</label>
            <div className="lb-status-linha">
              <input
                aria-label="Emoji do status"
                className="lb-status-emoji"
                value={statusEmoji}
                maxLength={4}
                placeholder="🎮"
                onChange={(e) => setStatusEmoji(e.target.value)}
              />
              <input
                id="lb-status-texto"
                value={statusTexto}
                maxLength={60}
                placeholder="Ranqueando no TFT"
                onChange={(e) => setStatusTexto(e.target.value)}
              />
            </div>

            <fieldset className="lb-elite-campos" disabled={!elite}>
              <legend>
                <SeloElite /> Personalização Elite
              </legend>
              {!elite && (
                <p className="lb-dica">
                  Banner, cor de destaque, decoração do avatar e temas do app são do ARENA Elite.{" "}
                  <button type="button" className="lb-link" onClick={onAbrirElite}>
                    Conhecer o Elite
                  </button>
                </p>
              )}
              <label className="lb-checagem">
                <input type="checkbox" checked={personalizar} onChange={(e) => setPersonalizar(e.target.checked)} /> Banner e
                cor de destaque
              </label>
              {personalizar && (
                <div className="lb-cores">
                  <label>
                    Banner (início) <input type="color" value={bannerDe} onChange={(e) => setBannerDe(e.target.value)} />
                  </label>
                  <label>
                    Banner (fim) <input type="color" value={bannerAte} onChange={(e) => setBannerAte(e.target.value)} />
                  </label>
                  <label>
                    Destaque <input type="color" value={corDestaque} onChange={(e) => setCorDestaque(e.target.value)} />
                  </label>
                </div>
              )}

              <span className="lb-rotulo">Decoração do avatar</span>
              <div className="lb-opcoes" role="radiogroup" aria-label="Decoração do avatar">
                {DECORACOES.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    role="radio"
                    aria-checked={decoracao === d.id}
                    className="lb-opcao"
                    onClick={() => setDecoracao(d.id)}
                  >
                    <Avatar usuario={app.estado.eu} tamanho={36} decoracao={d.id} />
                    {d.nome}
                  </button>
                ))}
              </div>

              <span className="lb-rotulo">Tema do app</span>
              <div className="lb-opcoes" role="radiogroup" aria-label="Tema do app">
                {TEMAS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={tema === t.id}
                    className="lb-opcao"
                    onClick={() => setTema(t.id)}
                  >
                    <span className="lb-amostra-tema" style={{ background: `linear-gradient(135deg, ${t.cores[0]} 55%, ${t.cores[1]})` }} />
                    {t.nome}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>

          <div className="lb-perfil-previa" aria-label="Prévia do perfil">
            <div className="lb-cartao-perfil lb-cartao-previa" style={{ "--lb-destaque-perfil": previa.corDestaque ?? "#6b4ef0" }}>
              <div className="lb-perfil-banner" style={{ background: fundoBanner(previa) }} />
              <div className="lb-perfil-avatar">
                <Avatar usuario={previa} tamanho={72} presenca={app.estado.status === "invisivel" ? "offline" : app.estado.status} decoracao={elite ? decoracao : "nenhuma"} />
              </div>
              <div className="lb-perfil-corpo">
                <h2>
                  {previa.nome} {elite && <SeloElite />}
                </h2>
                {(statusEmoji || statusTexto) && (
                  <p className="lb-perfil-status">
                    {statusEmoji} {statusTexto}
                  </p>
                )}
                {bio && <p className="lb-perfil-bio">{bio}</p>}
              </div>
            </div>
          </div>
        </div>

        {erro && <p className="lb-aviso-inline" role="alert">{erro}</p>}
        <div className="lb-entrar-acoes lb-modal-rodape">
          <button type="button" className="lb-botao lb-botao-secundario" onClick={onFechar}>
            Cancelar
          </button>
          <button type="submit" className="lb-botao" disabled={ocupado}>
            Salvar
          </button>
        </div>
      </form>
    </div>
  );
}
