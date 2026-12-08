// O ARENA Lobby também é um aplicativo separado (PC e Android). Dentro dele,
// o ícone do ARENA e as páginas que não são do bate-papo abrem no ARENA
// (no app ARENA, se instalado, ou no navegador).
import { useEffect, useState } from "react";

const PACOTE_LOBBY = "gg.arena.lobby";
let pacoteAndroid = null;

function pluginAndroid() {
  const cap = typeof window === "undefined" ? null : window.Capacitor;
  if (!cap?.isNativePlatform?.() || cap.getPlatform?.() !== "android") return null;
  return cap.Plugins?.TelaNativa ?? null;
}

export function ehAppLobbySync() {
  if (typeof window === "undefined") return false;
  return window.arenaApp?.variante === "lobby" || pacoteAndroid === PACOTE_LOBBY;
}

/** true quando a página está aberta dentro do app separado ARENA Lobby. */
export function useAppLobby() {
  const [eh, setEh] = useState(ehAppLobbySync);
  useEffect(() => {
    const plugin = pluginAndroid();
    if (eh || !plugin?.informacoes) return undefined;
    let ativo = true;
    plugin
      .informacoes()
      .then((info) => {
        pacoteAndroid = info?.pacote ?? null;
        if (ativo && pacoteAndroid === PACOTE_LOBBY) setEh(true);
      })
      .catch(() => null);
    return () => {
      ativo = false;
    };
  }, [eh]);
  return eh;
}

/**
 * Abre um caminho do ARENA fora do app do Lobby. Devolve false quando não
 * está no app do Lobby (aí a navegação segue normal, dentro do site).
 */
export function abrirNoArena(caminho = "/") {
  if (!ehAppLobbySync()) return false;
  if (window.arenaApp?.abrirArena) {
    window.arenaApp.abrirArena(caminho);
    return true;
  }
  const plugin = pluginAndroid();
  if (plugin?.abrirArena) {
    plugin.abrirArena({ url: new URL(caminho, window.location.origin).href }).catch(() => null);
    return true;
  }
  return false;
}

/** Páginas que o app do Lobby mostra por conta própria (entrar, cadastro…). */
export const ehPaginaDoLobby = (caminho) =>
  /^\/(lobby(\/|$)|login|cadastro|esqueci-senha|redefinir-senha|verificar-email)/.test(caminho);
