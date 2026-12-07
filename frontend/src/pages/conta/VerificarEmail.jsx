import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useConta } from "../../context/ContaContext";
import { mensagemErro } from "../../services/api";
import {
  confirmarCodigoVerificacao,
  consultarPlataforma,
  enviarCodigoVerificacao,
} from "../../services/PlataformaService";
import "../../styles/GestaoArena.css";
import "../../styles/PlataformaArena.css";

export default function VerificarEmail() {
  const { usuario, setUsuario, carregando } = useConta();
  const [codigo, setCodigo] = useState("");
  const [estado, setEstado] = useState({ ocupado: false, mensagem: "", erro: "" });
  const [emailAtivo, setEmailAtivo] = useState(true);

  useEffect(() => {
    consultarPlataforma()
      .then((p) => setEmailAtivo(p.emailAtivo))
      .catch(() => null);
  }, []);

  if (carregando) return <main className="conteudo"><p role="status">Verificando sessão...</p></main>;

  if (!usuario) {
    return (
      <main className="conteudo">
        <h1>Confirmar e-mail</h1>
        <p>Entre na sua conta para confirmar o e-mail.</p>
        <Link to="/login" className="botao-primario">Entrar</Link>
      </main>
    );
  }

  async function executar(acao) {
    setEstado({ ocupado: true, mensagem: "", erro: "" });
    try {
      const resposta = await acao();
      setEstado({ ocupado: false, mensagem: resposta.mensagem, erro: "" });
      if (resposta.verificado) setUsuario({ ...usuario, emailVerificado: true });
    } catch (error) {
      setEstado({ ocupado: false, mensagem: "", erro: mensagemErro(error) });
    }
  }

  return (
    <main className="conteudo vr-pagina">
      <div className="titulo-pagina">
        <p className="categoria">SEGURANÇA DA CONTA</p>
        <h1>Confirmar e-mail</h1>
        <p>
          Enviamos um código de 6 números para <strong>{usuario.email}</strong>. Ele vale por 15 minutos.
        </p>
      </div>

      <section className="gs-painel">
        {usuario.emailVerificado ? (
          <>
            <h2>E-mail confirmado ✓</h2>
            <p>Tudo certo. Você já pode criar equipes, campeonatos e pedir coaching.</p>
            <Link to="/dashboard" className="botao-primario">Ir para o dashboard</Link>
          </>
        ) : !emailAtivo ? (
          <>
            <h2>Envio de e-mails em configuração</h2>
            <p>A confirmação por código ficará disponível em breve. Enquanto isso, a conta funciona normalmente.</p>
          </>
        ) : (
          <form
            className="vr-formulario"
            onSubmit={(e) => {
              e.preventDefault();
              executar(() => confirmarCodigoVerificacao(codigo));
            }}
          >
            <label htmlFor="vr-codigo">Código</label>
            <input
              id="vr-codigo"
              className="vr-codigo"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 ]{6,7}"
              maxLength={7}
              required
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
            />
            <div className="gs-acoes">
              <button type="submit" className="botao-primario" disabled={estado.ocupado}>Confirmar</button>
              <button
                type="button"
                className="botao-secundario"
                disabled={estado.ocupado}
                onClick={() => executar(enviarCodigoVerificacao)}
              >
                Enviar novo código
              </button>
            </div>
            <p className="ch-dica">Não chegou? Confira o spam e a aba Promoções. O remetente é o ARENA.</p>
          </form>
        )}
        {estado.mensagem && <p className="gs-mensagem" role="status">{estado.mensagem}</p>}
        {estado.erro && <p className="gs-erro" role="alert">{estado.erro}</p>}
      </section>
    </main>
  );
}
