import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useConta } from "../context/ContaContext";

export default function MenuConta() {
  const {
    usuario,
    carregando,
    erroSessao,
    encerrarSessao,
  } = useConta();

  const [aberto, setAberto] = useState(false);
  const [saindo, setSaindo] = useState(false);
  const [erro, setErro] = useState("");

  const menuRef = useRef(null);
  const botaoRef = useRef(null);
  const navigate = useNavigate();

  const iniciais = usuario?.nome
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((parte) => parte[0])
    .join("")
    .toUpperCase();

  useEffect(() => {
    function fecharAoClicarFora(evento) {
      if (!menuRef.current?.contains(evento.target)) {
        setAberto(false);
      }
    }

    document.addEventListener("pointerdown", fecharAoClicarFora);

    return () => {
      document.removeEventListener("pointerdown", fecharAoClicarFora);
    };
  }, []);

  async function fazerLogout() {
    if (saindo) return;

    setSaindo(true);
    setErro("");

    try {
      await encerrarSessao();
      setAberto(false);
      navigate("/");
    } catch (error) {
      setErro(
        error instanceof TypeError
          ? "Não foi possível conectar à API para sair."
          : error.message
      );
    } finally {
      setSaindo(false);
    }
  }

  return (
    <div
      className="menu-conta"
      ref={menuRef}
      onPointerEnter={(evento) => {
        if (evento.pointerType === "mouse") {
          setAberto(true);
        }
      }}
      onPointerLeave={(evento) => {
        if (
          evento.pointerType === "mouse" &&
          !menuRef.current?.contains(document.activeElement)
        ) {
          setAberto(false);
        }
      }}
      onBlur={(evento) => {
        if (!evento.currentTarget.contains(evento.relatedTarget)) {
          setAberto(false);
        }
      }}
      onKeyDown={(evento) => {
        if (evento.key === "Escape") {
          evento.stopPropagation();
          setAberto(false);
          botaoRef.current?.focus();
        }
      }}
    >
      <button
        ref={botaoRef}
        type="button"
        className="menu-conta-botao"
        aria-expanded={aberto}
        aria-controls="opcoes-conta"
        onClick={() => setAberto((valor) => !valor)}
      >
        {usuario && (
          <span className="avatar-conta" aria-hidden="true">
            {usuario.foto ? (
              <img src={usuario.foto} alt="" />
            ) : (
              iniciais
            )}
          </span>
        )}

        <span className="menu-conta-nome">
          {carregando
            ? "Aguarde..."
            : usuario
              ? usuario.nome
              : "Login"}
        </span>

        <span aria-hidden="true">▾</span>
      </button>

      <div
        id="opcoes-conta"
        className="menu-conta-opcoes"
        hidden={!aberto}
      >
        {carregando ? (
          <p role="status">Verificando sessão...</p>
        ) : erroSessao ? (
          <p role="alert">{erroSessao}</p>
        ) : usuario ? (
          <>
            <p className="menu-conta-identificacao">
              Conectado como
              <strong>{usuario.nome}</strong>
            </p>

            <Link
              to="/perfil"
              onClick={() => setAberto(false)}
            >
              Meu perfil
            </Link>

            <Link
            to="/equipes/nova"
            onClick={() => setAberto(false)}
            >
            Criar time
            </Link>

            <button
              type="button"
              onClick={fazerLogout}
              disabled={saindo}
            >
              {saindo ? "Saindo..." : "Sair da conta"}
            </button>
          </>
        ) : (
          <>
            <Link
              to="/login"
              onClick={() => setAberto(false)}
            >
              Entrar
            </Link>

            <Link
              to="/cadastro"
              onClick={() => setAberto(false)}
            >
              Criar conta
            </Link>
          </>
        )}

        {erro && <p role="alert">{erro}</p>}
      </div>
    </div>
  );
}