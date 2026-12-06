import { Link } from "react-router";
import { MarcaArena, linksArena } from "./IdentidadeArena";

const redes = [
  { nome: "Instagram", sigla: "IG" },
  { nome: "TikTok", sigla: "Tk" },
  { nome: "YouTube", sigla: "YT" },
  { nome: "X", sigla: "X" },
  { nome: "Twitch", sigla: "Tw" },
  { nome: "Discord", sigla: "Ds" },
];

export default function RodapeArena() {
  return (
    <footer className="ar-rodape">
      <div className="ar-rodape-grade">
        <div className="ar-rodape-marca">
          <Link
            to="/"
            className="ar-marca"
            aria-label="ARENA — página inicial"
          >
            <MarcaArena />
          </Link>

          <p>
            Jogadores, equipes e campeonatos.
            Um espaço para construir sua história no competitivo.
          </p>

          <Link to="/contato" className="ar-contato-link">
            Fale com o ARENA ↗
          </Link>
        </div>

        <nav className="ar-rodape-nav" aria-label="Navegação do rodapé">
          <h2>NAVEGAÇÃO</h2>

          <div>
            {linksArena.map((link) => (
              <Link to={link.destino} key={link.destino}>
                {link.texto}
              </Link>
            ))}
          </div>
        </nav>

        <div className="ar-rodape-redes">
          <h2>REDES SOCIAIS</h2>

          <div className="ar-redes">
            {redes.map((rede) => (
              <button
                type="button"
                key={rede.nome}
                disabled
                aria-label={rede.nome + " — em breve"}
                title={rede.nome + " — em breve"}
              >
                {rede.sigla}
              </button>
            ))}
          </div>

          <p className="ar-redes-aviso">Canais oficiais em breve.</p>

          <Link to="/privacidade">Política de Privacidade</Link>
          <Link to="/termos">Termos de Uso</Link>
        </div>
      </div>

      <div className="ar-rodape-base">
        <p>
          ARENA é um projeto independente, sem vínculo ou endosso da
          Riot Games. League of Legends e suas marcas pertencem
          à Riot Games.
        </p>

        <span>© {new Date().getFullYear()} ARENA</span>
      </div>
    </footer>
  );
}