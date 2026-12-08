// Instalação do ARENA como aplicativo pelo navegador (PWA).
// O evento "beforeinstallprompt" chega uma vez, logo no carregamento: é
// guardado aqui para o botão "Instalar" usar depois, em qualquer página.
let pedido = null;
const ouvintes = new Set();
const avisar = () => ouvintes.forEach((fn) => fn());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (evento) => {
    evento.preventDefault();
    pedido = evento;
    avisar();
  });
  window.addEventListener("appinstalled", () => {
    pedido = null;
    avisar();
  });
}

export const podeInstalar = () => Boolean(pedido);

export const jaInstalado = () =>
  typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true);

export function aoMudarInstalacao(fn) {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

export async function instalar() {
  if (!pedido) return "indisponivel";
  const atual = pedido;
  pedido = null;
  atual.prompt();
  const { outcome } = await atual.userChoice;
  avisar();
  return outcome; // "accepted" | "dismissed"
}
