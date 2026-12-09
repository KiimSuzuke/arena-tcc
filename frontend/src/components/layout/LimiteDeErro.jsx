import { Component } from "react";
import { Link, useLocation } from "react-router";

import { reportarErro } from "../../services/RelatorErros";

// Se uma página quebrar, mostra um aviso no lugar dela (o resto do site
// continua funcionando) em vez de deixar a tela em branco.
class Limite extends Component {
  constructor(props) {
    super(props);
    this.state = { erro: null };
  }

  static getDerivedStateFromError(erro) {
    return { erro };
  }

  componentDidCatch(erro) {
    // Depois de uma atualização do site, partes antigas deixam de existir:
    // recarrega uma vez para baixar a versão nova.
    const versaoAntiga = /dynamically imported module|Importing a module script failed|error loading dynamically/i
      .test(String(erro?.message ?? ""));

    try {
      const ultima = Number(sessionStorage.getItem("arena:recarregou") ?? 0);
      if (versaoAntiga && Date.now() - ultima > 30000) {
        sessionStorage.setItem("arena:recarregou", String(Date.now()));
        window.location.reload();
        return;
      }
    } catch {
      // sessionStorage indisponível: segue para a mensagem.
    }

    console.error("Erro na página:", erro);
    reportarErro(erro);
  }

  render() {
    if (!this.state.erro) return this.props.children;

    return (
      <main className="conteudo ar-erro-pagina">
        <h1>Algo deu errado nesta página</h1>
        <div role="alert" className="sr-only">Erro ao abrir a página.</div>
        <p>
          O restante do ARENA continua funcionando. Tente recarregar; se o
          problema continuar, fale com a gente em Contato.
        </p>
        <div className="ar-erro-acoes">
          <button type="button" className="botao-primario" onClick={() => window.location.reload()}>
            Recarregar página
          </button>
          <Link to="/" className="botao-secundario" onClick={() => this.setState({ erro: null })}>
            Voltar ao início
          </Link>
        </div>
      </main>
    );
  }
}

export default function LimiteDeErro({ children }) {
  const { pathname } = useLocation();

  // Trocar de página limpa o erro anterior. O Lobby é um app só (chamada de
  // voz, transmissão e conexão ao vivo): trocar de canal não pode recriá-lo.
  const chave = pathname === "/lobby" || pathname.startsWith("/lobby/") ? "lobby" : pathname;
  return <Limite key={chave}>{children}</Limite>;
}
