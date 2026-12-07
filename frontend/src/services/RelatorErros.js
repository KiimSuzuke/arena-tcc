import { API_URL } from "./api";

// Envia para o ARENA os erros que acontecem no navegador das pessoas, para
// que apareçam no painel (Administração → Segurança) e possam ser corrigidos.
// Nada pessoal é enviado: só a mensagem do erro, a página e o navegador.
const enviados = new Set();
const IGNORAR = [/ResizeObserver loop/i, /^Script error\.?$/i, /extension:\/\//i, /AbortError/i];

export function reportarErro(erro, extra = "") {
  try {
    const mensagem = String(erro?.message ?? erro ?? "").slice(0, 500);
    const pilha = String(erro?.stack ?? extra ?? "").slice(0, 4000);
    if (!mensagem || IGNORAR.some((r) => r.test(mensagem) || r.test(pilha))) return;

    const chave = `${mensagem}|${location.pathname}`;
    if (enviados.has(chave) || enviados.size >= 10) return;
    enviados.add(chave);

    fetch(`${API_URL}/erros`, {
      method: "POST",
      keepalive: true,
      credentials: "omit",
      headers: { "Content-Type": "application/json", "X-Arena-Request": "1" },
      body: JSON.stringify({ mensagem, pilha, pagina: location.pathname }),
    }).catch(() => null);
  } catch {
    // o relatório de erros nunca pode causar outro erro
  }
}

export function iniciarRelatorErros() {
  window.addEventListener("error", (evento) => reportarErro(evento.error ?? evento.message));
  window.addEventListener("unhandledrejection", (evento) => reportarErro(evento.reason));
}
