import { Fragment, useState } from "react";

// Formatação das mensagens no estilo do Discord, sem HTML (só elementos React):
//   **negrito**  *itálico*  __sublinhado__  ~~riscado~~  `código`
//   ||spoiler||  > citação  ```bloco de código```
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

// Junta linhas seguidas que começam com "> " numa citação.
function blocosDeTexto(texto, Trecho, chave) {
  const linhas = texto.split("\n");
  const saida = [];
  let i = 0;
  let n = 0;
  while (i < linhas.length) {
    if (/^> ?/.test(linhas[i]) && linhas[i].length > 1) {
      const citadas = [];
      while (i < linhas.length && /^> ?/.test(linhas[i]) && linhas[i].length > 1) {
        citadas.push(linhas[i].replace(/^> ?/, ""));
        i++;
      }
      saida.push(
        <blockquote key={`${chave}-q${n++}`} className="lb-citacao-md">
          {emLinha(citadas.join("\n"), Trecho, `${chave}-q${n}`)}
        </blockquote>
      );
    } else {
      const comuns = [];
      while (i < linhas.length && !(/^> ?/.test(linhas[i]) && linhas[i].length > 1)) {
        comuns.push(linhas[i]);
        i++;
      }
      const junto = comuns.join("\n");
      if (junto) saida.push(<Fragment key={`${chave}-t${n++}`}>{emLinha(junto, Trecho, `${chave}-t${n}`)}</Fragment>);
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
