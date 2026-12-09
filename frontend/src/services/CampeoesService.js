import { requisitar } from "./api";

let catalogoPromise = null;

// Campeões { id: { id, nome, imagem } } vindos do catálogo do ARENA (o
// backend sincroniza com o Riot Data Dragon). O navegador não chama a Riot
// direto: a política de segurança do site só permite a própria API.
export function carregarCampeoes() {
  if (!catalogoPromise) {
    catalogoPromise = requisitar("/campeoes")
      .then((dados) =>
        Object.fromEntries(
          (dados?.campeoes ?? []).map((c) => [c.id, { id: c.id, nome: c.nome, imagem: c.imagem }])
        )
      )
      .catch((erro) => {
        catalogoPromise = null;
        throw erro;
      });
  }

  return catalogoPromise;
}

// ---------------------------------------------------------------------------
// Catálogo do ARENA (backend): campeões, posições e favoritos salvos no banco.
// ---------------------------------------------------------------------------
export function listarCampeoesArena(signal) {
  return requisitar("/campeoes", { signal });
}

export function favoritarCampeao(campeaoId, favorito) {
  return requisitar(`/campeoes/${encodeURIComponent(campeaoId)}/favorito`, {
    metodo: "POST",
    corpo: { favorito },
  });
}

export function salvarPosicoesCampeao(campeaoId, posicoes) {
  return requisitar(`/campeoes/${encodeURIComponent(campeaoId)}/posicoes`, {
    metodo: "POST",
    corpo: { posicoes },
  });
}

export function sincronizarCampeoes() {
  return requisitar("/campeoes/sincronizar", { metodo: "POST", corpo: {} });
}

// Detalhes oficiais (habilidades e história) direto do Data Dragon.
// Detalhes e habilidades vêm direto do Data Dragon da Riot (não da API do ARENA).
export async function detalharCampeao(versao, campeaoId, signal) {
  let resposta;
  try {
    resposta = await fetch(
      `https://ddragon.leagueoflegends.com/cdn/${versao}/data/pt_BR/champion/${encodeURIComponent(campeaoId)}.json`,
      { signal }
    );
  } catch (erro) {
    if (signal?.aborted) throw erro;
    throw new Error("Não foi possível carregar as habilidades do campeão no Data Dragon da Riot. Tente de novo em instantes.", { cause: erro });
  }

  if (!resposta.ok) {
    throw new Error("Não foi possível carregar os detalhes do campeão.");
  }

  const dados = await resposta.json();
  const detalhe = dados.data?.[campeaoId] ?? Object.values(dados.data ?? {})[0];
  if (!detalhe) throw new Error("Não foi possível carregar os detalhes do campeão.");
  return detalhe;
}

export const POSICOES = [
  { codigo: "TOP", nome: "Top" },
  { codigo: "JGL", nome: "Jungle" },
  { codigo: "MID", nome: "Mid" },
  { codigo: "AD", nome: "ADC" },
  { codigo: "SUP", nome: "Support" },
];

export const CLASSES = {
  Assassin: "Assassino",
  Fighter: "Lutador",
  Mage: "Mago",
  Marksman: "Atirador",
  Support: "Suporte",
  Tank: "Tanque",
};
