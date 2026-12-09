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
import Icone from "./Icones";
import { Dicas, MenuContexto, TrocaRapida } from "./Interface";
import { abrirMenu, copiarTexto } from "./menuContexto";
import { CartaoPerfil, NomeEstilizado, SeloElite } from "./Perfil";
import { salvarPreferenciasLobby, usePreferenciasLobby } from "./preferenciasLobby";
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
  const [trocaRapida, setTrocaRapida] = useState(false);

  // Ctrl+K (ou ⌘K) abre a troca rápida, como no Discord.
  useEffect(() => {
    const tecla = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setTrocaRapida((v) => !v);
      }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);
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

      <Trilho app={app} onAdicionar={() => setModal({ tipo: "servidor" })} onModal={setModal} />

      <aside className="lb-lateral" aria-label="Canais e conversas">
        <Routes>
          <Route path="s/:servidorId/*" element={<LateralServidor app={app} onModal={setModal} onLigar={ligar} usuarios={usuarios} />} />
          <Route path="*" element={<LateralInicio app={app} onTrocaRapida={() => setTrocaRapida(true)} />} />
        </Routes>
        <PainelUsuario app={app} onSair={sairDaChamada} onAviso={setAviso} onConfiguracoes={setConfiguracoes} />
      </aside>

      <main className="lb-principal" id="lb-principal">
        <button type="button" className="lb-menu" onClick={() => setMenuAberto((v) => !v)} aria-expanded={menuAberto} aria-label="Menu do Lobby">
          <Icone nome={menuAberto ? "fechar" : "menu"} tamanho={22} />
        </button>

        {conexao === "reconectando" && <p className="lb-faixa" role="status">Reconectando…</p>}
        {aviso && (
          <p className="lb-faixa lb-faixa-erro" role="alert">
            {aviso}
            <button type="button" onClick={() => setAviso("")} aria-label="Fechar aviso">
              <Icone nome="fechar" tamanho={16} />
            </button>
          </p>
        )}

        <Routes>
          <Route index element={<Amigos app={app} onLigar={ligarPara} />} />
          <Route path="dm/:id" element={<VistaDireta app={app} nomes={nomes} usuarios={usuarios} onLigar={ligar} onAviso={setAviso} onPerfil={setPerfilAberto} />} />
          <Route path="s/:servidorId" element={<VistaServidor app={app} nomes={nomes} usuarios={usuarios} onLigar={ligar} onAviso={setAviso} onPerfil={setPerfilAberto} onMensagem={mensagemPara} alvo={alvo} onAlvo={setAlvo} />} />
          <Route path="s/:servidorId/:canalId" element={<VistaServidor app={app} nomes={nomes} usuarios={usuarios} onLigar={ligar} onAviso={setAviso} onPerfil={setPerfilAberto} onMensagem={mensagemPara} alvo={alvo} onAlvo={setAlvo} />} />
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

      {trocaRapida && <TrocaRapida app={app} onFechar={() => setTrocaRapida(false)} />}
      <MenuContexto />
      <Dicas />

      {chamada && <span className="sr-only" role="status">Você está em uma chamada.</span>}
    </div>
  );
}

// ------------------------------------------------------------------
// Barra de servidores (esquerda)
// ------------------------------------------------------------------
function Trilho({ app, onAdicionar, onModal }) {
  const { estado, naoLidasTotais } = app;
  const { pathname } = useLocation();
  const naInicio = !pathname.startsWith("/lobby/s/") && pathname !== "/lobby/elite";
  const noApp = useAppLobby();

  return (
    <nav className="lb-trilho" aria-label="Servidores">
      <Link
        to="/"
        className="lb-trilho-arena"
        data-dica={noApp ? "Abrir o ARENA" : "Voltar ao ARENA"}
        data-dica-lado="direita"
        aria-label={noApp ? "Abrir o ARENA" : "Voltar ao ARENA"}
        onClick={(e) => abrirNoArena("/") && e.preventDefault()}
      >
        <img src="/favicon.svg" alt="" width="48" height="48" />
      </Link>
      <NavLink
        to="/lobby"
        end={false}
        className={() => `lb-trilho-item lb-trilho-inicio${naInicio ? " ativo" : ""}`}
        data-dica="Mensagens diretas"
        data-dica-lado="direita"
        aria-label={`Mensagens diretas${naoLidasTotais.diretas ? `, ${naoLidasTotais.diretas} não lidas` : ""}`}
        aria-current={naInicio ? "page" : undefined}
      >
        <Icone nome="inicio" tamanho={26} />
        {naoLidasTotais.diretas > 0 && <span className="lb-emblema">{naoLidasTotais.diretas}</span>}
      </NavLink>
      <span className="lb-trilho-separador" aria-hidden="true" />
      <ul>
        {estado.servidores.map((s) => {
          const ativo = pathname.startsWith(`/lobby/s/${s.id}`);
          const mudo = app.estaSilenciado("", s.id);
          return (
            <li key={s.id} data-nao-lida={(s.naoLidas > 0 && !mudo) || undefined}>
              <Link
                to={`/lobby/s/${s.id}`}
                className={`lb-trilho-item${ativo ? " ativo" : ""}`}
                style={{ "--lb-cor": s.cor }}
                data-dica={s.nome}
                data-dica-lado="direita"
                aria-current={ativo ? "page" : undefined}
                onContextMenu={(e) =>
                  abrirMenu(e, [
                    { rotulo: "Convidar pessoas", icone: "adicionarPessoa", acao: () => onModal({ tipo: "convite", servidor: app.servidores[s.id]?.servidor ?? s }) },
                    { rotulo: mudo ? "Ativar notificações" : "Silenciar servidor", icone: mudo ? "sino" : "sinoMudo", acao: () => lobby.silenciar(`s${s.id}`, !mudo).catch(() => null) },
                    { separador: true },
                    { rotulo: "Copiar ID do servidor", icone: "copiar", acao: () => copiarTexto(String(s.id)) },
                  ])
                }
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
        data-dica="ARENA Elite"
        data-dica-lado="direita"
        aria-label="ARENA Elite"
        aria-current={pathname === "/lobby/elite" ? "page" : undefined}
      >
        <Icone nome="diamante" tamanho={22} />
      </Link>
      <button type="button" className="lb-trilho-item lb-trilho-mais" onClick={onAdicionar} data-dica="Adicionar um servidor" data-dica-lado="direita" aria-label="Adicionar um servidor">
        <Icone nome="mais" tamanho={24} />
      </button>
      {!noApp && (
        <Link to="/aplicativo#lobby" className="lb-trilho-item lb-trilho-baixar" data-dica="Baixar o app" data-dica-lado="direita" aria-label="Baixar o app do ARENA Lobby">
          <Icone nome="download" tamanho={22} />
        </Link>
      )}
    </nav>
  );
}

// ------------------------------------------------------------------
// Barra lateral: início (amigos e conversas) ou servidor (canais)
// ------------------------------------------------------------------
function LateralInicio({ app, onTrocaRapida }) {
  const { estado } = app;
  const { pathname } = useLocation();
  const pendentes = estado.amizades.filter((a) => a.status === "pendente" && !a.enviada).length;

  return (
    <div className="lb-lateral-conteudo">
      <header className="lb-lateral-topo">
        <button type="button" className="lb-procurar" onClick={onTrocaRapida} aria-keyshortcuts="Control+K">
          Encontre ou comece uma conversa
        </button>
      </header>
      <nav aria-label="Conversas">
        <Link to="/lobby" className={`lb-canal lb-canal-grande${pathname === "/lobby" ? " ativo" : ""}`} aria-current={pathname === "/lobby" ? "page" : undefined}>
          <Icone nome="amigos" tamanho={22} /> Amigos
          {pendentes > 0 && <span className="lb-contador">{pendentes}</span>}
        </Link>
        <Link to="/lobby/elite" className={`lb-canal lb-canal-grande${pathname === "/lobby/elite" ? " ativo" : ""}`} aria-current={pathname === "/lobby/elite" ? "page" : undefined}>
          <Icone nome="diamante" tamanho={22} /> ARENA Elite
        </Link>
        <h2 className="lb-secao lb-secao-dm">Mensagens diretas</h2>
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
                  onContextMenu={(e) =>
                    abrirMenu(e, [
                      { rotulo: mudo ? "Ativar notificações" : "Silenciar conversa", icone: mudo ? "sino" : "sinoMudo", acao: () => lobby.silenciar(d.chave, !mudo).catch(() => null) },
                      { separador: true },
                      { rotulo: "Copiar ID do usuário", icone: "copiar", acao: () => copiarTexto(String(d.usuario.id)) },
                    ])
                  }
                >
                  <Avatar usuario={d.usuario} tamanho={32} presenca={estado.presencas[d.usuario.id] ?? "offline"} />
                  <span className="lb-direta-nome">
                    {d.usuario.nome}
                    {d.ultimaMensagem && <small>{textoSimples(d.ultimaMensagem.texto) || "Imagem ou enquete"}</small>}
                  </span>
                  {naChamada && (
                    <span className="lb-icone-estado" data-dica="Em chamada">
                      <Icone nome="voz" tamanho={16} titulo="em chamada" />
                    </span>
                  )}
                  {mudo && (
                    <span className="lb-icone-estado" data-dica="Silenciada">
                      <Icone nome="sinoMudo" tamanho={16} titulo="silenciada" />
                    </span>
                  )}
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
  const preferencias = usePreferenciasLobby();
  const fechadas = new Set(preferencias.categoriasFechadas);
  const alternarCategoria = (nome) => {
    const chave = `s${id}-${nome}`;
    const lista = fechadas.has(chave) ? [...fechadas].filter((x) => x !== chave) : [...fechadas, chave];
    salvarPreferenciasLobby({ categoriasFechadas: lista });
  };

  useEffect(() => {
    if (id) carregarServidor(id);
  }, [id, carregarServidor]);

  // Fecha o menu do servidor com Esc ou clicando fora.
  useEffect(() => {
    if (!menu) return undefined;
    const fechar = (e) => {
      if (e.type === "keydown" ? e.key === "Escape" : !e.target.closest?.(".lb-lateral-topo")) setMenu(false);
    };
    document.addEventListener("pointerdown", fechar);
    document.addEventListener("keydown", fechar);
    return () => {
      document.removeEventListener("pointerdown", fechar);
      document.removeEventListener("keydown", fechar);
    };
  }, [menu]);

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
          {servidorMudo && <Icone nome="sinoMudo" tamanho={16} titulo="silenciado" />}
          {s.nivel > 0 && (
            <span className="lb-nivel" data-dica={`Nível ${s.nivel} · ${s.impulsos} impulso(s)`} data-dica-lado="baixo">
              <Icone nome="foguete" tamanho={14} /> {s.nivel}
            </span>
          )}
          <Icone nome={menu ? "fechar" : "chevronBaixo"} tamanho={18} />
        </button>
        {menu && (
          <div className="lb-menu-servidor" role="menu">
            <button type="button" role="menuitem" className="lb-menu-impulso" onClick={() => { setMenu(false); onModal({ tipo: "impulso", servidor: s }); }}>Impulsionar servidor <Icone nome="foguete" tamanho={18} /></button>
            <span className="lb-menu-separador" role="separator" />
            <button type="button" role="menuitem" className="lb-menu-convite" onClick={() => { setMenu(false); onModal({ tipo: "convite", servidor: s }); }}>Convidar pessoas <Icone nome="adicionarPessoa" tamanho={18} /></button>
            {moderacao && <button type="button" role="menuitem" onClick={() => { setMenu(false); onModal({ tipo: "config", servidor: s }); }}>Configurações do servidor <Icone nome="engrenagem" tamanho={18} /></button>}
            {moderacao && <button type="button" role="menuitem" onClick={() => { setMenu(false); onModal({ tipo: "canal", servidor: s }); }}>Criar canal <Icone nome="maisCirculo" tamanho={18} /></button>}
            <button type="button" role="menuitem" onClick={() => { setMenu(false); onModal({ tipo: "emojis", servidor: s }); }}>Emojis do servidor <Icone nome="emoji" tamanho={18} /></button>
            {moderacao && <button type="button" role="menuitem" onClick={() => { setMenu(false); onModal({ tipo: "banidos", servidor: s }); }}>Banimentos <Icone nome="escudo" tamanho={18} /></button>}
            <span className="lb-menu-separador" role="separator" />
            <button type="button" role="menuitem" onClick={silenciarServidor}>{servidorMudo ? "Ativar notificações" : "Silenciar servidor"} <Icone nome={servidorMudo ? "sino" : "sinoMudo"} tamanho={18} /></button>
            <span className="lb-menu-separador" role="separator" />
            {s.papel === "dono" ? (
              <button type="button" role="menuitem" className="lb-perigo" onClick={() => { setMenu(false); onModal({ tipo: "excluir", servidor: s }); }}>Excluir servidor <Icone nome="lixeira" tamanho={18} /></button>
            ) : (
              <button type="button" role="menuitem" className="lb-perigo" onClick={() => { setMenu(false); onModal({ tipo: "sair", servidor: s }); }}>Sair do servidor <Icone nome="sair" tamanho={18} /></button>
            )}
          </div>
        )}
      </header>

      <nav aria-label={`Canais de ${s.nome}`}>
        <Categoria nome="Canais de texto" fechada={fechadas.has(`s${id}-texto`)} onAlternar={() => alternarCategoria("texto")} onCriar={moderacao ? () => onModal({ tipo: "canal", servidor: s }) : null} />
        <ul>
          {texto.map((c) => {
            const ativo = pathname === `/lobby/s/${id}/${c.id}` || (pathname === `/lobby/s/${id}` && c === texto[0]);
            const mudo = app.estaSilenciado(c.chave, id);
            if (fechadas.has(`s${id}-texto`) && !ativo && !(c.naoLidas && !mudo)) return null;
            return (
              <li key={c.id}>
                <Link
                  to={`/lobby/s/${id}/${c.id}`}
                  className={`lb-canal${ativo ? " ativo" : ""}${c.naoLidas && !mudo ? " nao-lida" : ""}`}
                  data-silenciado={mudo || undefined}
                  aria-current={ativo ? "page" : undefined}
                  onContextMenu={(e) =>
                    abrirMenu(e, [
                      { rotulo: mudo ? "Ativar notificações" : "Silenciar canal", icone: mudo ? "sino" : "sinoMudo", acao: () => lobby.silenciar(c.chave, !mudo).catch(() => null) },
                      { rotulo: "Copiar link do canal", icone: "link", acao: () => copiarTexto(`${window.location.origin}/lobby/s/${id}/${c.id}`) },
                      { separador: true },
                      { rotulo: "Copiar ID do canal", icone: "copiar", acao: () => copiarTexto(String(c.id)) },
                    ])
                  }
                >
                  <Icone nome="hash" tamanho={20} /> <span className="lb-canal-nome">{c.nome}</span>
                  {mudo && <span className="sr-only">, silenciado</span>}
                  {c.naoLidas > 0 && !mudo && <span className="lb-contador">{c.naoLidas}</span>}
                </Link>
              </li>
            );
          })}
        </ul>

        <Categoria nome="Canais de voz" fechada={fechadas.has(`s${id}-voz`)} onAlternar={() => alternarCategoria("voz")} onCriar={moderacao ? () => onModal({ tipo: "canal", servidor: s }) : null} />
        <ul>
          {voz.map((c) => {
            const dentro = estado.voz[c.chave] ?? [];
            const ativo = pathname === `/lobby/s/${id}/${c.id}`;
            const conectado = chamada?.sala === c.chave;
            if (fechadas.has(`s${id}-voz`) && !ativo && !conectado && dentro.length === 0) return null;
            return (
              <li key={c.id}>
                <Link
                  to={`/lobby/s/${id}/${c.id}`}
                  className={`lb-canal${ativo ? " ativo" : ""}${conectado ? " conectado" : ""}`}
                  onClick={() => !conectado && onLigar(c.chave)}
                  aria-current={ativo ? "page" : undefined}
                  aria-label={`${c.nome}, canal de voz, ${dentro.length} pessoa(s)${conectado ? ", você está conectado" : ""}`}
                >
                  <Icone nome="voz" tamanho={20} /> <span className="lb-canal-nome">{c.nome}</span>
                </Link>
                {dentro.length > 0 && (
                  <ul className="lb-na-voz">
                    {dentro.map((p) => (
                      <li key={p.usuarioId}>
                        <Avatar usuario={usuarios[p.usuarioId] ?? { id: p.usuarioId, nome: "?" }} tamanho={22} falando={chamada?.sala === c.chave && chamada.falando.has(p.usuarioId)} />
                        <span>{usuarios[p.usuarioId]?.nome ?? `#${p.usuarioId}`}</span>
                        {p.tela && <span className="lb-ao-vivo">AO VIVO</span>}
                        {p.mudo && <Icone nome="microfoneMudo" tamanho={14} titulo="microfone desligado" />}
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

// Categoria de canais, recolhível como no Discord.
function Categoria({ nome, fechada, onAlternar, onCriar }) {
  return (
    <div className="lb-categoria">
      <button type="button" className="lb-categoria-botao" onClick={onAlternar} aria-expanded={!fechada}>
        <Icone nome={fechada ? "chevronDireita" : "chevronBaixo"} tamanho={12} />
        <h2>{nome}</h2>
      </button>
      {onCriar && (
        <button type="button" className="lb-categoria-criar" onClick={onCriar} aria-label={`Criar canal em ${nome}`} data-dica="Criar canal">
          <Icone nome="mais" tamanho={16} />
        </button>
      )}
    </div>
  );
}

function PainelUsuario({ app, onSair, onAviso, onConfiguracoes }) {
  const { estado, setEstado, chamada, servidores } = app;
  const [menu, setMenu] = useState(false);
  const preferencias = usePreferenciasLobby();
  const eu = estado.eu;
  const mudo = chamada ? chamada.mudo : preferencias.mudoAoEntrar || preferencias.surdoAoEntrar;
  const surdo = chamada ? chamada.surdo : preferencias.surdoAoEntrar;

  function alternarMicrofone() {
    if (chamada) chamada.alternarMudo();
    else if (surdo) salvarPreferenciasLobby({ mudoAoEntrar: false, surdoAoEntrar: false });
    else salvarPreferenciasLobby({ mudoAoEntrar: !preferencias.mudoAoEntrar });
  }

  function alternarAudio() {
    if (chamada) chamada.alternarSurdo();
    else salvarPreferenciasLobby({ surdoAoEntrar: !preferencias.surdoAoEntrar });
  }

  useEffect(() => {
    if (!menu) return undefined;
    const fechar = (e) => {
      if (e.type === "keydown" ? e.key === "Escape" : !e.target.closest?.(".lb-usuario")) setMenu(false);
    };
    document.addEventListener("pointerdown", fechar);
    document.addEventListener("keydown", fechar);
    return () => {
      document.removeEventListener("pointerdown", fechar);
      document.removeEventListener("keydown", fechar);
    };
  }, [menu]);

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
        <button
          type="button"
          className="lb-icone lb-icone-painel"
          data-desligado={mudo || undefined}
          aria-pressed={mudo}
          aria-label={mudo ? "Ativar microfone" : "Silenciar microfone"}
          data-dica={mudo ? "Ativar microfone" : "Silenciar"}
          onClick={alternarMicrofone}
          disabled={chamada?.semMicrofone}
        >
          <Icone nome={mudo ? "microfoneMudo" : "microfone"} tamanho={20} />
        </button>
        <button
          type="button"
          className="lb-icone lb-icone-painel"
          data-desligado={surdo || undefined}
          aria-pressed={surdo}
          aria-label={surdo ? "Ativar áudio" : "Desativar áudio"}
          data-dica={surdo ? "Ativar áudio" : "Desativar áudio"}
          onClick={alternarAudio}
        >
          <Icone nome={surdo ? "foneMudo" : "fone"} tamanho={20} />
        </button>
        <button
          type="button"
          className="lb-icone lb-icone-painel"
          data-dica="Configurações de usuário"
          aria-label="Configurações de usuário"
          onClick={() => onConfiguracoes("conta")}
        >
          <Icone nome="engrenagem" tamanho={20} />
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
            Editar perfil e status <Icone nome="editar" tamanho={18} />
          </button>
          <span className="lb-menu-separador" role="separator" />
          {["online", "ausente", "ocupado", "invisivel"].map((s) => (
            <button key={s} type="button" role="menuitemradio" aria-checked={estado.status === s} onClick={() => mudarStatus(s)} className="lb-menu-status-item">
              <span className="lb-presenca" data-status={s === "invisivel" ? "offline" : s} aria-hidden="true" />
              <span>
                {NOME_STATUS[s]}
                {s === "ocupado" && <small>Você não receberá notificações na área de trabalho</small>}
                {s === "invisivel" && <small>Você aparecerá offline, mas terá acesso completo</small>}
              </span>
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
            <button type="button" className="lb-icone" onClick={() => onLigar(chave)} data-dica="Iniciar chamada de voz" data-dica-lado="baixo" aria-label={`Ligar para ${direta.usuario.nome}`}>
              <Icone nome="telefone" tamanho={22} />
            </button>
          )
        }
      />
    </div>
  );
}

function VistaServidor({ app, nomes, usuarios, onLigar, onAviso, onPerfil, onMensagem, alvo, onAlvo }) {
  const { servidorId, canalId } = useParams();
  const navigate = useNavigate();
  const id = Number(servidorId);
  const { servidores, estado, chamada, sairDaChamada } = app;
  const dados = servidores[id];
  const [membrosVisiveis, setMembrosVisiveis] = useState(() => window.innerWidth > 1100);
  // Bate-papo do canal de voz: aberto ao lado da chamada (como no Discord).
  const [chatVoz, setChatVoz] = useState(() => window.innerWidth > 900);

  // Saiu, foi expulso ou o servidor foi excluído.
  if (!estado.servidores.some((x) => x.id === id)) return <Navigate to="/lobby" replace />;
  if (!dados) return <p className="lb-vazio" role="status">Carregando servidor…</p>;

  const s = dados.servidor;
  const canal = canalId ? s.canais.find((c) => c.id === Number(canalId)) : s.canais.find((c) => c.tipo === "texto");
  if (!canal) return <Navigate to={`/lobby/s/${id}`} replace />;
  const moderacao = s.papel === "dono" || s.papel === "moderador";

  const botaoMembros = (
    <button
      type="button"
      className="lb-icone"
      onClick={() => setMembrosVisiveis((v) => !v)}
      aria-pressed={membrosVisiveis}
      data-dica={membrosVisiveis ? "Ocultar lista de membros" : "Mostrar lista de membros"}
      data-dica-lado="baixo"
      aria-label="Mostrar membros"
    >
      <Icone nome="membros" tamanho={22} />
    </button>
  );

  return (
    <div className="lb-vista lb-vista-servidor">
      {canal.tipo === "voz" ? (
        <div className="lb-voz-vista" data-chat={chatVoz || undefined}>
        <section className="lb-conversa lb-sala" aria-label={`Canal de voz ${canal.nome}`}>
          <header className="lb-topo">
            <span className="lb-topo-icone" aria-hidden="true">
              <Icone nome="voz" tamanho={24} />
            </span>
            <h1>{canal.nome}</h1>
            {canal.topico && <p className="lb-topo-topico">{canal.topico}</p>}
            <div className="lb-topo-acoes">
              <button
                type="button"
                className="lb-icone"
                onClick={() => setChatVoz((v) => !v)}
                aria-pressed={chatVoz}
                data-dica={chatVoz ? "Ocultar bate-papo" : "Mostrar bate-papo"}
                data-dica-lado="baixo"
                aria-label="Bate-papo do canal de voz"
              >
                <Icone nome="inicio" tamanho={22} />
                {!chatVoz && canal.naoLidas > 0 && <span className="lb-bolinha-topo" aria-hidden="true" />}
              </button>
              {botaoMembros}
            </div>
          </header>
          <div className="lb-sala-voz">
            {(estado.voz[canal.chave] ?? []).length > 0 || chamada?.sala === canal.chave ? (
              <PainelChamada
                chamada={chamada?.sala === canal.chave ? chamada : null}
                participantes={
                  (estado.voz[canal.chave] ?? []).some((p) => p.usuarioId === estado.eu.id) || chamada?.sala !== canal.chave
                    ? estado.voz[canal.chave] ?? []
                    : [...(estado.voz[canal.chave] ?? []), { usuarioId: estado.eu.id, mudo: chamada.mudo, tela: chamada.tipoVideo === "tela" }]
                }
                usuarios={usuarios}
                eu={estado.eu}
              />
            ) : (
              <div className="lb-vazio-grande">
                <span className="lb-inicio-icone" aria-hidden="true">
                  <Icone nome="voz" tamanho={40} />
                </span>
                <p>Ninguém por aqui ainda.</p>
              </div>
            )}
            <div className="lb-sala-acoes">
              {chamada?.sala === canal.chave ? (
                <ControlesChamada chamada={chamada} onSair={sairDaChamada} onAviso={onAviso} />
              ) : (
                <button type="button" className="lb-botao lb-ok" onClick={() => onLigar(canal.chave)}>Entrar no canal de voz</button>
              )}
            </div>
          </div>
        </section>
        {chatVoz && (
          <Conversa
            key={`voz-${canal.chave}`}
            chave={canal.chave}
            titulo={canal.nome}
            icone={<Icone nome="voz" tamanho={22} />}
            app={app}
            nomes={nomes}
            podeModerar={moderacao}
            podeFixar={moderacao}
            servidorId={id}
            onPerfil={onPerfil}
            acoesCabecalho={
              <button type="button" className="lb-icone" onClick={() => setChatVoz(false)} aria-label="Fechar bate-papo" data-dica="Fechar bate-papo" data-dica-lado="baixo">
                <Icone nome="fechar" tamanho={20} />
              </button>
            }
          />
        )}
        </div>
      ) : (
        <Conversa
          key={canal.chave}
          chave={canal.chave}
          titulo={canal.nome}
          icone={<Icone nome="hash" tamanho={24} />}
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
      {membrosVisiveis && (canal.tipo !== "voz" || !chatVoz) && <ListaMembros dados={dados} eu={estado.eu.id} onPerfil={onPerfil} onMensagem={onMensagem} />}
    </div>
  );
}

function ListaMembros({ dados, eu, onPerfil, onMensagem }) {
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
                onContextMenu={(e) =>
                  abrirMenu(e, [
                    { rotulo: "Perfil", icone: "amigos", acao: () => onPerfil?.(m.id) },
                    ...(onMensagem && m.id !== eu ? [{ rotulo: "Mensagem", icone: "inicio", acao: () => onMensagem(m.id) }] : []),
                    { separador: true },
                    { rotulo: "Copiar ID do usuário", icone: "copiar", acao: () => copiarTexto(String(m.id)) },
                  ])
                }
              >
                <Avatar usuario={m} tamanho={32} presenca={presenca(m.id)} />
                <span className="lb-membro-nome">
                  <NomeEstilizado nome={m.nome} estilo={m.estiloNome} />
                </span>
                {m.elite && <SeloElite />}
                {m.impulsiona && (
                  <span className="lb-membro-selo lb-selo-impulso" data-dica="Impulsiona o servidor">
                    <Icone nome="foguete" tamanho={14} titulo="impulsiona o servidor" />
                  </span>
                )}
                {m.papel === "dono" && (
                  <span className="lb-membro-selo lb-selo-dono" data-dica="Dono do servidor">
                    <Icone nome="coroa" tamanho={14} titulo="dono" />
                  </span>
                )}
                {m.papel === "moderador" && (
                  <span className="lb-membro-selo lb-selo-mod" data-dica="Moderador">
                    <Icone nome="escudo" tamanho={14} titulo="moderador" />
                  </span>
                )}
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
          <label><input type="radio" name="tipo" checked={tipoCanal === "voz"} onChange={() => setTipoCanal("voz")} /> Voz e transmissão</label>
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
              <Icone nome={c.tipo === "voz" ? "voz" : "hash"} tamanho={16} /> {c.nome}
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
            <Icone nome="foguete" tamanho={34} />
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
          <button type="button" className="lb-icone" onClick={onFechar} aria-label="Fechar">
            <Icone nome="fechar" tamanho={22} />
          </button>
        </header>
        {corpo}
        {erro && <p className="lb-aviso-inline" role="alert">{erro}</p>}
      </div>
    </div>
  );
}
