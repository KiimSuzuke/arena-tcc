// Renderiza um Markdown simples (títulos, listas, negrito, itálico, links,
// imagens e citações) sem usar HTML cru: o texto vira elementos React,
// então nada do conteúdo é executado como código.

function linkSeguro(url) {
  try {
    const endereco = new URL(url, window.location.origin);
    return ["http:", "https:"].includes(endereco.protocol) ? endereco.href : null;
  } catch {
    return null;
  }
}

function emLinha(texto, chave) {
  const partes = [];
  const padrao = /(!\[([^\]]*)\]\(([^)\s]+)\))|(\[([^\]]+)\]\(([^)\s]+)\))|(\*\*([^*]+)\*\*)|(\*([^*]+)\*)|(`([^`]+)`)/g;
  let ultimo = 0;
  let encontrado;
  let n = 0;

  while ((encontrado = padrao.exec(texto)) !== null) {
    if (encontrado.index > ultimo) partes.push(texto.slice(ultimo, encontrado.index));
    const id = `${chave}-${n++}`;

    if (encontrado[1]) {
      const src = linkSeguro(encontrado[3]);
      partes.push(src ? <img key={id} src={src} alt={encontrado[2]} loading="lazy" /> : encontrado[0]);
    } else if (encontrado[4]) {
      const href = linkSeguro(encontrado[6]);
      const interno = href && new URL(href).origin === window.location.origin;
      partes.push(
        href ? (
          <a key={id} href={href} {...(interno ? {} : { target: "_blank", rel: "noopener noreferrer" })}>
            {encontrado[5]}
          </a>
        ) : (
          encontrado[5]
        )
      );
    } else if (encontrado[7]) {
      partes.push(<strong key={id}>{encontrado[8]}</strong>);
    } else if (encontrado[9]) {
      partes.push(<em key={id}>{encontrado[10]}</em>);
    } else if (encontrado[11]) {
      partes.push(<code key={id}>{encontrado[12]}</code>);
    }

    ultimo = padrao.lastIndex;
  }

  if (ultimo < texto.length) partes.push(texto.slice(ultimo));
  return partes;
}

export default function TextoFormatado({ texto, className = "tf-texto" }) {
  const linhas = (texto ?? "").replace(/\r\n/g, "\n").split("\n");
  const blocos = [];
  let lista = null;
  let paragrafo = [];

  function fecharParagrafo() {
    if (paragrafo.length) {
      blocos.push({ tipo: "p", texto: paragrafo.join(" ") });
      paragrafo = [];
    }
  }

  function fecharLista() {
    if (lista) {
      blocos.push(lista);
      lista = null;
    }
  }

  for (const bruta of linhas) {
    const linha = bruta.trimEnd();
    const titulo = /^(#{1,3})\s+(.*)$/.exec(linha);
    const item = /^\s*[-*]\s+(.*)$/.exec(linha);
    const numerado = /^\s*\d+[.)]\s+(.*)$/.exec(linha);

    if (!linha.trim()) {
      fecharParagrafo();
      fecharLista();
    } else if (titulo) {
      fecharParagrafo();
      fecharLista();
      blocos.push({ tipo: `h${Math.min(titulo[1].length + 1, 4)}`, texto: titulo[2] });
    } else if (item || numerado) {
      fecharParagrafo();
      const tipo = item ? "ul" : "ol";
      if (lista && lista.tipo !== tipo) fecharLista();
      if (!lista) lista = { tipo, itens: [] };
      lista.itens.push((item ?? numerado)[1]);
    } else if (linha.startsWith(">")) {
      fecharParagrafo();
      fecharLista();
      blocos.push({ tipo: "blockquote", texto: linha.replace(/^>\s?/, "") });
    } else {
      fecharLista();
      paragrafo.push(linha.trim());
    }
  }

  fecharParagrafo();
  fecharLista();

  return (
    <div className={className}>
      {blocos.map((bloco, i) => {
        const chave = `b${i}`;

        if (bloco.tipo === "ul" || bloco.tipo === "ol") {
          const Lista = bloco.tipo;
          return (
            <Lista key={chave}>
              {bloco.itens.map((texto, j) => (
                <li key={j}>{emLinha(texto, `${chave}-${j}`)}</li>
              ))}
            </Lista>
          );
        }

        const Tag = bloco.tipo;
        return <Tag key={chave}>{emLinha(bloco.texto, chave)}</Tag>;
      })}
    </div>
  );
}
