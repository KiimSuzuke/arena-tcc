import { requisitar } from "./api";

const serie = (campeonatoId, partidaId) =>
  `/campeonatos/${encodeURIComponent(campeonatoId)}/confrontos/${encodeURIComponent(partidaId)}/serie`;

export function consultarSerie(campeonatoId, partidaId, signal) {
  return requisitar(serie(campeonatoId, partidaId), { signal });
}

export function criarJogo(campeonatoId, partidaId, equipeAzulId) {
  return requisitar(`${serie(campeonatoId, partidaId)}/jogos`, {
    metodo: "POST",
    corpo: { equipeAzulId: Number(equipeAzulId) },
  });
}

export function registrarResultadoJogo(campeonatoId, partidaId, numero, vencedoraId) {
  return requisitar(`${serie(campeonatoId, partidaId)}/jogos/${numero}/resultado`, {
    metodo: "POST",
    corpo: { vencedoraId: Number(vencedoraId) },
  });
}

export function abrirDraft(campeonatoId, partidaId, numero, segundosPorAcao) {
  return requisitar(`${serie(campeonatoId, partidaId)}/jogos/${numero}/draft`, {
    metodo: "POST",
    corpo: { segundosPorAcao: Number(segundosPorAcao) },
  });
}

export function consultarDraft(draftId, signal) {
  return requisitar(`/drafts/${encodeURIComponent(draftId)}`, { signal });
}

export function listarDrafts(filtros = {}, signal) {
  const parametros = new URLSearchParams();

  if (filtros.campeonatoId) parametros.set("campeonatoId", filtros.campeonatoId);
  if (filtros.equipeId) parametros.set("equipeId", filtros.equipeId);

  const consulta = parametros.toString();
  return requisitar(`/drafts${consulta ? `?${consulta}` : ""}`, { signal });
}

// Ações do organizador. Todas devolvem o estado completo do Draft.
export function acaoDraft(draftId, acao, corpo = {}) {
  return requisitar(`/drafts/${encodeURIComponent(draftId)}/${acao}`, {
    metodo: "POST",
    corpo,
  });
}
