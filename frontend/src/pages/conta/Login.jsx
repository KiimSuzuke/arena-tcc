import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import LoginExterno from "../../components/conta/LoginExterno";
import { entrar, consultarSessao } from "../../services/AuthService";
import { useConta } from "../../context/ContaContext";

export default function Login() {
  const { setUsuario } = useConta();
  const navigate = useNavigate();
  const [parametros] = useSearchParams();
  const erroExterno = parametros.get("erro");
  // Volta para a página de origem (ex.: /lobby) só se for um caminho interno.
  const pedido = parametros.get("voltar") ?? "";
  const voltar = pedido.startsWith("/") && !pedido.startsWith("//") ? pedido : "/";

  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");

  async function enviarLogin(evento) {
    evento.preventDefault();

    if (enviando) return;

    setErro("");
    setEnviando(true);

    try {
      await entrar({
        email: email.trim(),
        senha,
      });

      const usuario = await consultarSessao();

      if (!usuario) {
        throw new Error(
          "A sessão não foi mantida. Confira se está acessando o site por localhost."
        );
      }

      setSenha("");
      setUsuario(usuario);
      navigate(voltar, { replace: true });
    } catch (error) {
      setErro(
        error instanceof TypeError
          ? "Não foi possível conectar à API. Confira se o backend está rodando."
          : error.message
      );
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main className="conteudo pagina-login">
      <div className="titulo-pagina">
        <p className="categoria">SUA CONTA ARENA</p>
        <h1>Entrar</h1>
        <p>Acesse sua conta para continuar.</p>
      </div>

      <form
        className="formulario"
        onSubmit={enviarLogin}
        aria-busy={enviando}
      >
        <div className="campo-formulario">
          <label htmlFor="login-email">E-mail</label>

          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="username"
            placeholder="voce@exemplo.com"
            value={email}
            onChange={(evento) => setEmail(evento.target.value)}
            maxLength={254}
            required
            disabled={enviando}
          />
        </div>

        <div className="campo-formulario">
          <label htmlFor="login-senha">Senha</label>

          <input
            id="login-senha"
            name="senha"
            type={mostrarSenha ? "text" : "password"}
            autoComplete="current-password"
            value={senha}
            onChange={(evento) => setSenha(evento.target.value)}
            maxLength={128}
            required
            disabled={enviando}
          />
        </div>

        <label className="login-mostrar-senha">
          <input
            type="checkbox"
            checked={mostrarSenha}
            onChange={(evento) => setMostrarSenha(evento.target.checked)}
            disabled={enviando}
          />
          Mostrar senha
        </label>

        {erro && (
          <p className="mensagem-erro" role="alert">
            {erro}
          </p>
        )}

        <div className="acoes-formulario">
          <button
            type="submit"
            className="botao-primario"
            disabled={enviando}
          >
            {enviando ? "Entrando..." : "Entrar"}
          </button>

          {!enviando && (
            <Link to="/" className="botao-secundario">
              Cancelar
            </Link>
          )}
        </div>

        {erroExterno && <p className="mensagem-erro" role="alert">{erroExterno}</p>}

        <LoginExterno />

        <p className="login-cadastro">
          Ainda não tem uma conta?{" "}
          <Link to="/cadastro">Criar conta</Link>
        </p>

        <p className="login-cadastro">
          <Link to="/esqueci-senha">Esqueci minha senha</Link>
        </p>
      </form>
    </main>
  );
}