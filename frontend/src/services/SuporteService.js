import { API_URL, requisitar } from "./api";

// Chat de suporte. A conversa é identificada por um token guardado só
// neste navegador (funciona com ou sem login).
const CHAVE = "arena:suporte";

export function lerToken() {
  try {
    return localStorage.getItem(CHAVE);
  } catch {
    return null;
  }
}

export function guardarToken(token) {
  try {
    if (token) localStorage.setItem(CHAVE, token);
    else localStorage.removeItem(CHAVE);
  } catch {
    // navegação privada: vale só nesta visita
  }
}

const comToken = (token) => ({ "X-Suporte-Token": token });

export const statusSuporte = (signal) => requisitar("/suporte/status", { signal });

export const novaConversa = (pagina) =>
  requisitar("/suporte/conversas", { metodo: "POST", corpo: { pagina } });

export const conversaAtual = (token, signal) =>
  requisitar("/suporte/conversa", { signal, cabecalhos: comToken(token) });

export const enviarMensagem = (token, texto) =>
  requisitar("/suporte/mensagens", { metodo: "POST", corpo: { texto }, cabecalhos: comToken(token) });

export const enviarAcao = (token, acao) =>
  requisitar("/suporte/acoes", { metodo: "POST", corpo: { acao }, cabecalhos: comToken(token) });

export const avisarDigitando = (token) =>
  requisitar("/suporte/digitando", { metodo: "POST", corpo: {}, cabecalhos: comToken(token) }).catch(() => null);

// Administração
export const listarConversas = (filtro, signal) =>
  requisitar(`/admin/suporte${filtro === "todas" ? "?filtro=todas" : ""}`, { signal });
export const abrirConversaAdmin = (id, signal) => requisitar(`/admin/suporte/${id}`, { signal });
export const responderConversa = (id, texto) =>
  requisitar(`/admin/suporte/${id}/mensagens`, { metodo: "POST", corpo: { texto } });
export const testarIA = () => requisitar("/admin/suporte/testar-ia", { metodo: "POST", corpo: {} });
export const encerrarConversa = (id) =>
  requisitar(`/admin/suporte/${id}/encerrar`, { metodo: "POST", corpo: {} });
export const atendenteDigitando = (id) =>
  requisitar(`/admin/suporte/${id}/digitando`, { metodo: "POST", corpo: {} }).catch(() => null);

// Eventos em tempo real (Server-Sent Events lidos com fetch, para poder
// mandar o token no cabeçalho). Reconecta sozinho e chama aoReconectar
// para buscar o que possa ter chegado durante a queda.
export function ouvirEventos(caminho, { cabecalhos, aoEvento, aoReconectar, aoEstado }) {
  const controle = new AbortController();
  let espera = 1000;
  let primeira = true;

  async function conectar() {
    while (!controle.signal.aborted) {
      try {
        const resposta = await fetch(`${API_URL}${caminho}`, {
          credentials: "include",
          cache: "no-store",
          headers: { Accept: "text/event-stream", ...(cabecalhos ?? {}) },
          signal: controle.signal,
        });

        if (resposta.status === 401 || resposta.status === 403 || resposta.status === 404) {
          aoEstado?.("fechado", resposta.status);
          return;
        }
        if (!resposta.ok || !resposta.body) throw new Error(`HTTP ${resposta.status}`);

        aoEstado?.("conectado");
        if (!primeira) aoReconectar?.();
        primeira = false;
        espera = 1000;

        const leitor = resposta.body.getReader();
        const decodificador = new TextDecoder();
        let resto = "";

        for (;;) {
          const { value, done } = await leitor.read();
          if (done) break;
          resto += decodificador.decode(value, { stream: true });

          let corte;
          while ((corte = resto.indexOf("\n\n")) >= 0) {
            const bloco = resto.slice(0, corte);
            resto = resto.slice(corte + 2);
            const dados = bloco
              .split("\n")
              .filter((linha) => linha.startsWith("data: "))
              .map((linha) => linha.slice(6))
              .join("\n");
            if (dados) {
              try {
                aoEvento(JSON.parse(dados));
              } catch {
                // evento malformado: ignora
              }
            }
          }
        }
      } catch {
        if (controle.signal.aborted) return;
      }

      aoEstado?.("reconectando");
      await new Promise((r) => setTimeout(r, espera));
      espera = Math.min(espera * 2, 15000);
    }
  }

  conectar();
  return () => controle.abort();
}
