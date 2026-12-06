import { useMemo, useState } from "react";
import { CLASSES, POSICOES } from "../services/CampeoesService";

function normalizar(texto) {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

// Grade de campeões com busca, filtro por posição e por classe.
// Usada na Biblioteca de Campeões e no Draft.
//   usos: { [campeaoId]: "ban" | "pick" } — campeões indisponíveis.
export default function GradeCampeoes({
  campeoes,
  usos = {},
  selecionadoId = null,
  onEscolher,
  bloqueada = false,
  mostrarFavoritos = false,
  rotuloBusca = "Buscar campeão",
}) {
  const [busca, setBusca] = useState("");
  const [posicao, setPosicao] = useState("");
  const [classe, setClasse] = useState("");
  const [somenteFavoritos, setSomenteFavoritos] = useState(false);

  const visiveis = useMemo(() => {
    const termo = normalizar(busca.trim());

    return campeoes.filter(
      (campeao) =>
        (!termo ||
          normalizar(campeao.nome).includes(termo) ||
          normalizar(campeao.id).includes(termo)) &&
        (!posicao || campeao.posicoes.includes(posicao)) &&
        (!classe || campeao.tags.includes(classe)) &&
        (!somenteFavoritos || campeao.favorito)
    );
  }, [campeoes, busca, posicao, classe, somenteFavoritos]);

  return (
    <div className="lol-grade-bloco">
      <div className="lol-filtros">
        <label className="lol-sr" htmlFor="lol-busca">
          {rotuloBusca}
        </label>
        <input
          id="lol-busca"
          className="lol-busca"
          type="search"
          placeholder={rotuloBusca}
          value={busca}
          onChange={(evento) => setBusca(evento.target.value)}
          autoComplete="off"
        />

        <label className="lol-sr" htmlFor="lol-classe">
          Classe
        </label>
        <select
          id="lol-classe"
          className="lol-select"
          value={classe}
          onChange={(evento) => setClasse(evento.target.value)}
        >
          <option value="">Todas as classes</option>
          {Object.entries(CLASSES).map(([codigo, nome]) => (
            <option key={codigo} value={codigo}>
              {nome}
            </option>
          ))}
        </select>

        <div className="lol-chips" role="group" aria-label="Filtrar por posição">
          <button
            type="button"
            className="lol-chip"
            aria-pressed={posicao === ""}
            onClick={() => setPosicao("")}
          >
            Todas
          </button>

          {POSICOES.map((item) => (
            <button
              key={item.codigo}
              type="button"
              className="lol-chip"
              aria-pressed={posicao === item.codigo}
              onClick={() => setPosicao(item.codigo)}
            >
              {item.nome}
            </button>
          ))}

          {mostrarFavoritos && (
            <button
              type="button"
              className="lol-chip"
              aria-pressed={somenteFavoritos}
              onClick={() => setSomenteFavoritos((atual) => !atual)}
            >
              ★ Favoritos
            </button>
          )}
        </div>
      </div>

      <p className="lol-contagem" role="status">
        {visiveis.length} {visiveis.length === 1 ? "campeão" : "campeões"}
      </p>

      {visiveis.length === 0 ? (
        <p className="estado-vazio">Nenhum campeão encontrado com esses filtros.</p>
      ) : (
        <div className="lol-grade">
          {visiveis.map((campeao) => {
            const uso = usos[campeao.id];

            return (
              <button
                key={campeao.id}
                type="button"
                className="lol-campeao"
                data-selecionado={selecionadoId === campeao.id}
                data-uso={uso}
                data-rotulo={uso === "ban" ? "BANIDO" : uso === "pick" ? "ESCOLHIDO" : undefined}
                disabled={bloqueada || Boolean(uso)}
                aria-pressed={selecionadoId === campeao.id}
                aria-label={
                  campeao.nome +
                  (uso === "ban" ? " (banido)" : uso === "pick" ? " (escolhido)" : "")
                }
                onClick={() => onEscolher?.(campeao)}
              >
                {campeao.favorito && (
                  <span className="lol-favorito-marca" aria-hidden="true">
                    ★
                  </span>
                )}
                <img src={campeao.imagem} alt="" loading="lazy" width="72" height="72" />
                <span className="lol-campeao-nome">{campeao.nome}</span>
                <span className="lol-campeao-posicoes" aria-hidden="true">
                  {campeao.posicoes.slice(0, 3).map((item) => (
                    <span key={item} className="lol-tag-posicao">
                      {item}
                    </span>
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
