import { useEffect, useState } from "react";
import { requisitar } from "../../services/api";
import "./AvisoAtualizacaoApp.css";

// App Android: quando há uma versão nova do app (ex.: com recursos nativos
// novos), avisa e leva ao download. Instala por cima, sem desinstalar.
const CHAVE_ADIADO = "arena:app-adiado";

function lerAdiado() {
  try {
    return Number(window.localStorage.getItem(CHAVE_ADIADO)) || 0;
  } catch {
    return 0;
  }
}

export default function AvisoAtualizacaoApp() {
  const [nova, setNova] = useState(null);

  useEffect(() => {
    const cap = window.Capacitor;
    const plugin = cap?.Plugins?.TelaNativa;
    if (!cap?.isNativePlatform?.() || cap.getPlatform?.() !== "android" || !plugin?.informacoes) return undefined;
    let ativo = true;
    plugin
      .informacoes()
      .then(async (instalado) => {
        const lobby = instalado?.pacote === "gg.arena.lobby";
        const ultima = await requisitar(`/aplicativo/android${lobby ? "?app=lobby" : ""}`);
        if (!ativo || !ultima?.versao || !instalado?.versao) return;
        if (ultima.versao > instalado.versao && ultima.versao !== lerAdiado()) setNova(ultima);
      })
      .catch(() => null);
    return () => {
      ativo = false;
    };
  }, []);

  if (!nova) return null;

  function depois() {
    try {
      window.localStorage.setItem(CHAVE_ADIADO, String(nova.versao));
    } catch {
      // sem armazenamento: só esconde agora
    }
    setNova(null);
  }

  return (
    <div className="ar-atualizar-app" role="status">
      <span>
        <strong>Nova versão do app.</strong> Instala por cima, sem perder nada.
      </span>
      <a className="ar-atualizar-app-botao" href={nova.url}>
        Atualizar
      </a>
      <button type="button" onClick={depois} aria-label="Lembrar depois">
        Depois
      </button>
    </div>
  );
}
