import { requisitar } from "./api";

// Campeonatos (organizador ou administrador)
const campeonato = (id) => `/campeonatos/${encodeURIComponent(id)}/gestao`;

export const consultarGestaoCampeonato = (id, signal) =>
  requisitar(campeonato(id), { signal });

export const editarCampeonato = (id, dados) =>
  requisitar(`${campeonato(id)}/editar`, { metodo: "POST", corpo: dados });

export const excluirCampeonato = (id, confirmacao) =>
  requisitar(`${campeonato(id)}/excluir`, { metodo: "POST", corpo: { confirmacao } });

export const removerInscricao = (id, equipeId) =>
  requisitar(`${campeonato(id)}/inscricoes/${equipeId}/remover`, { metodo: "POST", corpo: {} });

export const adicionarOrganizador = (id, email) =>
  requisitar(`${campeonato(id)}/organizadores`, { metodo: "POST", corpo: { email } });

export const removerOrganizador = (id, usuarioId) =>
  requisitar(`${campeonato(id)}/organizadores/${usuarioId}/remover`, { metodo: "POST", corpo: {} });

export const gerarConfrontos = (id, dados) =>
  requisitar(`${campeonato(id)}/gerar-confrontos`, { metodo: "POST", corpo: dados });

// Mata-mata (playoffs)
export const consultarPlayoffs = (id, signal) =>
  requisitar(`/campeonatos/${encodeURIComponent(id)}/playoffs`, { signal });

export const avancarPlayoffs = (id, dados) =>
  requisitar(`${campeonato(id)}/playoffs`, { metodo: "POST", corpo: dados });

// Equipes (capitão)
const equipe = (id) => `/equipes/${encodeURIComponent(id)}/gestao`;

export const consultarPerfilEquipe = (id, signal) =>
  requisitar(`/equipes/${encodeURIComponent(id)}/perfil`, { signal });

export const editarEquipe = (id, dados) =>
  requisitar(`${equipe(id)}/editar`, { metodo: "POST", corpo: dados });

export const excluirEquipe = (id, confirmacao) =>
  requisitar(`${equipe(id)}/excluir`, { metodo: "POST", corpo: { confirmacao } });

export const removerIntegrante = (id, usuarioId) =>
  requisitar(`${equipe(id)}/integrantes/${usuarioId}/remover`, { metodo: "POST", corpo: {} });

export const sairDaEquipe = (id) =>
  requisitar(`${equipe(id)}/sair`, { metodo: "POST", corpo: {} });

export const transferirCapitao = (id, usuarioId) =>
  requisitar(`${equipe(id)}/capitao`, { metodo: "POST", corpo: { usuarioId } });

export const salvarPosicoesElenco = (id, posicoes) =>
  requisitar(`${equipe(id)}/posicoes`, { metodo: "POST", corpo: { posicoes } });
