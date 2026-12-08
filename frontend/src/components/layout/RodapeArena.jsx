import { useEffect, useState } from "react";
import { Link } from "react-router";
import { MarcaArena, linksArena } from "../ui/IdentidadeArena";
import { consultarPlataforma } from "../../services/PlataformaService";

const redes = [
  { nome: "Instagram", sigla: "IG" },
  { nome: "TikTok", sigla: "Tk" },
  { nome: "YouTube", sigla: "YT" },
  { nome: "X", sigla: "X" },
  { nome: "Twitch", sigla: "Tw" },
  { nome: "Discord", sigla: "Ds" },
];

export default function RodapeArena() {
  const [plataforma, setPlataforma] = useState(null);

  useEffect(() => {
    consultarPlataforma().then(setPlataforma).catch(() => null);
  }, []);

  const empresa = plataforma?.empresa;
  const contato = plataforma?.contato;

  return (
    <footer className="ar-rodape">
      <div className="ar-rodape-grade">
        <div className="ar-rodape-marca">
          <Link
            to="/"
            className="ar-marca"
          >
            <MarcaArena />
            <span className="sr-only"> — página inicial</span>
          </Link>

          <p>
            Jogadores, equipes e campeonatos.
            Um espaço para construir sua história no competitivo.
          </p>

          <Link to="/contato" className="ar-contato-link">
            Fale com o ARENA ↗
          </Link>

          <Link to="/aplicativo" className="ar-contato-link ar-link-app">
            Baixe o aplicativo (Windows, Android e iPhone) ↗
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
                title={rede.nome + " — em breve"}
              >
                <span aria-hidden="true">{rede.sigla}</span>
                <span className="sr-only">{rede.nome} (em breve)</span>
              </button>
            ))}
          </div>

          {contato?.discord && (
            <p className="ar-redes-aviso">
              Discord: <strong>{contato.discord}</strong>
            </p>
          )}
          {contato?.email && (
            <p className="ar-redes-aviso">
              <a href={`mailto:${contato.email}`}>{contato.email}</a>
            </p>
          )}
          {contato?.horario && <p className="ar-redes-aviso">{contato.horario}</p>}

          <Link to="/privacidade">Política de Privacidade</Link>
          <Link to="/termos">Termos de Uso</Link>
        </div>
      </div>

      <div className="ar-rodape-base">
        <p>
          ARENA não é endossado pela Riot Games e não reflete as opiniões da
          Riot Games. League of Legends e suas marcas pertencem à Riot Games, Inc.
        </p>

        <span>
          © {new Date().getFullYear()} {empresa?.razaoSocial || empresa?.nome || "ARENA"}
          {empresa?.cnpj && <> · CNPJ {empresa.cnpj}</>}
        </span>
      </div>
    </footer>
  );
}