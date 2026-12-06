import { useEffect, useState } from "react";
import { carregarCampeoes } from "../services/CampeoesService";
import "./InicioExtras.css";

const integrantes = [
  {
    id: "yuuta",
    nome: "Yuuta",
    cargo: "Idealização e desenvolvimento",
    descricao:
      "Responsável pelo desenvolvimento do ARENA, conectando jogadores, equipes e competições em uma plataforma.",
    campeaoId: "Katarina",
  },
];

function AvatarCampeao({ campeao, campeaoId }) {
  // Guarda a URL que falhou: uma imagem nova volta a ser tentada.
  const [falhouEm, setFalhouEm] = useState(null);
  const falhou = Boolean(campeao?.imagem) && falhouEm === campeao.imagem;

  if (!campeao?.imagem || falhou) {
    return (
      <span
        className="in-foto-equipe in-iniciais"
        role="img"
        aria-label={`Campeão: ${campeao?.nome || campeaoId}`}
        title={campeao?.nome || campeaoId}
      >
        {campeaoId.slice(0, 2).toUpperCase()}
      </span>
    );
  }

  return (
    <img
      className="in-foto-equipe"
      src={campeao.imagem}
      alt={`Campeão ${campeao.nome}`}
      title={campeao.nome}
      width="76"
      height="76"
      loading="lazy"
      onError={() => setFalhouEm(campeao.imagem)}
    />
  );
}

export default function EquipeArena() {
  const [campeoes, setCampeoes] = useState({});
  const [erro, setErro] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let ativo = true;

    carregarCampeoes()
      .then((catalogo) => {
        if (ativo) setCampeoes(catalogo);
      })
      .catch(() => {
        if (ativo) setErro(true);
      });

    return () => {
      ativo = false;
    };
  }, [tentativa]);

  return (
    <section
      className="in-equipe-secao"
      aria-labelledby="in-equipe-titulo"
    >
      <header className="in-titulo">
        <p className="in-eyebrow">POR TRÁS DA PLATAFORMA</p>

        <h2 id="in-equipe-titulo">Quem Faz Acontecer</h2>

        <p>
          Conheça quem transforma a ideia do ARENA em uma
          experiência para a comunidade.
        </p>
      </header>

      <div className="in-equipe-grade">
        {integrantes.map((pessoa) => (
          <article className="in-integrante" key={pessoa.id}>
            <AvatarCampeao
              campeao={campeoes[pessoa.campeaoId]}
              campeaoId={pessoa.campeaoId}
            />

            <h3>{pessoa.nome}</h3>

            <p className="in-cargo">{pessoa.cargo}</p>

            <p>{pessoa.descricao}</p>
          </article>
        ))}
      </div>

      {erro && (
        <div className="in-aviso" role="alert">
          <p>Não foi possível carregar as imagens dos campeões.</p>

          <button
            type="button"
            className="botao-secundario"
            onClick={() => {
              setErro(false);
              setTentativa((valor) => valor + 1);
            }}
          >
            Tentar novamente
          </button>
        </div>
      )}
    </section>
  );
}