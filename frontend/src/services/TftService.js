import { requisitar } from "./api";

// Teamfight Tactics: conjunto atual, torneios (lobbies de 8), ranking e
// composições do Montador.

let conjuntoEmCache = null;

export async function carregarConjuntoTft(signal) {
  if (conjuntoEmCache) return conjuntoEmCache;
  const dados = await requisitar("/tft/conjunto", { signal });
  conjuntoEmCache = dados;
  return dados;
}

export const listarTorneiosTft = (signal) => requisitar("/tft/torneios", { signal });

export const consultarTorneioTft = (id, signal) => requisitar(`/tft/torneios/${id}`, { signal });

export const inscreverTft = (id, riotId) =>
  requisitar(`/tft/torneios/${id}/inscricao`, { metodo: "POST", corpo: { riotId } });

export const cancelarInscricaoTft = (id) =>
  requisitar(`/tft/torneios/${id}/inscricao/cancelar`, { metodo: "POST" });

export const removerJogadorTft = (id, usuarioId) =>
  requisitar(`/tft/torneios/${id}/jogadores/${usuarioId}/remover`, { metodo: "POST" });

export const gerarRodadaTft = (id) => requisitar(`/tft/torneios/${id}/rodadas`, { metodo: "POST" });

export const excluirRodadaTft = (id, numero) =>
  requisitar(`/tft/torneios/${id}/rodadas/${numero}/excluir`, { metodo: "POST" });

export const registrarResultadoTft = (lobbyId, ordem) =>
  requisitar(`/tft/lobbies/${lobbyId}/resultado`, { metodo: "POST", corpo: { ordem } });

export const consultarRankingTft = (signal) => requisitar("/tft/ranking", { signal });

export const listarComposicoesPublicas = (signal) => requisitar("/tft/composicoes", { signal });

export const listarMinhasComposicoes = (signal) => requisitar("/tft/composicoes/minhas", { signal });

export const consultarComposicao = (id, signal) => requisitar(`/tft/composicoes/${id}`, { signal });

export const salvarComposicao = (id, dados) =>
  requisitar(id ? `/tft/composicoes/${id}` : "/tft/composicoes", { metodo: "POST", corpo: dados });

export const excluirComposicao = (id) =>
  requisitar(`/tft/composicoes/${id}/excluir`, { metodo: "POST" });

export const atualizarConjuntoTft = () =>
  requisitar("/tft/conjunto/atualizar", { metodo: "POST" });

// Pontos por colocação (1º = 8 … 8º = 1).
export const pontosTft = (colocacao) => (colocacao >= 1 && colocacao <= 8 ? 9 - colocacao : 0);
