import { useEffect, useRef, useState } from "react";

// Botão "Compartilhar": usa a folha de compartilhamento do celular quando
// existe; no computador, copia o link. O aviso é lido por leitores de tela.
export default function Compartilhar({ titulo, texto, className = "" }) {
  const [aviso, setAviso] = useState("");
  const temporizador = useRef(0);

  useEffect(() => () => window.clearTimeout(temporizador.current), []);

  function avisar(mensagem) {
    setAviso(mensagem);
    window.clearTimeout(temporizador.current);
    temporizador.current = window.setTimeout(() => setAviso(""), 4000);
  }

  async function compartilhar() {
    const url = window.location.href;
    const celular = window.matchMedia?.("(pointer: coarse)").matches;

    if (navigator.share && celular) {
      try {
        await navigator.share({ title: titulo, text: texto, url });
        return;
      } catch (erro) {
        if (erro?.name === "AbortError") return;
      }
    }

    try {
      await navigator.clipboard.writeText(url);
      avisar("Link copiado!");
    } catch {
      avisar(`Copie o link: ${url}`);
    }
  }

  return (
    <span className={`compartilhar ${className}`}>
      <button type="button" className="botao-secundario compartilhar-botao" onClick={compartilhar}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="18" cy="5" r="3" />
          <circle cx="6" cy="12" r="3" />
          <circle cx="18" cy="19" r="3" />
          <path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
        </svg>
        Compartilhar
      </button>
      <span className="compartilhar-aviso" role="status" aria-live="polite">{aviso}</span>
    </span>
  );
}
