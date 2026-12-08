import AlertaSuporte from "../suporte/AlertaSuporte";
import BuscaGlobal from "./BuscaGlobal";
import { NavegacaoAcessivel, PainelAcessibilidade } from "./Acessibilidade";
import { useEffect, useRef, useState } from "react";
import {
  Link,
  NavLink,
  useLocation,
  useNavigate,
} from "react-router";
import { useConta } from "../../context/ContaContext";
import {
  IconeArena,
  MarcaArena,
  linksArena,
} from "../ui/IdentidadeArena";
import { PainelNotificacoes, useNotificacoes } from "./Notificacoes";

export default function Cabecalho() {
  const {
    usuario,
    carregando,
    erroSessao,
    encerrarSessao,
  } = useConta();

  const [menuAberto, setMenuAberto] = useState(false);
  const [painel, setPainel] = useState(null);
  const [saindo, setSaindo] = useState(false);
  const [erro, setErro] = useState("");

  const headerRef = useRef(null);
  const contaRef = useRef(null);
  const botaoContaRef = useRef(null);
  const botaoSinoRef = useRef(null);
  const botaoMenuRef = useRef(null);

  const notificacoes = useNotificacoes(usuario);

  const location = useLocation();
  const navigate = useNavigate();

  const iniciais = (usuario?.nome ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0])
    .join("")
    .toUpperCase();

  const [caminhoAtual, setCaminhoAtual] = useState(location.pathname);

  if (caminhoAtual !== location.pathname) {
    setCaminhoAtual(location.pathname);
    setMenuAberto(false);
    setPainel(null);
  }

  useEffect(() => {
    function fecharFora(evento) {
      if (!headerRef.current?.contains(evento.target)) {
        setMenuAberto(false);
        setPainel(null);
      }
    }

    document.addEventListener("pointerdown", fecharFora);

    return () => {
      document.removeEventListener("pointerdown", fecharFora);
    };
  }, []);

  async function sair() {
    if (saindo) return;

    setSaindo(true);
    setErro("");

    try {
      await encerrarSessao();
      setPainel(null);
      setMenuAberto(false);
      navigate("/");
    } catch (error) {
      setErro(
        error instanceof TypeError
          ? "Não foi possível conectar ao servidor para sair."
          : error.message
      );
    } finally {
      setSaindo(false);
    }
  }

  return (
    <header
      className="ar-topo"
      ref={headerRef}
      onBlur={(evento) => {
        if (!evento.currentTarget.contains(evento.relatedTarget)) {
          setMenuAberto(false);
          setPainel(null);
        }
      }}
      onKeyDown={(evento) => {
        if (evento.key !== "Escape") return;

        if (painel === "conta") {
          setPainel(null);
          botaoContaRef.current?.focus();
        } else if (painel === "avisos") {
          setPainel(null);
          botaoSinoRef.current?.focus();
        } else if (menuAberto) {
          setMenuAberto(false);
          botaoMenuRef.current?.focus();
        }
      }}
    >
      <NavegacaoAcessivel />

      <Link
        to="/"
        className="ar-marca"
      >
        <MarcaArena />
        <span className="sr-only"> — página inicial</span>
      </Link>

      <nav
        id="ar-navegacao"
        className="ar-navegacao"
        aria-label="Navegação principal"
        data-aberto={menuAberto}
      >
        {linksArena
        .filter((link) => link.destino !== "/dashboard")
        .map((link) => (
          <NavLink
            key={link.destino}
            to={link.destino}
            end
            onClick={() => setMenuAberto(false)}
          >
            {link.texto}
          </NavLink>
        ))}
      </nav>

      <div className="ar-controles">
        <AlertaSuporte />
        <BuscaGlobal />
        <PainelAcessibilidade />

        <Link to="/lobby" className="ar-botao-icone ar-botao-lobby" title="ARENA Lobby: bate-papo com os amigos">
          <IconeArena nome="conversa" />
          <span className="sr-only">ARENA Lobby (bate-papo)</span>
        </Link>

        <div className="ar-avisos">
          <button
            ref={botaoSinoRef}
            type="button"
            className="ar-botao-icone"
            aria-label={
              notificacoes.naoLidas > 0
                ? `Notificações: ${notificacoes.naoLidas} não lida(s)`
                : "Notificações"
            }
            aria-expanded={painel === "avisos"}
            aria-controls="ar-painel-avisos"
            onClick={() => {
              setPainel((atual) => atual === "avisos" ? null : "avisos");
              if (painel !== "avisos") notificacoes.atualizar();
            }}
          >
            <IconeArena nome="sino" />
            {notificacoes.naoLidas > 0 && (
              <span className="nt-contador" aria-hidden="true">
                {notificacoes.naoLidas > 9 ? "9+" : notificacoes.naoLidas}
              </span>
            )}
          </button>

          <div
            id="ar-painel-avisos"
            className="ar-dropdown nt-painel"
            hidden={painel !== "avisos"}
          >
            <PainelNotificacoes
              usuario={usuario}
              notificacoes={notificacoes}
              aoFechar={() => setPainel(null)}
            />
          </div>
        </div>

        <div
          className="ar-conta"
          ref={contaRef}
          onPointerEnter={(evento) => {
            if (evento.pointerType === "mouse") {
              setPainel("conta");
            }
          }}
          onPointerLeave={(evento) => {
            if (
              evento.pointerType === "mouse" &&
              !contaRef.current?.contains(document.activeElement)
            ) {
              setPainel((atual) => atual === "conta" ? null : atual);
            }
          }}
          onBlur={(evento) => {
            if (!evento.currentTarget.contains(evento.relatedTarget)) {
              setPainel((atual) => atual === "conta" ? null : atual);
            }
          }}
        >
          <button
            ref={botaoContaRef}
            type="button"
            className="ar-botao-conta"
            aria-expanded={painel === "conta"}
            aria-controls="ar-painel-conta"
            onClick={() =>
              setPainel((atual) => atual === "conta" ? null : "conta")
            }
          >
            <span className="ar-avatar" aria-hidden="true">
              {usuario?.foto ? (
                <img src={usuario.foto} alt="" />
              ) : usuario ? (
                iniciais
              ) : (
                <IconeArena nome="pessoa" />
              )}
            </span>

            <span className="sr-only">
              {carregando ? "Aguarde" : usuario ? `Conta de ${usuario.nome}` : "Login"}
            </span>
            <span className="ar-nome-conta" aria-hidden="true">
              {carregando ? "Aguarde..." : usuario?.nome ?? "Login"}
            </span>

            <IconeArena nome="seta" />
          </button>

          <div
            id="ar-painel-conta"
            className="ar-dropdown ar-dropdown-conta"
            hidden={painel !== "conta"}
          >
            {carregando ? (
              <p role="status">Verificando sessão...</p>
            ) : erroSessao ? (
              <p role="alert">{erroSessao}</p>
            ) : usuario ? (
              <>
                <Link to="/dashboard" onClick={() => setPainel(null)}>
                  <IconeArena nome="painel" />
                  Meu Dashboard
                </Link>

                <Link to="/perfil" onClick={() => setPainel(null)}>
                  <IconeArena nome="pessoa" />
                  Minha Conta
                </Link>

                <Link
                  to="/configuracoes"
                  onClick={() => setPainel(null)}
                >
                  <IconeArena nome="ajustes" />
                  Configurações
                </Link>

                <div className="ar-divisor" />

                <button
                  type="button"
                  onClick={sair}
                  disabled={saindo}
                >
                  <IconeArena nome="sair" />
                  {saindo ? "Saindo..." : "Sair"}
                </button>
              </>
            ) : (
              <>
                <Link to="/login" onClick={() => setPainel(null)}>
                  <IconeArena nome="pessoa" />
                  Entrar
                </Link>

                <Link to="/cadastro" onClick={() => setPainel(null)}>
                  <IconeArena nome="grupo" />
                  Criar conta
                </Link>
              </>
            )}

            {erro && <p role="alert">{erro}</p>}
          </div>
        </div>

        <button
          ref={botaoMenuRef}
          type="button"
          className="ar-botao-icone ar-menu-mobile"
          aria-label={menuAberto ? "Fechar navegação" : "Abrir navegação"}
          aria-expanded={menuAberto}
          aria-controls="ar-navegacao"
          onClick={() => {
            setMenuAberto((atual) => !atual);
            setPainel(null);
          }}
        >
          <IconeArena nome={menuAberto ? "fechar" : "menu"} />
        </button>
      </div>
    </header>
  );
}