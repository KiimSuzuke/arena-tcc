import { Link } from "react-router";
import { useConta } from "../context/ContaContext";

export default function SomenteVisitante({ children }) {
  const { usuario, carregando, erroSessao } = useConta();

  if (carregando) {
    return (
      <main className="conteudo">
        <p role="status">Verificando sessão...</p>
      </main>
    );
  }

  if (erroSessao) {
    return (
      <main className="conteudo">
        <p className="mensagem-erro" role="alert">
          {erroSessao}
        </p>

        <button
          type="button"
          className="botao-secundario botao-voltar"
          onClick={() => window.location.reload()}
        >
          Tentar novamente
        </button>
      </main>
    );
  }

  if (usuario) {
    return (
      <main className="conteudo pagina-login">
        <div className="titulo-pagina">
          <p className="categoria">SUA CONTA ARENA</p>
          <h1>Você já está conectado</h1>
          <p>
            Para entrar em outra conta ou criar uma nova,
            use “Sair da conta” no menu do seu nome.
          </p>
        </div>

        <Link
          to="/campeonatos"
          className="botao-secundario botao-voltar"
        >
          Explorar campeonatos
        </Link>
      </main>
    );
  }

  return children;
}