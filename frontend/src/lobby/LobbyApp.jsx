import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams } from "react-router";
import { useConta } from "../context/ContaContext";
import { mensagemErro } from "../services/api";
import Amigos from "./Amigos";
import { abrirNoArena, useAppLobby } from "./appLobby";
import Avatar from "./Avatar";
import Conversa from "./Conversa";
import Elite from "./Elite";
import Configuracoes from "./Configuracoes";
import { CartaoPerfil, NomeEstilizado, SeloElite } from "./Perfil";
import { usePreferenciasLobby } from "./preferenciasLobby";
import { imagemEmoji, lobby } from "./LobbyService";
import PainelChamada, { ControlesChamada } from "./PainelChamada";
import useLobby from "./useLobby";
import { NOME_STATUS, dataHora, iniciais, textoSimples } from "./utils";
import "./Lobby.css";

// ARENA Lobby: bate-papo entre amigos inspirado no Discord, separado do
// site (layout próprio). O ícone do ARENA no topo da barra leva de volta ao
// ARENA.
export default function LobbyApp() {
  const { usuario, carregando } = useConta();

  useEffect(() => {
    const anterior = document.title;
    document.title = "ARENA Lobby";
    document.documentElement.classList.add("lb-html");
    // Identidade do app ARENA Lobby (instala separado do ARENA).
    const trocas = [
      ['link[rel="manifest"]', "href", "/lobby.webmanifest"],
      ['link[rel="icon"]', "href", "/icones-lobby/favicon.svg"],
      ['link[rel="apple-touch-icon"]', "href", "/icones-lobby/icone-192.png"],
      ['meta[name="theme-color"]', "content", "#14121d"],
    ].map(([seletor, atributo, valor]) => {
      const el = document.querySelector(seletor);
      const antes = el?.getAttribute(atributo);
      if (el && antes !== valor) el.setAttribute(atributo, valor);
      return () => el && antes != null && el.setAttribute(atributo, antes);
    });
    return () => {
      document.title = anterior;
      document.documentElement.classList.remove("lb-html");
      trocas.forEach((desfazer) => desfazer());
    };
  }, []);

  if (carregando) {
    return (
      <div className="lb-raiz lb-centro" role="status">
        <img src="/icone-192.png" alt="" width="72" height="72" className="lb-pulso" />
        <p>Abrindo o Lobby…</p>
      </div>
    );
  }

  if (!usuario) return <TelaEntrar />;
  return <Lobby />;
}

function TelaEntrar() {
  const { pathname } = useLocation();
  return (
    <main className="lb-raiz lb-centro lb-entrar">
      <img src="/icone-192.png" alt="" width="96" height="96" />
      <h1>ARENA Lobby</h1>
      <p>Converse com os amigos, crie servidores para o seu time e transmita a sua tela nas partidas.</p>
      <div className="lb-entrar-acoes">
        <Link className="lb-botao" to={`/login?voltar=${encodeURIComponent(pathname)}`}>Entrar</Link>
        <Link className="lb-botao lb-botao-secundario" to="/cadastro">Criar conta</Link>
      </div>
      <Link to="/" className="lb-voltar-arena" onClick={(e) => abrirNoArena("/") && e.preventDefault()}>
        ← Ir para o ARENA
      </Link>
    </main>
  );
}

function Lobby() {
  const app = useLobby(true);
  const { estado, erro, conexao, chamada, tocando, setTocando, entrarNaChamada, sairDaChamada } = app;
  const [menuAberto, setMenuAberto] = useState(false);
  const [modal, setModal] = useState(null);
  const [aviso, setAviso] = useState("");
  const [perfilAberto, setPerfilAberto] = useState(null);
  const [configuracoes, setConfiguracoes] = useState(null); // seção aberta nas configurações
  const preferencias = usePreferenciasLobby();
  const [alvo, setAlvo] = useState(null); // { chave, id }: pular para uma mensagem (busca)
  const location = useLocation();
  const navigate = useNavigate();

  // Fecha o menu (celular) ao navegar.
  const [rotaAnterior, setRotaAnterior] = useState(location.pathname);
  if (rotaAnterior !== location.pathname) {
    setRotaAnterior(location.pathname);
    setMenuAberto(false);
  }

  // Pede permissão de notificação uma vez (só depois de um clique).
  useEffect(() => {
    const pedir = () => {
      if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => null);
      window.removeEventListener("pointerdown", pedir);
    };
    window.addEventListener("pointerdown", pedir);
    return () => window.removeEventListener("pointerdown", pedir);
  }, []);

  // Todos os nomes conhecidos (amigos, diretas, membros dos servidores).
  const usuarios = useMemo(() => {
    const mapa = {};
    if (!estado) return mapa;
    mapa[estado.eu.id] = estado.eu;
    for (const a of estado.amizades) mapa[a.usuario.id] = a.usuario;
    for (const d of estado.diretas) mapa[d.usuario.id] = d.usuario;
    for (const s of Object.values(app.servidores)) for (const m of s.servidor.membros) mapa[m.id] = m;
    return mapa;
  }, [estado, app.servidores]);

  const nomes = useMemo(() => Object.fromEntries(Object.entries(usuarios).map(([id, u]) => [id, u.nome])), [usuarios]);

  async function ligar(sala) {
    setAviso("");
    try {
      await entrarNaChamada(sala);
    } catch (error) {
      setAviso(mensagemErro(error));
    }
  }

  async function ligarPara(usuarioId) {
    try {
      const { chave } = await lobby.abrirDireta(usuarioId);
      navigate(`/lobby/dm/${chave.slice(1)}`);
      await ligar(chave);
    } catch (error) {
      setAviso(mensagemErro(error));
    }
  }

  if (erro && !estado) {
    return (
      <div className="lb-raiz lb-centro" role="alert">
        <p>Não foi possível abrir o Lobby: {erro}</p>
        <Link className="lb-botao" to="/">Voltar ao ARENA</Link>
      </div>
    );
  }

  if (!estado) {
    return (
      <div className="lb-raiz lb-centro" role="status">
        <img src="/icone-192.png" alt="" width="72" height="72" className="lb-pulso" />
        <p>Conectando…</p>
      </div>
    );
  }

  const quemLiga = tocando ? usuarios[tocando.de] : null;
  const tema = app.ehElite ? app.meuPerfil?.tema ?? "padrao" : "padrao";

  async function mensagemPara(usuarioId) {
    try {
      const { chave } = await lobby.abrirDireta(usuarioId);
      setPerfilAberto(null);
      navigate(`/lobby/dm/${chave.slice(1)}`);
    } catch (error) {
      setAviso(mensagemErro(error));
    }
  }

  return (
    <div
      className="lb-raiz"
      data-menu={menuAberto || undefined}
      data-tema={tema}
      data-densidade={preferencias.densidade}
      style={{ "--lb-fonte-chat": `${preferencias.fonteChat}px` }}
    >
      <a className="lb-pular" href="#lb-principal">Pular para a conversa</a>

      <Trilho app={app} onAdicionar={() => setModal({ tipo: "servidor" })} />

      <aside className="lb-lateral" aria-label="Canais e conversas">
        <Routes>
          <Route path="s/:servidorId/*" element={<LateralServidor app={app} onModal={setModal} onLigar={ligar} usuarios={usuarios} />} />
          <Route path="*" element={<LateralInicio app={app} />} />
        </Routes>
        <PainelUsuario app={app} onSair={sairDaChamada} onAviso={setAviso} onConfiguracoes={setConfiguracoes} />
      </aside>

      <main className="lb-principal" id="lb-principal">
        <button type="button" className="lb-menu" onClick={() => setMenuAberto((v) => !v)} aria-expanded={menuAberto} aria-label="Menu do Lobby">
          {menuAberto ? "✕" : "☰"}
        </button>

        {conexao === "reconectando" && <p className="lb-faixa" role="status">Reconectando…</p>}
        {aviso && (
          <p className="lb-faixa lb-faixa-erro" role="alert">
            {aviso}
            <button type="button" onClick={() => setAviso("")} aria-label="Fechar aviso">×</button>
          </p>
        )}

        <Routes>
          <Route index element={<Amigos app={app} onLigar={ligarPara} />} />
          <Route path="dm/:id" element={<VistaDireta app={app} nomes={nomes} usuarios={usuarios} onLigar={ligar} onAviso={setAviso} onPerfil={setPerfilAberto} />} />
          <Route path="s/:servidorId" element={<VistaServidor app={app} nomes={nomes} usuarios={usuarios} onLigar={ligar} onAviso={setAviso} onPerfil={setPerfilAberto} alvo={alvo} onAlvo={setAlvo} />} />
          <Route path="s/:servidorId/:canalId" element={<VistaServidor app={app} nomes={nomes} usuarios={usuarios} onLigar={ligar} onAviso={setAviso} onPerfil={setPerfilAberto} alvo={alvo} onAlvo={setAlvo} />} />
          <Route path="elite" element={<Elite app={app} />} />
          <Route path="convite/:codigo" element={<TelaConvite app={app} />} />
          <Route path="*" element={<Navigate to="/lobby" replace />} />
        </Routes>
      </main>

      {modal && <Modal modal={modal} app={app} onFechar={() => setModal(null)} />}

      {perfilAberto && (
        <CartaoPerfil
          usuarioId={perfilAberto}
          app={app}
          onFechar={() => setPerfilAberto(null)}
          onMensagem={mensagemPara}
          onLigar={(id) => {
            setPerfilAberto(null);
            ligarPara(id);
          }}
        />
      )}

      {configuracoes && <Configuracoes app={app} secaoInicial={configuracoes} onFechar={() => setConfiguracoes(null)} />}

      {tocando && (
        <div className="lb-tocando" role="alertdialog" aria-labelledby="lb-tocando-titulo">
          <Avatar usuario={quemLiga ?? { id: tocando.de, nome: "?" }} tamanho={64} />
          <p id="lb-tocando-titulo">
            <strong>{quemLiga?.nome ?? "Alguém"}</strong> está te ligando
          </p>
          <div>
            <button
              type="button"
              className="lb-botao lb-ok"
              onClick={() => {
                navigate(`/lobby/dm/${tocando.sala.slice(1)}`);
                ligar(tocando.sala);
              }}
            >
              Atender
            </button>
            <button type="button" className="lb-botao lb-perigo" onClick={() => setTocando(null)}>Recusar</button>
          </div>
        </div>
      )}

      {chamada && <span className="sr-only" role="status">Você está em uma chamada.</span>}
    </div>
  );
}

// ------------------------------------------------------------------
// Barra de servidores (esquerda)
// ------------------------------------------------------------------
function Trilho({ app, onAdicionar }) {
  const { estado, naoLidasTotais } = app;
  const { pathname } = useLocation();
  const naInicio = !pathname.startsWith("/lobby/s/") && pathname !== "/lobby/elite";
  const noApp = useAppLobby();

  return (
    <nav className="lb-trilho" aria-label="Servidores">
      <Link
        to="/"
        className="lb-trilho-arena"
        title={noApp ? "Abrir o ARENA" : "Voltar ao ARENA"}
        aria-label={noApp ? "Abrir o ARENA" : "Voltar ao ARENA"}
        onClick={(e) => abrirNoArena("/") && e.preventDefault()}
      >
        <img src="/favicon.svg" alt="" width="48" height="48" />
      </Link>
      <NavLink
        to="/lobby"
        end={false}
        className={() => `lb-trilho-item lb-trilho-inicio${naInicio ? " ativo" : ""}`}
        title="Mensagens diretas"
        aria-label={`Mensagens diretas${naoLidasTotais.diretas ? `, ${naoLidasTotais.diretas} não lidas` : ""}`}
        aria-current={naInicio ? "page" : undefined}
      >
        <span aria-hidden="true">💬</span>
        {naoLidasTotais.diretas > 0 && <span className="lb-emblema">{naoLidasTotais.diretas}</span>}
      </NavLink>
      <span className="lb-trilho-separador" aria-hidden="true" />
      <ul>
        {estado.servidores.map((s) => {
          const ativo = pathname.startsWith(`/lobby/s/${s.id}`);
          const mudo = app.estaSilenciado("", s.id);
          return (
            <li key={s.id}>
              <Link
                to={`/lobby/s/${s.id}`}
                className={`lb-trilho-item${ativo ? " ativo" : ""}`}
                style={{ "--lb-cor": s.cor }}
                title={s.nome}
                aria-current={ativo ? "page" : undefined}
              >
                <span aria-hidden="true">{iniciais(s.nome)}</span>
                <span className="sr-only">{`${s.nome}${s.naoLidas && !mudo ? `, ${s.naoLidas} mensagens não lidas` : ""}${mudo ? ", silenciado" : ""}`}</span>
                {s.naoLidas > 0 && !mudo && <span className="lb-bolinha" aria-hidden="true" />}
              </Link>
            </li>
          );
        })}
      </ul>
      <Link
        to="/lobby/elite"
        className={`lb-trilho-item lb-trilho-elite${pathname === "/lobby/elite" ? " ativo" : ""}`}
        title="ARENA Elite"
        aria-label="ARENA Elite"
        aria-current={pathname === "/lobby/elite" ? "page" : undefined}
      >
        <span aria-hidden="true">◆</span>
      </Link>
      <button type="button" className="lb-trilho-item lb-trilho-mais" onClick={onAdicionar} title="Adicionar um servidor" aria-label="Adicionar um servidor">
        +
      </button>
      {!noApp && (
        <Link to="/aplicativo#lobby" className="lb-trilho-item lb-trilho-baixar" title="Baixar o app do Lobby" aria-label="Baixar o app do ARENA Lobby">
          <span aria-hidden="true">⬇</span>
        </Link>
      )}
    </nav>
  );
}

// ------------------------------------------------------------------
// Barra lateral: início (amigos e conversas) ou servidor (canais)
// ------------------------------------------------------------------
function LateralInicio({ app }) {
  const { estado } = app;
  const { pathname } = useLocation();
  const pendentes = estado.amizades.filter((a) => a.status === "pendente" && !a.enviada).length;

  return (
    <div className="lb-lateral-conteudo">
      <header className="lb-lateral-topo">
        <strong>ARENA Lobby</strong>
      </header>
      <nav aria-label="Conversas">
        <Link to="/lobby" className={`lb-canal${pathname === "/lobby" ? " ativo" : ""}`} aria-current={pathname === "/lobby" ? "page" : undefined}>
          <span aria-hidden="true">👥</span> Amigos
          {pendentes > 0 && <span className="lb-contador">{pendentes}</span>}
        </Link>
        <h2 className="lb-secao">Mensagens diretas</h2>
        {estado.diretas.length === 0 && <p className="lb-dica lb-lateral-dica">Abra uma conversa pela lista de amigos.</p>}
        <ul>
          {estado.diretas.map((d) => {
            const ativo = pathname === `/lobby/dm/${d.id}`;
            const naChamada = (estado.voz[d.chave] ?? []).length > 0;
            const mudo = app.estaSilenciado(d.chave);
            return (
              <li key={d.id}>
                <Link
                  to={`/lobby/dm/${d.id}`}
                  className={`lb-direta${ativo ? " ativo" : ""}${d.naoLidas && !mudo ? " nao-lida" : ""}`}
                  data-silenciado={mudo || undefined}
                  aria-current={ativo ? "page" : undefined}
                >
                  <Avatar usuario={d.usuario} tamanho={32} presenca={estado.presencas[d.usuario.id] ?? "offline"} />
                  <span className="lb-direta-nome">
                    {d.usuario.nome}
                    {d.ultimaMensagem && <small>{textoSimples(d.ultimaMensagem.texto) || "📎 Imagem ou enquete"}</small>}
                  </span>
                  {naChamada && <span title="Em chamada" aria-label="em chamada">🔊</span>}
                  {mudo && <span title="Silenciada" aria-label="silenciada">🔕</span>}
                  {d.naoLidas > 0 && !mudo && <span className="lb-contador">{d.naoLidas}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

function LateralServidor({ app, onModal, onLigar, usuarios }) {
  const { servidorId } = useParams();
  const { pathname } = useLocation();
  const id = Number(servidorId);
  const { servidores, carregarServidor, estado, chamada } = app;
  const dados = servidores[id];
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    if (id) carregarServidor(id);
  }, [id, carregarServidor]);

  if (!dados) return <div className="lb-lateral-conteudo"><p className="lb-dica lb-lateral-dica">Carregando…</p></div>;

  const s = dados.servidor;
  const moderacao = s.papel === "dono" || s.papel === "moderador";
  const texto = s.canais.filter((c) => c.tipo === "texto");
  const voz = s.canais.filter((c) => c.tipo === "voz");
  const servidorMudo = (estado.silenciados ?? []).includes(`s${id}`);

  async function silenciarServidor() {
    setMenu(false);
    try {
      await lobby.silenciar(`s${id}`, !servidorMudo);
    } catch {
      // o ícone continua como estava
    }
  }

  return (
    <div className="lb-lateral-conteudo">
      <header className="lb-lateral-topo">
        <button type="button" className="lb-servidor-nome" onClick={() => setMenu((v) => !v)} aria-expanded={menu} aria-haspopup="menu">
          <strong>{s.nome}</strong>
          {servidorMudo && <span title="Servidor silenciado" aria-label="silenciado">🔕</span>}
          {s.nivel > 0 && (
            <span className="lb-nivel" title={`Nível ${s.nivel} · ${s.impulsos} impulso(s)`}>
              🚀 {s.nivel}
            </span>
          )}
          <span aria-hidden="true">{menu ? "✕" : "⌄"}</span>
        </button>
        {menu && (
          <div className="lb-menu-servidor" role="menu">
            <button type="button" role="menuitem" className="lb-menu-impulso" onClick={() => { setMenu(false); onModal({ tipo: "impulso", servidor: s }); }}>🚀 Impulsionar servidor</button>
            <button type="button" role="menuitem" onClick={() => { setMenu(false); onModal({ tipo: "convite", servidor: s }); }}>Convidar pessoas</button>
            <button type="button" role="menuitem" onClick={() => { setMenu(false); onModal({ tipo: "emojis", servidor: s }); }}>Emojis do servidor</button>
            {moderacao && <button type="button" role="menuitem" onClick={() => { setMenu(false); onModal({ tipo: "canal", servidor: s }); }}>Criar canal</button>}
            {moderacao && <button type="button" role="menuitem" onClick={() => { setMenu(false); onModal({ tipo: "config", servidor: s }); }}>Configurações do servidor</button>}
            {moderacao && <button type="button" role="menuitem" onClick={() => { setMenu(false); onModal({ tipo: "banidos", servidor: s }); }}>Banimentos</button>}
            <button type="button" role="menuitem" onClick={silenciarServidor}>{servidorMudo ? "🔔 Ativar notificações" : "🔕 Silenciar servidor"}</button>
            {s.papel === "dono" ? (
              <button type="button" role="menuitem" className="lb-perigo" onClick={() => { setMenu(false); onModal({ tipo: "excluir", servidor: s }); }}>Excluir servidor</button>
            ) : (
              <button type="button" role="menuitem" className="lb-perigo" onClick={() => { setMenu(false); onModal({ tipo: "sair", servidor: s }); }}>Sair do servidor</button>
            )}
          </div>
        )}
      </header>

      <nav aria-label={`Canais de ${s.nome}`}>
        <h2 className="lb-secao">Canais de texto</h2>
        <ul>
          {texto.map((c) => {
            const ativo = pathname === `/lobby/s/${id}/${c.id}` || (pathname === `/lobby/s/${id}` && c === texto[0]);
            const mudo = app.estaSilenciado(c.chave, id);
            return (
              <li key={c.id}>
                <Link
                  to={`/lobby/s/${id}/${c.id}`}
                  className={`lb-canal${ativo ? " ativo" : ""}${c.naoLidas && !mudo ? " nao-lida" : ""}`}
                  data-silenciado={mudo || undefined}
                  aria-current={ativo ? "page" : undefined}
                >
                  <span aria-hidden="true">#</span> {c.nome}
                  {mudo && <span className="sr-only">, silenciado</span>}
                  {c.naoLidas > 0 && !mudo && <span className="lb-contador">{c.naoLidas}</span>}
                </Link>
              </li>
            );
          })}
        </ul>

        <h2 className="lb-secao">Canais de voz</h2>
        <ul>
          {voz.map((c) => {
            const dentro = estado.voz[c.chave] ?? [];
            const ativo = pathname === `/lobby/s/${id}/${c.id}`;
            const conectado = chamada?.sala === c.chave;
            return (
              <li key={c.id}>
                <Link
                  to={`/lobby/s/${id}/${c.id}`}
                  className={`lb-canal${ativo ? " ativo" : ""}${conectado ? " conectado" : ""}`}
                  onClick={() => !conectado && onLigar(c.chave)}
                  aria-current={ativo ? "page" : undefined}
                  aria-label={`${c.nome}, canal de voz, ${dentro.length} pessoa(s)${conectado ? ", você está conectado" : ""}`}
                >
                  <span aria-hidden="true">🔊</span> {c.nome}
                </Link>
                {dentro.length > 0 && (
                  <ul className="lb-na-voz">
                    {dentro.map((p) => (
                      <li key={p.usuarioId}>
                        <Avatar usuario={usuarios[p.usuarioId] ?? { id: p.usuarioId, nome: "?" }} tamanho={22} falando={chamada?.sala === c.chave && chamada.falando.has(p.usuarioId)} />
                        <span>{usuarios[p.usuarioId]?.nome ?? `#${p.usuarioId}`}</span>
                        {p.tela && <span className="lb-ao-vivo">AO VIVO</span>}
                        {p.mudo && <span aria-label="microfone desligado">🔇</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

function PainelUsuario({ app, onSair, onAviso, onConfiguracoes }) {
  const { estado, setEstado, chamada, servidores } = app;
  const [menu, setMenu] = useState(false);
  const eu = estado.eu;

  async function mudarStatus(status) {
    setMenu(false);
    try {
      await lobby.status(status);
      setEstado((e) => ({ ...e, status }));
    } catch (error) {
      onAviso(mensagemErro(error));
    }
  }

  const nomeSala = useMemo(() => {
    if (!chamada) return "";
    if (chamada.sala.startsWith("d")) {
      const d = estado.diretas.find((x) => x.chave === chamada.sala);
      return d ? `Chamada com ${d.usuario.nome}` : "Chamada";
    }
    for (const s of Object.values(servidores)) {
      const c = s.servidor.canais.find((x) => x.chave === chamada.sala);
      if (c) return `${c.nome} / ${s.servidor.nome}`;
    }
    return "Canal de voz";
  }, [chamada, estado.diretas, servidores]);

  return (
    <div className="lb-usuario">
      {chamada && (
        <div className="lb-voz-conectada">
          <div>
            <strong>Voz conectada</strong>
            <small>{nomeSala}</small>
          </div>
          <ControlesChamada chamada={chamada} onSair={onSair} onAviso={onAviso} />
        </div>
      )}
      <div className="lb-usuario-linha">
        <button type="button" className="lb-usuario-botao" onClick={() => setMenu((v) => !v)} aria-expanded={menu} aria-haspopup="menu">
          <span className="sr-only">Mudar status. </span>
          <Avatar
            usuario={eu}
            tamanho={34}
            presenca={estado.status === "invisivel" ? "offline" : estado.status}
            decoracao={app.ehElite ? app.meuPerfil?.decoracao : undefined}
          />
          <span className="lb-usuario-nome">
            <strong>
              {eu.nome} {app.ehElite && <SeloElite />}
            </strong>
            <small>
              {app.meuPerfil?.statusTexto
                ? `${app.meuPerfil.statusEmoji ?? ""} ${app.meuPerfil.statusTexto}`
                : `${NOME_STATUS[estado.status]} · #${eu.id}`}
            </small>
          </span>
        </button>
        <button type="button" className="lb-icone" title="Configurações de usuário" aria-label="Configurações de usuário" onClick={() => onConfiguracoes("conta")}>
          ⚙️
        </button>
      </div>
      {menu && (
        <div className="lb-menu-status" role="menu">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(false);
              onConfiguracoes("perfis");
            }}
          >
            ✏️ Editar perfil e status
          </button>
          {["online", "ausente", "ocupado", "invisivel"].map((s) => (
            <button key={s} type="button" role="menuitemradio" aria-checked={estado.status === s} onClick={() => mudarStatus(s)}>
              <span className="lb-presenca" data-status={s === "invisivel" ? "offline" : s} aria-hidden="true" /> {NOME_STATUS[s]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------
// Vistas principais
// ------------------------------------------------------------------
function VistaDireta({ app, nomes, usuarios, onLigar, onAviso, onPerfil }) {
  const { id } = useParams();
  const { estado, chamada, sairDaChamada } = app;
  const chave = `d${id}`;
  const direta = estado.diretas.find((d) => d.chave === chave);
  const participantes = estado.voz[chave] ?? [];
  const naChamada = chamada?.sala === chave;

  if (!direta) return <p className="lb-vazio">Conversa não encontrada.</p>;

  return (
    <div className="lb-vista">
      {(naChamada || participantes.length > 0) && (
        <div className="lb-chamada-topo">
          <PainelChamada chamada={naChamada ? chamada : null} participantes={participantes} usuarios={usuarios} eu={estado.eu} compacto />
          {naChamada ? (
            <ControlesChamada chamada={chamada} onSair={sairDaChamada} onAviso={onAviso} />
          ) : (
            <button type="button" className="lb-botao lb-ok" onClick={() => onLigar(chave)}>Entrar na chamada</button>
          )}
        </div>
      )}
      <Conversa
        key={chave}
        chave={chave}
        titulo={direta.usuario.nome}
        icone={<Avatar usuario={direta.usuario} tamanho={28} presenca={estado.presencas[direta.usuario.id] ?? "offline"} />}
        topico={NOME_STATUS[estado.presencas[direta.usuario.id] ?? "offline"]}
        app={app}
        nomes={nomes}
        onPerfil={onPerfil}
        podeFixar
        bloqueioDireta={app.bloqueados.has(direta.usuario.id) ? direta.usuario : null}
        acoesCabecalho={
          !naChamada && (
            <button type="button" className="lb-icone" onClick={() => onLigar(chave)} title="Iniciar chamada de voz" aria-label={`Ligar para ${direta.usuario.nome}`}>
              📞
            </button>
          )
        }
      />
    </div>
  );
}

function VistaServidor({ app, nomes, usuarios, onLigar, onAviso, onPerfil, alvo, onAlvo }) {
  const { servidorId, canalId } = useParams();
  const navigate = useNavigate();
  const id = Number(servidorId);
  const { servidores, estado, chamada, sairDaChamada } = app;
  const dados = servidores[id];
  const [membrosVisiveis, setMembrosVisiveis] = useState(() => window.innerWidth > 1100);

  // Saiu, foi expulso ou o servidor foi excluído.
  if (!estado.servidores.some((x) => x.id === id)) return <Navigate to="/lobby" replace />;
  if (!dados) return <p className="lb-vazio" role="status">Carregando servidor…</p>;

  const s = dados.servidor;
  const canal = canalId ? s.canais.find((c) => c.id === Number(canalId)) : s.canais.find((c) => c.tipo === "texto");
  if (!canal) return <Navigate to={`/lobby/s/${id}`} replace />;
  const moderacao = s.papel === "dono" || s.papel === "moderador";

  const botaoMembros = (
    <button type="button" className="lb-icone" onClick={() => setMembrosVisiveis((v) => !v)} aria-pressed={membrosVisiveis} title="Lista de membros" aria-label="Mostrar membros">
      👥
    </button>
  );

  return (
    <div className="lb-vista lb-vista-servidor">
      {canal.tipo === "voz" ? (
        <section className="lb-conversa" aria-label={`Canal de voz ${canal.nome}`}>
          <header className="lb-topo">
            <span className="lb-topo-icone" aria-hidden="true">🔊</span>
            <h1>{canal.nome}</h1>
            {canal.topico && <p className="lb-topo-topico">{canal.topico}</p>}
            <div className="lb-topo-acoes">{botaoMembros}</div>
          </header>
          <div className="lb-sala-voz">
            {(estado.voz[canal.chave] ?? []).length > 0 ? (
              <PainelChamada
                chamada={chamada?.sala === canal.chave ? chamada : null}
                participantes={estado.voz[canal.chave]}
                usuarios={usuarios}
                eu={estado.eu}
              />
            ) : (
              <div className="lb-vazio-grande">
                <span className="lb-inicio-icone" aria-hidden="true">🔊</span>
                <p>Ninguém por aqui ainda.</p>
              </div>
            )}
            <div className="lb-sala-acoes">
              {chamada?.sala === canal.chave ? (
                <ControlesChamada chamada={chamada} onSair={sairDaChamada} onAviso={onAviso} />
              ) : (
                <button type="button" className="lb-botao lb-ok" onClick={() => onLigar(canal.chave)}>Entrar no canal de voz</button>
              )}
              <p className="lb-dica">Voz, câmera e transmissão de tela em até 1920×1080 a 60 fps, direto entre os participantes (até 10 por sala).</p>
            </div>
          </div>
        </section>
      ) : (
        <Conversa
          key={canal.chave}
          chave={canal.chave}
          titulo={canal.nome}
          icone="#"
          topico={canal.topico}
          app={app}
          nomes={nomes}
          podeModerar={moderacao}
          podeFixar={moderacao}
          servidorId={id}
          onPerfil={onPerfil}
          alvoMensagem={alvo}
          onAlvoAlcancado={() => onAlvo(null)}
          onIrPara={(chave, mensagemId) => {
            onAlvo({ chave, id: mensagemId });
            navigate(`/lobby/s/${id}/${chave.slice(1)}`);
          }}
          acoesCabecalho={botaoMembros}
        />
      )}
      {membrosVisiveis && <ListaMembros dados={dados} onPerfil={onPerfil} />}
    </div>
  );
}

function ListaMembros({ dados, onPerfil }) {
  const s = dados.servidor;
  const presenca = (id) => dados.presencas[id] ?? "offline";
  const online = s.membros.filter((m) => presenca(m.id) !== "offline");
  const offline = s.membros.filter((m) => presenca(m.id) === "offline");

  const grupo = (titulo, lista) =>
    lista.length > 0 && (
      <>
        <h2 className="lb-secao">{titulo} — {lista.length}</h2>
        <ul>
          {lista.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className="lb-membro"
                data-offline={presenca(m.id) === "offline" || undefined}
                onClick={() => onPerfil?.(m.id)}
              >
                <Avatar usuario={m} tamanho={32} presenca={presenca(m.id)} />
                <span className="lb-membro-nome">
                  <NomeEstilizado nome={m.nome} estilo={m.estiloNome} />
                </span>
                {m.elite && <SeloElite />}
                {m.impulsiona && <span title="Impulsiona o servidor" aria-label="impulsiona o servidor">🚀</span>}
                {m.papel === "dono" && <span title="Dono do servidor" aria-label="dono">👑</span>}
                {m.papel === "moderador" && <span title="Moderador" aria-label="moderador">🛡️</span>}
              </button>
            </li>
          ))}
        </ul>
      </>
    );

  return (
    <aside className="lb-membros" aria-label="Membros do servidor">
      {grupo("Disponível", online)}
      {grupo("Offline", offline)}
    </aside>
  );
}

function TelaConvite({ app }) {
  const { codigo } = useParams();
  const navigate = useNavigate();
  const [convite, setConvite] = useState(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    const controle = new AbortController();
    lobby
      .verConvite(codigo, controle.signal)
      .then(setConvite)
      .catch((error) => !controle.signal.aborted && setErro(mensagemErro(error)));
    return () => controle.abort();
  }, [codigo]);

  async function entrar() {
    try {
      const resposta = await lobby.entrarConvite(codigo);
      await app.recarregar();
      navigate(`/lobby/s/${resposta.id}`);
    } catch (error) {
      setErro(mensagemErro(error));
    }
  }

  return (
    <div className="lb-centro lb-convite">
      {erro && <p role="alert">{erro}</p>}
      {!convite && !erro && <p role="status">Abrindo convite…</p>}
      {convite && (
        <div className="lb-cartao">
          <span className="lb-trilho-item grande" style={{ "--lb-cor": convite.cor }} aria-hidden="true">{iniciais(convite.nome)}</span>
          <p>Você foi convidado para</p>
          <h1>{convite.nome}</h1>
          <p className="lb-dica">{convite.membros} membro(s)</p>
          {convite.jaMembro ? (
            <Link className="lb-botao" to={`/lobby/s/${convite.id}`}>Abrir servidor</Link>
          ) : (
            <button type="button" className="lb-botao" onClick={entrar}>Aceitar convite</button>
          )}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------
// Janelas (criar/entrar em servidor, convite, canal, configurações)
// ------------------------------------------------------------------
function ListaBanidos({ servidor, primeiroRef }) {
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    const controle = new AbortController();
    lobby
      .banidos(servidor.id, controle.signal)
      .then(setLista)
      .catch((error) => !controle.signal.aborted && setErro(mensagemErro(error)));
    return () => controle.abort();
  }, [servidor.id]);

  async function desbanir(usuarioId) {
    try {
      await lobby.desbanir(servidor.id, usuarioId);
      setLista((l) => l.filter((b) => b.usuario.id !== usuarioId));
    } catch (error) {
      setErro(mensagemErro(error));
    }
  }

  return (
    <div className="lb-banidos" ref={primeiroRef} tabIndex={-1}>
      {erro && <p className="lb-aviso-inline" role="alert">{erro}</p>}
      {!lista && !erro && <p className="lb-dica" role="status">Carregando…</p>}
      {lista?.length === 0 && <p className="lb-dica">Ninguém banido. Para banir, abra o perfil de um membro.</p>}
      <ul className="lb-lista-amigos">
        {lista?.map((b) => (
          <li key={b.usuario.id}>
            <Avatar usuario={b.usuario} tamanho={36} />
            <div className="lb-amigo-info">
              <strong>{b.usuario.nome}</strong>
              <small>
                {b.motivo ? `Motivo: ${b.motivo}` : "Sem motivo informado"}
                {b.por ? ` · por ${b.por}` : ""} · {dataHora(b.em)}
              </small>
            </div>
            <button type="button" className="lb-botao lb-botao-secundario" onClick={() => desbanir(b.usuario.id)}>
              Tirar banimento
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Modal({ modal, app, onFechar }) {
  const navigate = useNavigate();
  const [nome, setNome] = useState(modal.servidor?.nome ?? "");
  const [cor, setCor] = useState(modal.servidor?.cor ?? "#7c5cff");
  const [tipoCanal, setTipoCanal] = useState("texto");
  const [codigo, setCodigo] = useState("");
  const [convite, setConvite] = useState(modal.servidor?.convite ?? "");
  const [erro, setErro] = useState("");
  const [copiado, setCopiado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const primeiroRef = useRef(null);

  useEffect(() => {
    const anterior = document.activeElement;
    primeiroRef.current?.focus();
    const tecla = (e) => e.key === "Escape" && onFechar();
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("keydown", tecla);
      if (anterior instanceof HTMLElement) anterior.focus();
    };
  }, [onFechar]);

  async function executar(fn) {
    setErro("");
    setOcupado(true);
    try {
      await fn();
    } catch (error) {
      setErro(mensagemErro(error));
    } finally {
      setOcupado(false);
    }
  }

  const link = convite ? `${window.location.origin}/lobby/convite/${convite}` : "";
  const s = modal.servidor;

  let titulo = "";
  let corpo = null;

  if (modal.tipo === "servidor") {
    titulo = "Adicionar um servidor";
    corpo = (
      <>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            executar(async () => {
              const r = await lobby.criarServidor(nome.trim(), cor);
              await app.recarregar();
              onFechar();
              navigate(`/lobby/s/${r.id}`);
            });
          }}
        >
          <h3>Criar o meu servidor</h3>
          <p className="lb-dica">Vem com #geral, #jogadas, uma sala de voz e uma de transmissões.</p>
          <label htmlFor="lb-nome-servidor">Nome do servidor</label>
          <input id="lb-nome-servidor" ref={primeiroRef} value={nome} onChange={(e) => setNome(e.target.value)} minLength={2} maxLength={50} required placeholder="Ex.: Time Fênix" />
          <label htmlFor="lb-cor-servidor">Cor</label>
          <input id="lb-cor-servidor" type="color" value={cor} onChange={(e) => setCor(e.target.value)} />
          <button type="submit" className="lb-botao" disabled={ocupado}>Criar servidor</button>
        </form>
        <hr />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const limpo = codigo.trim().split("/").pop();
            if (!limpo) return;
            onFechar();
            navigate(`/lobby/convite/${encodeURIComponent(limpo)}`);
          }}
        >
          <h3>Entrar com um convite</h3>
          <label htmlFor="lb-codigo">Link ou código do convite</label>
          <input id="lb-codigo" value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="https://…/lobby/convite/abc123" />
          <button type="submit" className="lb-botao lb-botao-secundario">Entrar</button>
        </form>
      </>
    );
  } else if (modal.tipo === "convite") {
    titulo = `Convidar para ${s.nome}`;
    corpo = (
      <>
        <label htmlFor="lb-link-convite">Envie este link para os amigos</label>
        <div className="lb-copiar">
          <input id="lb-link-convite" ref={primeiroRef} readOnly value={link} onFocus={(e) => e.target.select()} />
          <button
            type="button"
            className="lb-botao"
            onClick={() =>
              navigator.clipboard
                ?.writeText(link)
                .then(() => setCopiado(true))
                .catch(() => setErro("Copie o link manualmente."))
            }
          >
            {copiado ? "Copiado!" : "Copiar"}
          </button>
        </div>
        {(s.papel === "dono" || s.papel === "moderador") && (
          <button
            type="button"
            className="lb-link"
            onClick={() =>
              executar(async () => {
                const r = await lobby.novoConvite(s.id);
                setConvite(r.convite);
                setCopiado(false);
                app.carregarServidor(s.id);
              })
            }
          >
            Gerar um link novo (o antigo deixa de valer)
          </button>
        )}
      </>
    );
  } else if (modal.tipo === "canal") {
    titulo = "Criar canal";
    corpo = (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          executar(async () => {
            const r = await lobby.criarCanal(s.id, nome.trim(), tipoCanal);
            await app.carregarServidor(s.id);
            onFechar();
            navigate(`/lobby/s/${s.id}/${r.id}`);
          });
        }}
      >
        <fieldset className="lb-tipo-canal">
          <legend>Tipo de canal</legend>
          <label><input type="radio" name="tipo" checked={tipoCanal === "texto"} onChange={() => setTipoCanal("texto")} /> # Texto</label>
          <label><input type="radio" name="tipo" checked={tipoCanal === "voz"} onChange={() => setTipoCanal("voz")} /> 🔊 Voz e transmissão</label>
        </fieldset>
        <label htmlFor="lb-nome-canal">Nome do canal</label>
        <input id="lb-nome-canal" ref={primeiroRef} value={nome === s.nome ? "" : nome} onChange={(e) => setNome(e.target.value)} maxLength={40} required placeholder={tipoCanal === "texto" ? "novo-canal" : "Sala 2"} />
        <button type="submit" className="lb-botao" disabled={ocupado}>Criar canal</button>
      </form>
    );
  } else if (modal.tipo === "config") {
    titulo = "Configurações do servidor";
    corpo = (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          executar(async () => {
            await lobby.editarServidor(s.id, nome.trim(), cor);
            await Promise.all([app.carregarServidor(s.id), app.recarregar()]);
            onFechar();
          });
        }}
      >
        <label htmlFor="lb-config-nome">Nome</label>
        <input id="lb-config-nome" ref={primeiroRef} value={nome} onChange={(e) => setNome(e.target.value)} minLength={2} maxLength={50} required />
        <label htmlFor="lb-config-cor">Cor</label>
        <input id="lb-config-cor" type="color" value={cor} onChange={(e) => setCor(e.target.value)} />
        <p className="lb-dica">Canais podem ser excluídos aqui:</p>
        <ul className="lb-lista-canais">
          {s.canais.map((c) => (
            <li key={c.id}>
              {c.tipo === "voz" ? "🔊" : "#"} {c.nome}
              <button type="button" className="lb-link lb-perigo" onClick={() => executar(async () => { await lobby.excluirCanal(c.id); await app.carregarServidor(s.id); })}>
                Excluir<span className="sr-only"> {c.nome}</span>
              </button>
            </li>
          ))}
        </ul>
        <button type="submit" className="lb-botao" disabled={ocupado}>Salvar</button>
      </form>
    );
  } else if (modal.tipo === "emojis") {
    const atual = app.servidores[s.id]?.servidor ?? s;
    const moderacao = atual.papel === "dono" || atual.papel === "moderador";
    titulo = `Emojis de ${atual.nome}`;
    corpo = (
      <>
        <p className="lb-dica">
          {atual.emojis.length} de {atual.vagasEmoji} vagas usadas (nível {atual.nivel}). Use <code>:nome:</code> no seletor de emojis.
          Impulsione o servidor para ganhar mais vagas.
        </p>
        {moderacao && (
          <form
            className="lb-form-emoji"
            onSubmit={(e) => {
              e.preventDefault();
              const arquivo = e.currentTarget.elements.imagem.files[0];
              const nomeEmoji = e.currentTarget.elements.nomeEmoji.value.trim().toLowerCase();
              if (!arquivo) return setErro("Escolha uma imagem.");
              if (arquivo.size > 256 * 1024) return setErro("O emoji pode ter até 256 KB.");
              const formulario = e.currentTarget;
              executar(async () => {
                await lobby.enviarEmoji(atual.id, nomeEmoji, arquivo);
                formulario.reset();
                await app.carregarServidor(atual.id);
              });
            }}
          >
            <label htmlFor="lb-emoji-nome">Nome (letras minúsculas, números e _)</label>
            <input id="lb-emoji-nome" name="nomeEmoji" ref={primeiroRef} pattern="[a-z0-9_]{2,32}" minLength={2} maxLength={32} required placeholder="gg_time" />
            <label htmlFor="lb-emoji-imagem">Imagem PNG, GIF ou WEBP (até 256 KB)</label>
            <input id="lb-emoji-imagem" name="imagem" type="file" accept="image/png,image/gif,image/webp" required />
            <button type="submit" className="lb-botao" disabled={ocupado || atual.emojis.length >= atual.vagasEmoji}>
              Adicionar emoji
            </button>
          </form>
        )}
        {atual.emojis.length === 0 ? (
          <p className="lb-dica">Este servidor ainda não tem emojis próprios.</p>
        ) : (
          <ul className="lb-lista-emojis">
            {atual.emojis.map((e) => (
              <li key={e.id}>
                <img src={imagemEmoji(e.id)} alt="" width="32" height="32" />
                <code>:{e.nome}:</code>
                {moderacao && (
                  <button
                    type="button"
                    className="lb-link lb-perigo"
                    onClick={() =>
                      executar(async () => {
                        await lobby.excluirEmoji(e.id);
                        await app.carregarServidor(atual.id);
                      })
                    }
                  >
                    Excluir<span className="sr-only"> :{e.nome}:</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </>
    );
  } else if (modal.tipo === "impulso") {
    const atual = app.servidores[s.id]?.servidor ?? s;
    const info = app.eliteInfo;
    const proximo = atual.nivel >= 3 ? null : [2, 7, 14][atual.nivel];
    titulo = `Impulsionar ${atual.nome}`;
    corpo = (
      <>
        <div className="lb-impulso-nivel">
          <span className="lb-impulso-foguete" aria-hidden="true">
            🚀
          </span>
          <div>
            <strong>Nível {atual.nivel}</strong>
            <p className="lb-dica">
              {atual.impulsos} impulso(s){proximo ? ` · faltam ${proximo - atual.impulsos} para o nível ${atual.nivel + 1}` : " · nível máximo"}
            </p>
            <div className="lb-barra" role="progressbar" aria-label="Impulsos até o nível máximo" aria-valuemin={0} aria-valuemax={14} aria-valuenow={Math.min(14, atual.impulsos)}>
              <span style={{ width: `${Math.min(100, (atual.impulsos / 14) * 100)}%` }} />
            </div>
          </div>
        </div>
        <ul className="lb-niveis">
          <li data-ativo={atual.nivel >= 1 || undefined}>Nível 1 (2 impulsos): 25 vagas de emoji</li>
          <li data-ativo={atual.nivel >= 2 || undefined}>Nível 2 (7 impulsos): 50 vagas de emoji</li>
          <li data-ativo={atual.nivel >= 3 || undefined}>Nível 3 (14 impulsos): 100 vagas de emoji</li>
        </ul>
        {info?.elite ? (
          <>
            <p className="lb-dica">
              Você usou {info.impulsos.usados} de {info.impulsos.total} impulsos
              {atual.meusImpulsos > 0 ? ` (${atual.meusImpulsos} aqui)` : ""}.
            </p>
            <div className="lb-entrar-acoes">
              <button
                type="button"
                ref={primeiroRef}
                className="lb-botao lb-botao-elite"
                disabled={ocupado || info.impulsos.usados >= info.impulsos.total}
                onClick={() =>
                  executar(async () => {
                    await lobby.impulsionar(atual.id);
                    await Promise.all([app.carregarServidor(atual.id), app.recarregarElite()]);
                  })
                }
              >
                Usar um impulso aqui
              </button>
              {atual.meusImpulsos > 0 && (
                <button
                  type="button"
                  className="lb-botao lb-botao-secundario"
                  disabled={ocupado}
                  onClick={() =>
                    executar(async () => {
                      await lobby.removerImpulso(atual.id);
                      await Promise.all([app.carregarServidor(atual.id), app.recarregarElite()]);
                    })
                  }
                >
                  Retirar um impulso
                </button>
              )}
            </div>
          </>
        ) : (
          <p className="lb-dica">
            Cada assinante do <SeloElite /> ARENA Elite tem 2 impulsos para usar nos servidores que quiser.{" "}
            <button
              type="button"
              ref={primeiroRef}
              className="lb-link"
              onClick={() => {
                onFechar();
                navigate("/lobby/elite");
              }}
            >
              Conhecer o Elite
            </button>
          </p>
        )}
      </>
    );
  } else if (modal.tipo === "banidos") {
    titulo = `Banimentos de ${s.nome}`;
    corpo = <ListaBanidos servidor={s} primeiroRef={primeiroRef} />;
  } else if (modal.tipo === "sair" || modal.tipo === "excluir") {
    const excluir = modal.tipo === "excluir";
    titulo = excluir ? `Excluir ${s.nome}?` : `Sair de ${s.nome}?`;
    corpo = (
      <>
        <p>{excluir ? "Todos os canais e mensagens serão apagados. Não dá para desfazer." : "Você pode voltar depois com um convite."}</p>
        <div className="lb-entrar-acoes">
          <button
            type="button"
            ref={primeiroRef}
            className="lb-botao lb-perigo"
            disabled={ocupado}
            onClick={() =>
              executar(async () => {
                await (excluir ? lobby.excluirServidor(s.id) : lobby.sairServidor(s.id));
                await app.recarregar();
                onFechar();
                navigate("/lobby");
              })
            }
          >
            {excluir ? "Excluir servidor" : "Sair do servidor"}
          </button>
          <button type="button" className="lb-botao lb-botao-secundario" onClick={onFechar}>Cancelar</button>
        </div>
      </>
    );
  }

  return (
    <div className="lb-modal-fundo" onPointerDown={(e) => e.target === e.currentTarget && onFechar()}>
      <div className="lb-modal" role="dialog" aria-modal="true" aria-labelledby="lb-modal-titulo">
        <header>
          <h2 id="lb-modal-titulo">{titulo}</h2>
          <button type="button" className="lb-icone" onClick={onFechar} aria-label="Fechar">✕</button>
        </header>
        {corpo}
        {erro && <p className="lb-aviso-inline" role="alert">{erro}</p>}
      </div>
    </div>
  );
}
