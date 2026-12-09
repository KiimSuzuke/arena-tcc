import { Fragment, useState } from "react";

// Formatação das mensagens no estilo do Discord, sem HTML (só elementos React):
//   **negrito**  *itálico*  __sublinhado__  ~~riscado~~  `código`
//   ||spoiler||  > citação  ```bloco de código```  # título  - lista  -# texto pequeno
// Emojis próprios (<:nome:id>) e links ficam intactos: são entregues ao
// componente `Trecho`, que já sabe desenhá-los.

const PROTEGIDO = /<:[a-z0-9_]{2,32}:\d{1,9}>|https?:\/\/[^\s<]+/;
const MARCAS = [
  { tipo: "codigo", re: /`([^`\n]+)`/ },
  { tipo: "spoiler", re: /\|\|([\s\S]+?)\|\|/ },
  { tipo: "negrito", re: /\*\*([\s\S]+?)\*\*/ },
  { tipo: "sublinhado", re: /__([\s\S]+?)__/ },
  { tipo: "riscado", re: /~~([\s\S]+?)~~/ },
  { tipo: "italico", re: /\*([^*\n]+?)\*/ },
];

function Spoiler({ children }) {
  const [aberto, setAberto] = useState(false);
  if (aberto) return <span className="lb-spoiler" data-aberto="">{children}</span>;
  return (
    <button type="button" className="lb-spoiler" onClick={() => setAberto(true)}>
      <span aria-hidden="true">{children}</span>
      <span className="sr-only">Spoiler escondido: clique para mostrar</span>
    </button>
  );
}

function emLinha(texto, Trecho, chave) {
  const partes = [];
  let resto = texto;
  let comum = ""; // texto sem marcas (inclui emojis e links), entregue de uma vez
  let n = 0;
  const soltar = () => {
    if (comum) partes.push(<Trecho key={`${chave}-${n++}`} texto={comum} />);
    comum = "";
  };
  while (resto) {
    // A marca que começa primeiro (empate: a ordem da lista).
    let melhor = null;
    const protegido = PROTEGIDO.exec(resto);
    if (protegido) melhor = { tipo: "protegido", achado: protegido };
    for (const marca of MARCAS) {
      const achado = marca.re.exec(resto);
      if (achado && (!melhor || achado.index < melhor.achado.index)) melhor = { tipo: marca.tipo, achado };
    }
    if (!melhor) {
      comum += resto;
      break;
    }

    const { tipo, achado } = melhor;
    comum += resto.slice(0, achado.index);
    resto = resto.slice(achado.index + achado[0].length);
    if (tipo === "protegido") {
      comum += achado[0];
      continue;
    }
    soltar();
    const k = `${chave}-${n++}`;
    const dentro = () => emLinha(achado[1], Trecho, k);
    if (tipo === "codigo") partes.push(<code key={k} className="lb-codigo">{achado[1]}</code>);
    else if (tipo === "spoiler") partes.push(<Spoiler key={k}>{dentro()}</Spoiler>);
    else if (tipo === "negrito") partes.push(<strong key={k}>{dentro()}</strong>);
    else if (tipo === "sublinhado") partes.push(<u key={k}>{dentro()}</u>);
    else if (tipo === "riscado") partes.push(<s key={k}>{dentro()}</s>);
    else partes.push(<em key={k}>{dentro()}</em>);
  }
  soltar();
  return partes;
}

// Tipo de cada linha: citação (> ), título (# ## ###), texto pequeno (-#),
// item de lista (- ou *) ou texto comum. Linhas seguidas do mesmo tipo se juntam.
function tipoDaLinha(linha) {
  if (/^> ?\S/.test(linha)) return "citacao";
  if (/^-# \S/.test(linha)) return "sub";
  if (/^#{1,3} \S/.test(linha)) return "titulo";
  if (/^\s*[-*] \S/.test(linha)) return "lista";
  return "comum";
}

function blocosDeTexto(texto, Trecho, chave) {
  const linhas = texto.split("\n");
  const saida = [];
  let i = 0;
  let n = 0;
  while (i < linhas.length) {
    const tipo = tipoDaLinha(linhas[i]);
    const grupo = [];
    // Títulos ficam um por bloco; o resto junta linhas seguidas do mesmo tipo.
    do {
      grupo.push(linhas[i]);
      i++;
    } while (tipo !== "titulo" && i < linhas.length && tipoDaLinha(linhas[i]) === tipo);
    const k = `${chave}-${n++}`;

    if (tipo === "citacao") {
      saida.push(
        <blockquote key={k} className="lb-citacao-md">
          {emLinha(grupo.map((l) => l.replace(/^> ?/, "")).join("\n"), Trecho, k)}
        </blockquote>
      );
    } else if (tipo === "titulo") {
      const nivel = grupo[0].match(/^#+/)[0].length;
      saida.push(
        <span key={k} className="lb-md-titulo" data-nivel={nivel} role="heading" aria-level={nivel + 2}>
          {emLinha(grupo[0].replace(/^#{1,3} /, ""), Trecho, k)}
        </span>
      );
    } else if (tipo === "sub") {
      saida.push(
        <small key={k} className="lb-md-sub">
          {emLinha(grupo.map((l) => l.slice(3)).join("\n"), Trecho, k)}
        </small>
      );
    } else if (tipo === "lista") {
      saida.push(
        <ul key={k} className="lb-md-lista">
          {grupo.map((l, j) => (
            <li key={j} data-nivel={/^\s{2,}/.test(l) ? 2 : 1}>
              {emLinha(l.replace(/^\s*[-*] /, ""), Trecho, `${k}-${j}`)}
            </li>
          ))}
        </ul>
      );
    } else {
      const junto = grupo.join("\n");
      if (junto) saida.push(<Fragment key={k}>{emLinha(junto, Trecho, k)}</Fragment>);
    }
  }
  return saida;
}

export default function TextoFormatado({ texto, Trecho }) {
  const partes = [];
  const re = /```(?:[a-zA-Z0-9+#-]{1,20}\n)?([\s\S]*?)```/g;
  let ultimo = 0;
  let achado;
  while ((achado = re.exec(texto))) {
    if (achado.index > ultimo) partes.push(...blocosDeTexto(texto.slice(ultimo, achado.index), Trecho, `a${ultimo}`));
    partes.push(
      <pre key={`b${achado.index}`} className="lb-bloco-codigo">
        <code>{achado[1].replace(/^\n|\n$/g, "")}</code>
      </pre>
    );
    ultimo = re.lastIndex;
  }
  if (ultimo < texto.length) partes.push(...blocosDeTexto(texto.slice(ultimo), Trecho, `a${ultimo}`));
  return partes;
}
