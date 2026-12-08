// Retrato de uma unidade do TFT com a borda na cor do custo.
export default function UnidadeTft({ campeao, tamanho = 64, estrelas, rotulo = true }) {
  return (
    <span className="tft-unidade" data-custo={campeao.custo} style={{ "--tft-tamanho": `${tamanho}px` }}>
      {campeao.imagem ? (
        <img src={campeao.imagem} alt="" loading="lazy" width={tamanho} height={tamanho} />
      ) : (
        <span className="tft-unidade-sem-imagem" aria-hidden="true">{campeao.nome.slice(0, 2)}</span>
      )}
      {estrelas > 1 && (
        <span className="tft-estrelas" aria-hidden="true">{"★".repeat(estrelas)}</span>
      )}
      {rotulo && <span className="tft-unidade-custo" aria-hidden="true">{campeao.custo}</span>}
    </span>
  );
}

