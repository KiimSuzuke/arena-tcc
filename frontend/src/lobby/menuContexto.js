import { useSyncExternalStore } from "react";

// Menu do botão direito (um por vez na tela). Qualquer parte do Lobby chama
// abrirMenu(evento, itens); o componente MenuContexto desenha o menu.
let atual = null;
const ouvintes = new Set();
const avisar = () => ouvintes.forEach((f) => f());

export function abrirMenu(evento, itens) {
  if (!itens?.length) return;
  evento.preventDefault?.();
  evento.stopPropagation?.();
  let x = evento.clientX;
  let y = evento.clientY;
  // Pelo teclado (tecla Menu/Shift+F10) ou por um botão: abre embaixo do elemento.
  if (!x && !y && evento.currentTarget?.getBoundingClientRect) {
    const r = evento.currentTarget.getBoundingClientRect();
    x = r.left;
    y = r.bottom + 4;
  }
  atual = { x, y, itens, origem: document.activeElement, id: Date.now() };
  avisar();
}

export function fecharMenu() {
  if (!atual) return;
  const origem = atual.origem;
  atual = null;
  avisar();
  if (origem instanceof HTMLElement && document.contains(origem)) origem.focus({ preventScroll: true });
}

function assinar(f) {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
}

export function useMenuAtual() {
  return useSyncExternalStore(assinar, () => atual, () => null);
}

export async function copiarTexto(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}
