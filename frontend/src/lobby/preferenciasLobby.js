import { useSyncExternalStore } from "react";

// Preferências do Lobby guardadas neste aparelho (como as do app do Discord):
// notificações, sons, aparência do chat e dispositivos de voz e vídeo.
const CHAVE = "arena:lobby";
const EVENTO = "arena:lobby-preferencias";

export const PADRAO_LOBBY = {
  notificacoesDesktop: true,
  somMensagem: true,
  somChamada: true,
  servidores: "mencoes", // "todas" | "mencoes" | "nada"
  densidade: "confortavel", // "confortavel" | "compacta"
  fonteChat: 15, // px
  microfone: "",
  saida: "",
  camera: "",
  supressaoRuido: true,
  cancelamentoEco: true,
  ganhoAutomatico: true,
  mudoAoEntrar: false, // microfone e áudio do painel do usuário (como no Discord)
  surdoAoEntrar: false,
  categoriasFechadas: [], // categorias de canais recolhidas ("s1-texto")
};

let cache = null;

export function lerPreferenciasLobby() {
  if (cache) return cache;
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE) ?? "null");
    cache = salvo && typeof salvo === "object" ? { ...PADRAO_LOBBY, ...salvo } : { ...PADRAO_LOBBY };
  } catch {
    cache = { ...PADRAO_LOBBY };
  }
  return cache;
}

export function salvarPreferenciasLobby(mudancas) {
  cache = { ...lerPreferenciasLobby(), ...mudancas };
  try {
    localStorage.setItem(CHAVE, JSON.stringify(cache));
  } catch {
    // navegação privada: vale só nesta visita
  }
  window.dispatchEvent(new Event(EVENTO));
}

function assinar(aviso) {
  window.addEventListener(EVENTO, aviso);
  return () => window.removeEventListener(EVENTO, aviso);
}

export function usePreferenciasLobby() {
  return useSyncExternalStore(assinar, lerPreferenciasLobby, lerPreferenciasLobby);
}

// Restrições de áudio do microfone conforme as preferências.
export function audioDoMicrofone(preferencias = lerPreferenciasLobby()) {
  return {
    ...(preferencias.microfone ? { deviceId: { exact: preferencias.microfone } } : {}),
    echoCancellation: preferencias.cancelamentoEco,
    noiseSuppression: preferencias.supressaoRuido,
    autoGainControl: preferencias.ganhoAutomatico,
  };
}
