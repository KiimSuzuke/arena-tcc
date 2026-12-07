import { Link, useLocation } from "react-router";

const SUGESTOES = [
  ["Campeonatos", "/campeonatos"],
  ["Rankings", "/rankings"],
  ["Draft", "/draft"],
  ["Coach", "/coach"],
  ["Blog", "/blog"],
  ["Contato", "/contato"],
];

export default function PaginaNaoEncontrada() {
  const { pathname } = useLocation();

  return (
    <main className="conteudo ar-404">
      <p className="ar-404-codigo" aria-hidden="true">404</p>
      <h1>Página não encontrada</h1>
      <p>
        O endereço <code>{pathname}</code> não existe ou foi movido. Use a
        busca (<kbd>Ctrl</kbd> + <kbd>K</kbd>) ou escolha um destino:
      </p>

      <nav aria-label="Sugestões">
        <ul className="ar-404-links">
          {SUGESTOES.map(([nome, destino]) => (
            <li key={destino}>
              <Link to={destino}>{nome}</Link>
            </li>
          ))}
        </ul>
      </nav>

      <Link to="/" className="botao-primario">
        Voltar ao início
      </Link>
    </main>
  );
}
