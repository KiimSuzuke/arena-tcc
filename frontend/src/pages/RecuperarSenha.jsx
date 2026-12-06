import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { mensagemErro } from "../services/api";
import { pedirRecuperacao, redefinirSenha } from "../services/JogadoresService";

// /esqueci-senha — pede o link de redefinição.
export function EsqueciSenha() {
  const [email, setEmail] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento) {
    evento.preventDefault();
    setEnviando(true);
    setErro("");
    setMensagem("");

    try {
      const resposta = await pedirRecuperacao(email.trim());
      setMensagem(resposta.mensagem);
    } catch (error) {
      setErro(mensagemErro(error));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main className="conteudo">
      <div className="titulo-pagina">
        <p className="categoria">CONTA</p>
        <h1>Esqueci minha senha</h1>
        <p>Informe o e-mail da sua conta para receber um link de redefinição válido por 1 hora.</p>
      </div>

      <form className="formulario" onSubmit={enviar} aria-busy={enviando}>
        <div className="campo-formulario">
          <label htmlFor="rec-email">E-mail</label>
          <input
            id="rec-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        {mensagem && <p role="status">{mensagem}</p>}
        {erro && <p className="mensagem-erro" role="alert">{erro}</p>}

        <div className="acoes-formulario">
          <button type="submit" className="botao-primario" disabled={enviando}>
            {enviando ? "Enviando..." : "Enviar link"}
          </button>
          <Link to="/login" className="botao-secundario">Voltar ao login</Link>
        </div>
      </form>
    </main>
  );
}

// /redefinir-senha?token=... — define a nova senha.
export function RedefinirSenha() {
  const [parametros] = useSearchParams();
  const navigate = useNavigate();
  const token = parametros.get("token") ?? "";

  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento) {
    evento.preventDefault();

    if (senha !== confirmacao) {
      setErro("As senhas não conferem.");
      return;
    }

    setEnviando(true);
    setErro("");

    try {
      await redefinirSenha(token, senha);
      navigate("/login", { replace: true });
    } catch (error) {
      setErro(mensagemErro(error));
      setEnviando(false);
    }
  }

  return (
    <main className="conteudo">
      <div className="titulo-pagina">
        <p className="categoria">CONTA</p>
        <h1>Redefinir senha</h1>
        <p>
          A senha deve ter de 12 a 15 caracteres, com letra maiúscula, número e caractere
          especial, sem espaços.
        </p>
      </div>

      {!token ? (
        <p className="mensagem-erro">
          Link incompleto. <Link to="/esqueci-senha">Peça um novo link</Link>.
        </p>
      ) : (
        <form className="formulario" onSubmit={enviar} aria-busy={enviando}>
          <div className="campo-formulario">
            <label htmlFor="nova-senha">Nova senha</label>
            <input
              id="nova-senha"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={15}
              required
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
            />
          </div>

          <div className="campo-formulario">
            <label htmlFor="confirmar-senha">Confirme a nova senha</label>
            <input
              id="confirmar-senha"
              type="password"
              autoComplete="new-password"
              required
              value={confirmacao}
              onChange={(e) => setConfirmacao(e.target.value)}
            />
          </div>

          {erro && <p className="mensagem-erro" role="alert">{erro}</p>}

          <div className="acoes-formulario">
            <button type="submit" className="botao-primario" disabled={enviando}>
              {enviando ? "Salvando..." : "Salvar nova senha"}
            </button>
          </div>
        </form>
      )}
    </main>
  );
}
